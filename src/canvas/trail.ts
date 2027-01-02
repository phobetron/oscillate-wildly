import type { Frame, MotionSample, Pose } from '../core';
import { createTrailHistory } from '../runtime/trail';

export interface CanvasTrailOptions {
  /** Maximum retained positions. Must be a positive safe integer. Defaults to 128. */
  readonly maxSamples?: number;
  readonly color?: string | CanvasGradient | CanvasPattern;
  /** Line width in CSS pixels. Defaults to 1. */
  readonly width?: number;
}

export type CanvasTrailRenderer<Sample extends MotionSample = MotionSample> = (<S extends Sample>(
  frame: Frame<S>,
  context: CanvasRenderingContext2D,
) => void) & { clear(): void };

/**
 * Returns a bounded history renderer. Call it before a marker in a custom
 * Canvas renderer to draw the trail behind that marker.
 */
export const createCanvasTrail = <Sample extends MotionSample>(
  options: CanvasTrailOptions = {},
): CanvasTrailRenderer<Sample> => {
  const history = createTrailHistory<Pose>(options.maxSamples);

  const render: CanvasTrailRenderer<Sample> = (frame, context) => {
    history.add({ ...frame.pose }, frame.elapsedSeconds, frame.pathSegment);
    if (history.size < 2) return;
    const segments = history.segments();

    context.save();
    try {
      context.strokeStyle = options.color ?? 'rgba(255, 0, 0, 0.45)';
      context.lineWidth = options.width ?? 1;
      context.beginPath();
      for (const samples of segments) {
        const first = frame.project(samples[0]);
        context.moveTo(first.x, first.y);
        for (let index = 1; index < samples.length; index += 1) {
          const position = frame.project(samples[index]);
          context.lineTo(position.x, position.y);
        }
      }
      context.stroke();
    } finally {
      context.restore();
    }
  };
  render.clear = history.clear;
  return render;
};
