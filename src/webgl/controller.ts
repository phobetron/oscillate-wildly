import { projectOrthographic, validateOrthographicCamera } from '../core';
import type { Frame, Framing, MarkerScaleOptions, MotionSample, MotionSource, OrthographicCamera, PlaybackOptions, Point3D, Pose, ProjectedPose, RendererController, Viewport } from '../core';
import { createController } from '../runtime';
import { planarPose } from '../runtime/presentation';
import { modelOf } from '../motions/model';
import { cameraDepth } from './depth';
import { createRenderer } from './renderer';
import type { Renderer, WebGLMarkerOptions } from './renderer';
import { lightingDirectionInView, resolveWebGLLighting } from './lighting';
import type { WebGLLightingOptions } from './lighting';

export interface WebGLProjectedPose extends ProjectedPose {
  /** Near = 0, far = 1. Positions outside this interval are clipped. */
  readonly visibilityDepth: number;
}

export interface WebGLFrame<Sample extends MotionSample = MotionSample> extends Frame<Sample> {
  readonly screen: WebGLProjectedPose;
  project(pose: Pose): WebGLProjectedPose;
  readonly projectSample: (sample: Sample) => WebGLProjectedPose;
}

export interface WebGLDrawingOptions<Sample extends MotionSample> extends PlaybackOptions {
  readonly framing?: Framing;
  readonly markerScale?: MarkerScaleOptions;
  /** Map raw samples to adapter coordinates and appearance. Overrides the default planar and camera mappings. */
  readonly mapSample?: (sample: Sample) => Pose;
  /** Defaults to true, as with the Canvas adapter. */
  readonly offscreen?: boolean;
  /** Defaults to false (flat base colors). true or an options object enables render-time lighting; omitted fields use the default model. */
  readonly lighting?: boolean | WebGLLightingOptions;
  /** Opaque marker appearance, evaluated with the current projected frame. null skips drawing. */
  readonly marker?: WebGLMarkerOptions | ((frame: WebGLFrame<Sample>) => WebGLMarkerOptions | null);
  /** Fixed camera or callback evaluated once per fresh render before WebGL projection. Omit for planar framing. */
  readonly camera?: OrthographicCamera | ((frame: Frame<Sample>) => OrthographicCamera);
  /** Override drawing coordinates after sample mapping. Receives the planar frame. */
  readonly position?: (frame: Frame<Sample>) => Point3D;
  /** Planar visibility depth in [0, 1], independent of pose.scale. Defaults to 0.5. Camera mode derives it from position. */
  readonly visibilityDepth?: number | ((frame: Frame<Sample>) => number);
}

export interface WebGLController extends RendererController {
  /** Whether retained ribbon paint has filled its sample budget. Trim-oldest mode can remain full while animating. */
  isPaintFull(): boolean;
  /** Clear all drawing and retained history immediately, without resetting or redrawing the motion. */
  clear(): void;
  /** Replace the camera or callback and reproject retained drawing without changing motion/pause. undefined selects planar mode. */
  setCamera(camera: OrthographicCamera | undefined): void;
  /** Replace shading and redraw retained geometry without changing motion, samples, or pause state. true restores defaults; objects are snapshotted. */
  setLighting(lighting: boolean | WebGLLightingOptions): void;
}

export interface DrawingFrame<Sample extends MotionSample> {
  readonly frame: WebGLFrame<Sample>;
  readonly marker: WebGLMarkerOptions | null;
  readonly camera: OrthographicCamera | undefined;
  readonly planarDepth: number;
}

interface DrawingSurface<Sample extends MotionSample> {
  update(input: DrawingFrame<Sample>, pause: () => void): void;
  draw(input: DrawingFrame<Sample>): void;
  dispose?(): void;
}

