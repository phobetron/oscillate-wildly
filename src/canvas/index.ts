import { createController } from '../runtime';
import type { Frame, Framing, MarkerScaleOptions, MotionSample, MotionSource, PlaybackOptions, Pose, RendererController, SampleOf } from '../core';

/** A Canvas 2D render callback. Coordinates are CSS pixels. */
export type CanvasRenderer<Sample extends MotionSample> = (
  frame: Frame<Sample>,
  context: CanvasRenderingContext2D,
) => void;

export interface CanvasMarkerOptions {
  /** Marker radius in CSS pixels. Defaults to 5. */
  readonly radius?: number;
  /** Any Canvas 2D fill style. Defaults to red. */
  readonly color?: string | CanvasGradient | CanvasPattern;
  /** Overrides the pose's opacity cue. */
  readonly opacity?: number;
}

export interface AnimateCanvasOptions<Sample extends MotionSample> extends PlaybackOptions {
  readonly framing?: Framing;
  readonly markerScale?: MarkerScaleOptions;
  /** Maps a model sample to the position and appearance used for display. */
  readonly mapSample?: (sample: Sample) => Pose;
  /** Lets the controller stop work while the canvas is outside the viewport. */
  readonly offscreen?: boolean;
  /** Clear the complete backing bitmap before each render. Defaults to true. */
  readonly clear?: boolean;
  readonly marker?: CanvasMarkerOptions | ((frame: Frame<Sample>) => CanvasMarkerOptions);
  /** Replaces the built-in marker renderer. */
  readonly render?: CanvasRenderer<Sample>;
}

const cssViewport = (canvas: HTMLCanvasElement) => {
  const rect = canvas.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
};

/** Draws the standard oscillate-wildly Canvas marker. */
export const renderCanvasMarker = <Sample extends MotionSample>(
  frame: Frame<Sample>,
  context: CanvasRenderingContext2D,
  options: CanvasMarkerOptions = {},
): void => {
  context.save();
  try {
    context.fillStyle = options.color ?? 'red';
    context.globalAlpha = options.opacity ?? frame.pose.opacity ?? 1;
    const scale = frame.pose.scale ?? 1;
    context.beginPath();
    context.arc(
      frame.screen.x,
      frame.screen.y,
      (options.radius ?? 5) * scale,
      0,
      Math.PI * 2,
    );
    context.fill();
  } finally {
    context.restore();
  }
};

/**
 * Animates a motion source on an existing canvas without changing its bitmap
 * dimensions or CSS sizing. Render callbacks receive a context scaled to CSS
 * pixels so they can use Frame.screen directly.
 */
export function animateCanvas<S extends MotionSample, M extends MotionSource<S> = MotionSource<S>>(
  canvas: HTMLCanvasElement,
  motion: M,
  options?: AnimateCanvasOptions<SampleOf<M>>,
): RendererController;
export function animateCanvas<Sample extends MotionSample>(
  canvas: HTMLCanvasElement,
  motion: MotionSource<Sample>,
  options: AnimateCanvasOptions<Sample> = {},
): RendererController {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new TypeError('canvas must provide a 2D rendering context');
  }

  return createController({
    target: canvas,
    source: motion,
    measureViewport: () => cssViewport(canvas),
    framing: options.framing,
    markerScale: options.markerScale,
    mapSample: options.mapSample,
    autoplay: options.autoplay,
    fps: options.fps,
    offscreen: options.offscreen ?? true,
    render: (frame: Frame<Sample>) => {
      const scaleX = canvas.width / frame.viewport.width;
      const scaleY = canvas.height / frame.viewport.height;

      context.save();
      try {
        context.setTransform(1, 0, 0, 1, 0, 0);
        if (options.clear ?? true) {
          context.clearRect(0, 0, canvas.width, canvas.height);
        }
        context.scale(scaleX, scaleY);
        if (options.render) {
          options.render(frame, context);
        } else {
          const marker = typeof options.marker === 'function' ? options.marker(frame) : options.marker;
          renderCanvasMarker(frame, context, marker);
        }
      } finally {
        context.restore();
      }
    },
  });
}
