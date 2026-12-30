import { projectOrthographic, validateOrthographicCamera } from '../core';
import type { Framing, MarkerScaleOptions, MotionSource, OrthographicCamera, Point3D, Pose, ProjectedPose, Viewport } from '../core';
import { createController } from '../runtime';
import type { Controller, Frame, RuntimePlatform } from '../runtime';
import { createRenderer } from './renderer';
import type { Renderer, WebGLMarkerOptions } from './renderer';
import { lightingDirectionInView, resolveWebGLLighting } from './lighting';
import type { WebGLLightingOptions } from './lighting';

export interface WebGLProjectedPose extends ProjectedPose {
  /** Near = 0, far = 1. Positions outside this interval are clipped. */
  readonly visibilityDepth: number;
}

export interface WebGLFrame<State> extends Frame<State> {
  readonly position: WebGLProjectedPose;
  project(pose: Pose): WebGLProjectedPose;
}

export interface WebGLDrawingOptions<State> {
  readonly framing?: Framing;
  readonly markerScale?: MarkerScaleOptions;
  readonly autoplay?: boolean;
  /** Defaults to true, as with the Canvas adapter. */
  readonly offscreen?: boolean;
  /** Defaults to false (flat base colors). true or an options object enables render-time lighting; omitted fields use the default model. */
  readonly lighting?: boolean | WebGLLightingOptions;
  /** Opaque marker appearance, evaluated with the current projected frame. null skips drawing. */
  readonly marker?: WebGLMarkerOptions | ((frame: WebGLFrame<State>) => WebGLMarkerOptions | null);
  /** Fixed camera or callback evaluated once per fresh render before WebGL projection. Omit for planar framing. */
  readonly camera?: OrthographicCamera | ((frame: Frame<State>) => OrthographicCamera);
  /** Select model coordinates without changing the motion's legacy planar pose. */
  readonly position?: (frame: Frame<State>) => Point3D;
  /** Planar visibility depth in [0, 1], independent of pose.depth. Defaults to 0.5. Camera mode derives it from position. */
  readonly visibilityDepth?: number | ((frame: Frame<State>) => number);
  readonly platform?: RuntimePlatform;
}

export interface WebGLController extends Controller {
  /** Whether retained ribbon paint has filled its sample budget. Trim-oldest mode can remain full while animating. */
  isPaintFull(): boolean;
  /** Clear all drawing and retained history immediately, without resetting or redrawing the motion. */
  clear(): void;
  /** Replace the camera or callback and reproject retained drawing without changing motion/pause. undefined selects planar mode. */
  setCamera(camera: OrthographicCamera | undefined): void;
  /** Replace shading and redraw retained geometry without changing motion, samples, or pause state. true restores defaults; objects are snapshotted. */
  setLighting(lighting: boolean | WebGLLightingOptions): void;
}

export interface DrawingFrame<State> {
  readonly frame: WebGLFrame<State>;
  readonly marker: WebGLMarkerOptions | null;
  readonly camera: OrthographicCamera | undefined;
  readonly planarDepth: number;
}

interface DrawingSurface<State> {
  update(input: DrawingFrame<State>, pause: () => void): void;
  draw(input: DrawingFrame<State>): void;
  dispose?(): void;
}

/** Retained CPU state stays alive while its drawing surface is recreated on context restore. */
export interface WebGLDrawing<State> {
  readonly initialSteps?: number;
  attach(renderer: Renderer): DrawingSurface<State>;
  clear(): void;
  isPaintFull?(): boolean;
  isPaintPaused?(): boolean;
}

const snapshotCamera = (camera: OrthographicCamera): OrthographicCamera => {
  validateOrthographicCamera(camera);
  return {
    ...camera,
    position: { ...camera.position },
    target: camera.target ? { ...camera.target } : undefined,
    up: camera.up ? { ...camera.up } : undefined,
    bounds: { ...camera.bounds },
  };
};

export const writeProjectionMatrix = (
  project: (pose: Pose) => WebGLProjectedPose,
  viewport: Viewport,
  matrix: Float32Array,
): void => {
  // An affine projection is determined by the origin and three basis vectors.
  const zero = project({ x: 0, y: 0, z: 0 });
  const axes = [project({ x: 1, y: 0, z: 0 }), project({ x: 0, y: 1, z: 0 }), project({ x: 0, y: 0, z: 1 })];
  axes.forEach((axis, index) => {
    matrix[index * 4] = (axis.x - zero.x) * 2 / viewport.width;
    matrix[index * 4 + 1] = (zero.y - axis.y) * 2 / viewport.height;
    matrix[index * 4 + 2] = (axis.visibilityDepth - zero.visibilityDepth) * 2;
    matrix[index * 4 + 3] = 0;
  });
  matrix[12] = zero.x * 2 / viewport.width - 1;
  matrix[13] = 1 - zero.y * 2 / viewport.height;
  matrix[14] = zero.visibilityDepth * 2 - 1;
  matrix[15] = 1;
};

