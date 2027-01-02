import type { MotionSample, MotionSource, SampleOf } from '../core';
import { animateWebGLDrawing } from './controller';
import type { WebGLController, WebGLDrawingOptions } from './controller';
import { createPaintDrawing } from './paint-drawing';
import type { WebGLPaintOptions } from './paint-drawing';

export type { WebGLController, WebGLFrame, WebGLProjectedPose } from './controller';
export type { WebGLLightingOptions } from './lighting';
export type { WebGLPaintOptions } from './paint-drawing';
export type { WebGLColor, WebGLMarkerOptions } from './renderer';

export interface AnimateWebGLPaintOptions<Sample extends MotionSample> extends WebGLDrawingOptions<Sample> {
  /** Paint retention settings. Omit to use the default sample budget and pause policy. */
  readonly paint?: true | WebGLPaintOptions;
  /** Called once when the brush fills its sample budget and pauses. Clear or reset starts a new budget. */
  readonly onPaintLimit?: () => void;
}

/** Draw world-space ribbon paint without including the trail or accumulation modes. */
export function animateWebGLPaint<S extends MotionSample, M extends MotionSource<S> = MotionSource<S>>(
  canvas: HTMLCanvasElement,
  motion: M,
  options?: AnimateWebGLPaintOptions<SampleOf<M>>,
): WebGLController;
export function animateWebGLPaint<Sample extends MotionSample>(
  canvas: HTMLCanvasElement,
  motion: MotionSource<Sample>,
  options: AnimateWebGLPaintOptions<Sample> = {},
): WebGLController {
  return animateWebGLDrawing(canvas, motion, options,
    createPaintDrawing(options.paint === true ? {} : options.paint ?? {}, () => options.onPaintLimit?.()));
}
