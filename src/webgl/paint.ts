import type { MotionSource } from '../core';
import { animateWebGLDrawing } from './controller';
import type { WebGLController, WebGLDrawingOptions } from './controller';
import { createPaintDrawing } from './paint-drawing';
import type { WebGLPaintOptions } from './paint-drawing';

export type { WebGLController, WebGLFrame, WebGLProjectedPose } from './controller';
export type { WebGLLightingOptions } from './lighting';
export type { WebGLPaintOptions } from './paint-drawing';
export type { WebGLColor, WebGLMarkerOptions } from './renderer';

export interface AnimateWebGLPaintOptions<State> extends WebGLDrawingOptions<State> {
  /** Paint retention settings. Omit to use the default sample budget and pause policy. */
  readonly paint?: true | WebGLPaintOptions;
  /** Called once when the brush fills its sample budget and pauses. Clear or reset starts a new budget. */
  readonly onPaintLimit?: () => void;
}

/** Draw world-space ribbon paint without including the trail or accumulation modes. */
export const animateWebGLPaint = <State>(
  canvas: HTMLCanvasElement,
  motion: MotionSource<State>,
  options: AnimateWebGLPaintOptions<State> = {},
): WebGLController => animateWebGLDrawing(canvas, motion, options,
  createPaintDrawing(options.paint === true ? {} : options.paint ?? {}, () => options.onPaintLimit?.()));
