import { projectToCssPixels } from '../core/framing';
import type { Frame, Framing, MarkerScaleOptions, MotionSample, Pose, RendererController, Viewport } from '../core/types';
import { createMarkerScaleMapper } from './markerScale';
import { createPlayback, type PlaybackConfig } from './playback';
import { toPose } from './presentation';

export type { Frame } from '../core/types';

interface RenderContext<S extends MotionSample> {
  /** Match interpolation of retained 3D points to the planar display. */
  readonly previous: S;
  readonly alpha: number;
  readonly scaleMarker: (pose: Pose) => Pose;
  readonly frameAt: (sample: S, elapsedSeconds: number) => Frame<S>;
  /** Available for seeding drawing history on a still frame. */
  readonly advance?: () => Frame<S>;
}

export interface CreateControllerOptions<S extends MotionSample> extends Omit<PlaybackConfig<S>, 'render' | 'measure'> {
  readonly target: object;
  readonly measureViewport: () => Viewport;
  readonly render: (frame: Frame<S>, context: RenderContext<S>) => void;
  /** Return a cached pose, null for a cleared drawing, or undefined for a fresh frame. */
  readonly replayPose?: () => Pose | null | undefined;
  /** Invalidate saved drawing inputs even if a view change cannot render yet. */
  readonly onDeferredRedraw?: () => void;
  readonly framing?: Framing;
  readonly markerScale?: MarkerScaleOptions;
  readonly mapSample?: (sample: S) => Pose;
}

const validViewport = (viewport: Viewport): boolean =>
  Number.isFinite(viewport.width) && Number.isFinite(viewport.height) && viewport.width > 0 && viewport.height > 0;

const snapshotFraming = (settings: Framing): Framing => ({
  ...settings, bounds: settings.bounds && { ...settings.bounds },
});

const interpolate = (from: Pose, to: Pose, amount: number): Pose => {
  const channel = (a: number | undefined, b: number | undefined): number | undefined =>
    a === undefined || b === undefined ? (b ?? a) : a + (b - a) * amount;
  const scale = channel(from.scale, to.scale);
  const z = channel(from.z, to.z);
  const opacity = channel(from.opacity, to.opacity);
  return {
    x: from.x + (to.x - from.x) * amount,
    y: from.y + (to.y - from.y) * amount,
    ...(z === undefined ? {} : { z }),
    ...(scale === undefined ? {} : { scale }),
    ...(opacity === undefined ? {} : { opacity }),
  };
};

export function createController<S extends MotionSample>(options: CreateControllerOptions<S>): RendererController {
  const source = options.source;
  let framing = snapshotFraming(options.framing ?? {});
  let scaleMarker = createMarkerScaleMapper(options.markerScale);
  const mapSample = options.mapSample ?? ((sample: S) => toPose(source, sample));
  let disposed = false;

  // Keep the projection stable across ticks so paths can cache their geometry.
  // An old frame retains its original projection after a resize or settings update.
  const createView = (viewport: Viewport, settings: Framing, scale: (point: Pose) => Pose) => {
    const project = (point: Pose) => projectToCssPixels(point, viewport, settings, source.bounds);
    const projectSample = (sample: S) => project(scale(mapSample(sample)));
    const frameFor = (sample: S, pose: Pose, elapsedSeconds: number): Frame<S> => ({
      sample, pose, screen: project(pose), viewport, elapsedSeconds, project, projectSample,
      ...(sample.pathSegment === undefined ? {} : { pathSegment: sample.pathSegment }),
    });
    const frameAt = (sample: S, elapsedSeconds: number) => frameFor(sample, scale(mapSample(sample)), elapsedSeconds);
    return { viewport, settings, scale, frameFor, frameAt };
  };
  let view: ReturnType<typeof createView>;

  const { redraw, ...controller } = createPlayback<S>({
    ...options,
    measure() {
      const viewport = options.measureViewport();
      if (!validViewport(viewport)) return false;
      if (!view || view.settings !== framing || view.scale !== scaleMarker
        || view.viewport.width !== viewport.width || view.viewport.height !== viewport.height) {
        view = createView({ width: viewport.width, height: viewport.height }, framing, scaleMarker);
      }
      return true;
    },
    render(sample, timing, previous, alpha, advance) {
      const { frameAt, frameFor } = view;
      const prior = source.kind === 'stateful' && previous.pathSegment === sample.pathSegment ? previous : sample;
      let pose = advance && options.replayPose?.();
      if (pose === null) return;
      if (!pose) {
        const current = mapSample(sample);
        pose = scaleMarker(prior === sample ? current : interpolate(mapSample(prior), current, alpha));
      }
      options.render(frameFor(sample, pose, timing.elapsedSeconds), {
        previous: prior, alpha, scaleMarker, frameAt,
        advance: advance && (() => {
          const next = advance();
          return frameAt(next.sample, next.elapsedSeconds);
        }),
      });
    },
    onDispose() {
      disposed = true;
      options.onDispose?.();
    },
  });
  const redrawView = () => {
    if (!redraw()) options.onDeferredRedraw?.();
  };
  return {
    ...controller,
    setFraming(nextFraming) {
      if (disposed) return;
      const previousFraming = framing;
      framing = snapshotFraming(nextFraming);
      try {
        redrawView();
      } catch (error) {
        framing = previousFraming;
        throw error;
      }
    },
    setMarkerScale(nextOptions) {
      if (disposed) return;
      const next = createMarkerScaleMapper(nextOptions);
      const previousScaleMarker = scaleMarker;
      scaleMarker = next;
      try {
        redrawView();
      } catch (error) {
        scaleMarker = previousScaleMarker;
        throw error;
      }
    },
  };
}
