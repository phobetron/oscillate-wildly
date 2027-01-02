/** A rectangular region in a motion's projected world coordinates. */
export interface Bounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Point3D extends Point2D {
  readonly z: number;
}

/** Raw model coordinates. A changed pathSegment signals a discontinuity. */
export interface MotionSample extends Point2D {
  readonly pathSegment?: number;
}

export interface AnalyticSample extends MotionSample {
  readonly phase: number;
}

export interface InclinationOptions {
  /** Radians about +X, rotating +Y toward +Z. Defaults to zero. */
  readonly inclination?: number;
}

export interface AnalyticMotionOptions {
  readonly periodSeconds?: number;
  /** Initial fraction of a traverse. Defaults to 0 forward or 1 in reverse. */
  readonly phase?: number;
  readonly direction?: 'forward' | 'reverse';
}

export interface AnalyticMotion<S extends AnalyticSample = AnalyticSample> {
  readonly kind: 'analytic';
  readonly bounds: Bounds;
  readonly periodSeconds: number;
  sample(elapsedSeconds: number): S;
  /** Direct geometric evaluation, including both endpoints, independent of playback. */
  at(phase: number): S;
}

export interface StatefulMotion<S extends MotionSample = MotionSample> {
  readonly kind: 'stateful';
  readonly bounds: Bounds;
  step(realSeconds: number): void;
  snapshot(): S;
  reset(): void;
}

export type MotionSource<S extends MotionSample = MotionSample> =
  | AnalyticMotion<S & AnalyticSample>
  | StatefulMotion<S>;

/** The sample delivered by playback, distributing over runtime choices of motion. */
export type SampleOf<M extends MotionSource> = M extends AnalyticMotion
  ? ReturnType<M['sample']>
  : M extends StatefulMotion ? ReturnType<M['snapshot']> : never;

export interface PlaybackOptions {
  readonly autoplay?: boolean;
  /** Limit scheduled renders per second without changing motion speed. */
  readonly fps?: number;
}

export interface Timing {
  readonly elapsedSeconds: number;
  /** Active animation time since the preceding callback, zero on start and reset. */
  readonly deltaSeconds: number;
}

export interface AnimationController {
  pause(): void;
  resume(): void;
  reset(): void;
  dispose(): void;
  isPaused(): boolean;
}

/** Adapter coordinates and appearance after mapping a sample for display. */
export interface Pose extends Point2D {
  readonly z?: number;
  /** Nonnegative marker-size multiplier, independent of geometric or clipping depth. */
  readonly scale?: number;
  readonly opacity?: number;
}

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface RendererController extends AnimationController {
  setFraming(framing: Framing): void;
  setMarkerScale(options: MarkerScaleOptions): void;
}

/** Applied after interpolation. Pass false for a constant marker size. */
export type MarkerScaleOptions = false | {
  /** Amplifies deviation from base marker size (scale 1). 0 disables variation; defaults to 1. */
  readonly strength?: number;
  /** Lower marker-size clamp, finite and nonnegative. Defaults to 0. */
  readonly min?: number;
  /** Upper marker-size clamp, finite and at least the minimum. Omit for no upper limit. */
  readonly max?: number;
};

export type FrameFit = 'cover' | 'contain' | 'stretch';

/**
 * Maps a world-space bounds rectangle to a viewport. Offsets are fractions of
 * the viewport dimensions, so 0.1 moves the result right/down by 10%.
 */
export interface Framing {
  /** Defaults to contain, with padding of 16 CSS pixels or one quarter of the shorter viewport side, whichever is smaller. */
  readonly fit?: FrameFit;
  readonly zoom?: number;
  /** Fixed CSS-pixel inset for contain framing; consumers size it for custom or varying markers. */
  readonly padding?: number;
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly bounds?: Bounds;
}

export interface ProjectedPose extends Pose {
  /** Normalized camera depth: near is zero and far is one; outside values clip. */
  readonly visibilityDepth?: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

/** The complete renderer-facing result for one animation frame. */
export interface Frame<S> {
  /** The original, unprojected motion sample. */
  readonly sample: S;
  /** Adapter presentation, interpolated between fixed steps for numerical motions. */
  readonly pose: Pose;
  readonly screen: ProjectedPose;
  readonly viewport: Viewport;
  readonly elapsedSeconds: number;
  readonly pathSegment?: number;
  /** Map a raw sample of this motion and project it without simulation interpolation. */
  readonly projectSample: (sample: S) => ProjectedPose;
  /** Project an already mapped display pose without applying motion or scale mappings. */
  project(pose: Pose): ProjectedPose;
}