/** Retained CPU state stays alive while its drawing surface is recreated on context restore. */
export interface WebGLDrawing<Sample extends MotionSample> {
  readonly initialSteps?: number;
  attach(renderer: Renderer): DrawingSurface<Sample>;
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

export const drawMarker = <Sample extends MotionSample>(renderer: Renderer, { frame, marker }: DrawingFrame<Sample>): void => {
  if (marker) renderer.draw(frame.screen, frame.screen.visibilityDepth, frame.viewport, marker);
};

export const animateWebGLDrawing = <Sample extends MotionSample>(
  canvas: HTMLCanvasElement,
  motion: MotionSource<Sample>,
  options: WebGLDrawingOptions<Sample>,
  drawing?: WebGLDrawing<Sample>,
): WebGLController => {
  let surface: DrawingSurface<Sample> | undefined;
  let redrawDrawing: (() => void) | undefined;
  // An empty drawing (null) can be replayed. Missing inputs (undefined) need a fresh frame.
  let lastDrawInput: { camera: OrthographicCamera | undefined; pose: Pose; planarDepth: number; marker: WebGLMarkerOptions | null } | null | undefined;
  let restoring = false;
  let pendingSteps = drawing?.initialSteps ?? 0;
  const invalidateReplay = (): void => {
    redrawDrawing = undefined;
    lastDrawInput = undefined;
  };
  const clearHistory = (): void => {
    drawing?.clear();
    invalidateReplay();
  };
  const initialCamera = options.camera;
  let cameraOption = initialCamera && typeof initialCamera !== 'function' ? snapshotCamera(initialCamera) : initialCamera;
  const model = options.mapSample ? undefined : modelOf(motion);
  const modelPointFor = (sample: Sample): Point3D | undefined =>
    !options.position && model !== undefined && model !== 'duffing' && 'z' in sample && typeof sample.z === 'number'
      ? { x: sample.x, y: sample.y, z: sample.z } : undefined;
  let framing = options.framing ?? {};
  let lighting = resolveWebGLLighting(options.lighting === undefined ? false : options.lighting);
  const gl = canvas.getContext('webgl', { alpha: true, depth: true, antialias: false });
  if (!gl) throw new TypeError('canvas must provide a WebGL rendering context');

  let renderer: Renderer | undefined;
  let controller: RendererController | undefined;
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
  const clearFrame = (): void => {
    if (!renderer || canvas.width === 0 || canvas.height === 0) return;
    renderer.resize(canvas.width, canvas.height);
    renderer.clear();
    renderer.present();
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
      mapSample: options.mapSample,
      autoplay: options.autoplay,
      fps: options.fps,
      offscreen: options.offscreen ?? true,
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
      onDeferredRedraw: invalidateReplay,
      replayPose() {
        if (!restoring) return;
        if (lastDrawInput !== null) return lastDrawInput?.pose;
        clearFrame();
        return null;
      },
      render(frame, { advance, previous, alpha, scaleMarker, frameAt }) {
        if (!renderer) return;
        const replay = restoring ? lastDrawInput : undefined;
        const target = renderer;
        const viewFraming = framing;
        let resized = target.resize(canvas.width, canvas.height);
        const prepare = (frame: Frame<Sample>, prior = frame.sample) => {
          const camera = typeof cameraOption === 'function'
            ? replay ? replay.camera : snapshotCamera(cameraOption(frame))
            : cameraOption;
          const { sample } = frame;
          const modelPoint = modelPointFor(sample);
          const poseFor = (planarFrame: Frame<Sample>, modelPoint: Point3D | undefined): Pose => {
            const point = options.position ? options.position(planarFrame) : camera ? modelPoint : undefined;
            const pose = point ? { ...planarFrame.pose, ...point } : planarFrame.pose;
            if (!camera || pose.z === undefined) return pose;
            const scale = cameraDepth({ x: pose.x, y: pose.y, z: pose.z }, camera, model, motion);
            return scaleMarker({ ...pose, scale });
          };
          const planarDepthFor = (planarFrame: Frame<Sample>): number => camera ? 0.5
            : typeof options.visibilityDepth === 'function' ? options.visibilityDepth(planarFrame)
              : options.visibilityDepth ?? 0.5;
          const pose = replay ? frame.pose : poseFor(frame, modelPoint);
          const planarDepth = replay ? replay.planarDepth : planarDepthFor(frame);
          const projectAtDepth = (point: Pose, depth: number): WebGLProjectedPose => camera
            ? projectOrthographic(point, frame.viewport, camera, viewFraming)
            : { ...frame.project(point), visibilityDepth: depth };
          const project = (point: Pose): WebGLProjectedPose => projectAtDepth(point, planarDepth);
          const screen = project(pose);
          const webglFrame: WebGLFrame<Sample> = {
            ...frame, pose, screen, project,
            projectSample(sample) {
              const planarFrame = frameAt(sample, frame.elapsedSeconds);
              return projectAtDepth(poseFor(planarFrame, modelPointFor(sample)), planarDepthFor(planarFrame));
            },
          };
          const scaleX = Math.abs(screen.scaleX);
          const scaleY = Math.abs(screen.scaleY);
          const viewScale: readonly [number, number, number] = [
            scaleX > 0 ? frame.viewport.width / canvas.width / scaleX : 1,
            scaleY > 0 ? frame.viewport.height / canvas.height / scaleY : 1,
            camera ? (camera.far ?? 100) - (camera.near ?? 0.1) : 1,
          ];
          // Validate the view before changing retained samples or their buffers.
          const planarModel = modelPoint ? model : undefined;
          target.setLighting(lighting, viewScale, lightingDirectionInView(lighting, camera, planarModel));
          const appearance = replay ? replay.marker : typeof options.marker === 'function' ? options.marker(webglFrame) : options.marker ?? {};
          const marker: WebGLMarkerOptions | null = appearance === null ? null : {
            ...appearance, color: appearance.color ? [...appearance.color] as [number, number, number] : undefined,
          };
          // A camera may be attached or removed after deposition. Store the
          // model coordinates in both cases and apply the planar view on draw.
          let drawingFrame = webglFrame;
          if (surface && !camera && modelPoint) {
            const priorPoint = prior === sample ? undefined : modelPointFor(prior);
            const retainedPoint = priorPoint ? {
              x: priorPoint.x + (modelPoint.x - priorPoint.x) * alpha,
              y: priorPoint.y + (modelPoint.y - priorPoint.y) * alpha,
              z: priorPoint.z + (modelPoint.z - priorPoint.z) * alpha,
            } : modelPoint;
            drawingFrame = {
              ...webglFrame,
              pose: { ...pose, ...retainedPoint },
              project: point => project(planarPose(model, point)),
            };
          }
          const input = { frame: drawingFrame, marker, camera, planarDepth };
          if (!replay) surface?.update(input, pause);
          return { input, viewScale, pose, planarModel };
        };
        // Build CPU geometry in the first drawable viewport. Only the final
        // sample needs a GPU upload, lighting pass and presentation.
        const steps = pendingSteps;
        pendingSteps = 0;
        let scene = prepare(frame, previous);
        for (let i = 0; advance && i < steps && !drawing?.isPaintPaused?.(); i++) {
          scene = prepare(advance());
        }
        const { input, viewScale, pose, planarModel } = scene;
        const { camera, planarDepth, marker } = input;
        // Lighting changes only redraw this scene: never evaluate application
        // callbacks again or deposit/replace any of its retained samples.
        const draw = () => {
          if (lost || !renderer || canvas.width === 0 || canvas.height === 0) return;
          resized = renderer.resize(canvas.width, canvas.height) || resized;
          renderer.setLighting(lighting, viewScale, lightingDirectionInView(lighting, camera, planarModel));
          if (!resized) renderer.clear();
          if (surface) surface.draw(input);
          else drawMarker(renderer, input);
          renderer.present();
          resized = false;
        };
        draw();
        lastDrawInput = { camera, pose: { ...pose }, planarDepth, marker };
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
      lastDrawInput = null;
      clearFrame();
    },
  };
};