export const drawMarker = <State>(renderer: Renderer, { frame, marker }: DrawingFrame<State>): void => {
  if (marker) renderer.draw(frame.position, frame.position.visibilityDepth, frame.viewport, marker);
};

export const animateWebGLDrawing = <State>(
  canvas: HTMLCanvasElement,
  motion: MotionSource<State>,
  options: WebGLDrawingOptions<State>,
  drawing?: WebGLDrawing<State>,
): WebGLController => {
  let surface: DrawingSurface<State> | undefined;
  let redrawDrawing: (() => void) | undefined;
  let lastDrawInput: { camera: OrthographicCamera | undefined; pose: Pose; planarDepth: number; marker: WebGLMarkerOptions | null } | undefined;
  let restoring = false;
  let drawingCleared = false;
  let pendingSteps = drawing?.initialSteps ?? 0;
  const clearHistory = (): void => {
    drawing?.clear();
    redrawDrawing = undefined;
    lastDrawInput = undefined;
    drawingCleared = false;
  };
  const initialCamera = options.camera;
  let cameraOption = initialCamera && typeof initialCamera !== 'function' ? snapshotCamera(initialCamera) : initialCamera;
  let framing = options.framing ?? {};
  let lighting = resolveWebGLLighting(options.lighting === undefined ? false : options.lighting);
  const gl = canvas.getContext('webgl', { alpha: true, depth: true, antialias: false });
  if (!gl) throw new TypeError('canvas must provide a WebGL rendering context');

  let renderer: Renderer | undefined;
  let controller: Controller | undefined;
  let disposed = false;
  let lost = gl.isContextLost();
  let stopDimensions = (): void => undefined;

  const measureViewport = () => {
    const rect = canvas.getBoundingClientRect();
    return canvas.width > 0 && canvas.height > 0
      ? { width: rect.width, height: rect.height }
      : { width: 0, height: 0 };
  };

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    clearHistory();
    stopDimensions();
    renderer?.dispose();
    surface?.dispose?.();
    surface = undefined;
    renderer = undefined;
  };

  const attachRenderer = (): void => {
    renderer = createRenderer(gl);
    surface = drawing?.attach(renderer);
  };
  const pause = (): void => controller?.pause();

  try {
    if (!lost) attachRenderer();
    controller = createController({
      target: canvas,
      source: motion,
      measureViewport,
      framing,
      markerScale: options.markerScale,
      autoplay: options.autoplay,
      offscreen: options.offscreen ?? true,
      platform: options.platform,
      onReset() {
        clearHistory();
        pendingSteps = drawing?.initialSteps ?? 0;
      },
      onDispose: cleanup,
      observeAvailability(notify) {
        const onLost = (event: Event): void => {
          event.preventDefault();
          lost = true;
          // Lost-context resources are invalidated by the browser; drop all handles.
          renderer = undefined;
          surface = undefined;
          notify(false);
        };
        const onRestored = (): void => {
          if (disposed) return;
          try {
            attachRenderer();
            lost = false;
            restoring = true;
            notify(true);
          } catch (error) {
            controller?.dispose();
            throw error;
          } finally {
            restoring = false;
          }
        };
        canvas.addEventListener('webglcontextlost', onLost);
        canvas.addEventListener('webglcontextrestored', onRestored);
        // Bitmap attribute changes need invalidation even when CSS size is fixed
        // and the animation is paused (ResizeObserver alone does not cover them).
        const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => {
          if (disposed) return;
          if (!lost) {
            try { notify(true); }
            catch (error) { controller?.dispose(); throw error; }
          }
        });
        observer?.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
        stopDimensions = () => observer?.disconnect();
        if (lost) notify(false);
        return () => {
          canvas.removeEventListener('webglcontextlost', onLost);
          canvas.removeEventListener('webglcontextrestored', onRestored);
          stopDimensions();
        };
      },
      render(frame, advance) {
        if (lost || !renderer) {
          // An explicit presentation update while unavailable must be applied
          // on recovery. Lighting-only updates bypass this render callback.
          lastDrawInput = undefined;
          drawingCleared = false;
          return;
        }
        if (restoring && drawingCleared) {
          renderer.resize(canvas.width, canvas.height);
          renderer.clear();
          renderer.present();
          return;
        }
        const replay = restoring ? lastDrawInput : undefined;
        const target = renderer;
        let resized = target.resize(canvas.width, canvas.height);
        const prepare = (frame: Frame<State>) => {
          const camera = typeof cameraOption === 'function'
            ? replay ? replay.camera : snapshotCamera(cameraOption(frame))
            : cameraOption;
          const pose = replay ? replay.pose : options.position ? { ...frame.pose, ...options.position(frame) } : frame.pose;
          const planarDepth = replay ? replay.planarDepth : camera ? 0.5 : typeof options.visibilityDepth === 'function'
            ? options.visibilityDepth(frame)
            : options.visibilityDepth ?? 0.5;
          const project = (point: Pose): WebGLProjectedPose => camera
            ? projectOrthographic(point, frame.viewport, camera, framing)
            : { ...frame.project(point), visibilityDepth: planarDepth };
          const position = project(pose);
          const webglFrame: WebGLFrame<State> = { ...frame, pose, position, project };
          const scaleX = Math.abs(position.scaleX);
          const scaleY = Math.abs(position.scaleY);
          const viewScale: readonly [number, number, number] = [
            scaleX > 0 ? frame.viewport.width / canvas.width / scaleX : 1,
            scaleY > 0 ? frame.viewport.height / canvas.height / scaleY : 1,
            camera ? (camera.far ?? 100) - (camera.near ?? 0.1) : 1,
          ];
          // Validate the view before changing retained samples or their buffers.
          target.setLighting(lighting, viewScale, lightingDirectionInView(lighting, camera));
          const appearance = replay ? replay.marker : typeof options.marker === 'function' ? options.marker(webglFrame) : options.marker ?? {};
          const marker: WebGLMarkerOptions | null = appearance === null ? null : {
            ...appearance, color: appearance.color ? [...appearance.color] as [number, number, number] : undefined,
          };
          const input = { frame: webglFrame, marker, camera, planarDepth };
          if (!replay) surface?.update(input, pause);
          return { input, viewScale };
        };
        // Build CPU geometry in the first drawable viewport. Only the final
        // sample needs a GPU upload, lighting pass and presentation.
        const steps = pendingSteps;
        pendingSteps = 0;
        let scene = prepare(frame);
        for (let i = 0; advance && i < steps && !drawing?.isPaintPaused?.(); i++) {
          scene = prepare(advance());
        }
        const { input, viewScale } = scene;
        const { camera, planarDepth, marker } = input;
        // Lighting changes only redraw this scene: never evaluate application
        // callbacks again or deposit/replace any of its retained samples.
        const draw = () => {
          if (lost || !renderer || canvas.width === 0 || canvas.height === 0) return;
          resized = renderer.resize(canvas.width, canvas.height) || resized;
          renderer.setLighting(lighting, viewScale, lightingDirectionInView(lighting, camera));
          if (!resized) renderer.clear();
          if (surface) surface.draw(input);
          else drawMarker(renderer, input);
          renderer.present();
          resized = false;
        };
        draw();
        lastDrawInput = { camera, pose: { ...input.frame.pose }, planarDepth, marker };
        drawingCleared = false;
        redrawDrawing = draw;
      },
    });
  } catch (error) {
    cleanup();
    throw error;
  }

  const runtime = controller;
  if (drawing?.isPaintPaused?.()) runtime.pause();
  return {
    ...runtime,
    isPaintFull: () => drawing?.isPaintFull?.() ?? false,
    resume() { if (!drawing?.isPaintPaused?.()) runtime.resume(); },
    setFraming(nextFraming) {
      if (disposed) return;
      const previous = framing;
      framing = nextFraming;
      try { runtime.setFraming(nextFraming); }
      catch (error) { framing = previous; throw error; }
    },
    setCamera(nextCamera) {
      if (disposed) return;
      const previous = cameraOption;
      cameraOption = nextCamera ? snapshotCamera(nextCamera) : undefined;
      try { runtime.setFraming(framing); }
      catch (error) { cameraOption = previous; throw error; }
    },
    setLighting(value) {
      if (disposed) return;
      const next = resolveWebGLLighting(value);
      const previous = lighting;
      lighting = next;
      try { redrawDrawing?.(); }
      catch (error) { lighting = previous; throw error; }
    },
    clear() {
      if (disposed) return;
      clearHistory();
      pendingSteps = 0;
      drawingCleared = true;
      if (lost || !renderer || canvas.width === 0 || canvas.height === 0) return;
      renderer.resize(canvas.width, canvas.height);
      renderer.clear();
      renderer.present();
    },
  };
};
