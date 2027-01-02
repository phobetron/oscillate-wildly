import type { MotionSample, MotionSource, SampleOf } from '../core';
import { createAccumulationDrawing } from './accumulation';
import type { WebGLAccumulationOptions } from './accumulation';
import { animateWebGLDrawing } from './controller';
import type { WebGLController, WebGLDrawingOptions } from './controller';
import { createPaintDrawing } from './paint-drawing';
import type { WebGLPaintOptions } from './paint-drawing';
import { createTrailDrawing } from './trail';
import type { WebGLTrailOptions } from './trail';

export type { WebGLAccumulationOptions } from './accumulation';
export type { WebGLController, WebGLFrame, WebGLProjectedPose } from './controller';
export type { WebGLLightingOptions } from './lighting';
export type { WebGLPaintOptions } from './paint-drawing';
export type { WebGLColor, WebGLMarkerOptions } from './renderer';
export type { WebGLTrailOptions } from './trail';

export interface AnimateWebGLOptions<Sample extends MotionSample> extends WebGLDrawingOptions<Sample> {
  /** Retain bounded world-space markers, including across view changes. true uses defaults. Defaults to false. */
  readonly accumulate?: boolean | WebGLAccumulationOptions;
  /** Paint a connected ribbon using the marker footprint, independently of marker shape. Exclusive with trail and accumulate. */
  readonly paint?: boolean | WebGLPaintOptions;
  /** Called once when a ribbon brush fills its sample budget and pauses. Not called in trim-oldest mode. Clear or reset starts a new budget. */
  readonly onPaintLimit?: () => void;
  /** Bounded, opaque connected tail. true uses defaults. Cannot be combined with accumulate. */
  readonly trail?: boolean | WebGLTrailOptions;
}

/**
 * Draw opaque camera-facing markers and optional tails using WebGL 1.
 * Owns the canvas's GL context, never its CSS or bitmap dimensions. Retained
 * world-space geometry is redrawn through the current camera on every frame.
 */
export function animateWebGL<S extends MotionSample, M extends MotionSource<S> = MotionSource<S>>(
  canvas: HTMLCanvasElement,
  motion: M,
  options?: AnimateWebGLOptions<SampleOf<M>>,
): WebGLController;
export function animateWebGL<Sample extends MotionSample>(
  canvas: HTMLCanvasElement,
  motion: MotionSource<Sample>,
  options: AnimateWebGLOptions<Sample> = {},
): WebGLController {
  const trail = options.trail ? options.trail === true ? {} : options.trail : undefined;
  const accumulation = options.accumulate ? options.accumulate === true ? {} : options.accumulate : undefined;
  const paint = options.paint ? options.paint === true ? {} : options.paint : undefined;
  if ([trail, accumulation, paint].filter(Boolean).length > 1) throw new TypeError('WebGL trail, accumulate, and paint cannot be combined');
  const drawing = trail ? createTrailDrawing<Sample>(trail)
    : accumulation ? createAccumulationDrawing<Sample>(accumulation)
      : paint ? createPaintDrawing<Sample>(paint, () => options.onPaintLimit?.()) : undefined;
  return animateWebGLDrawing(canvas, motion, options, drawing);
}
