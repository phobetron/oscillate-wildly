import type { MotionSample, Pose } from '../core';
import { writeProjectionMatrix } from './controller';
import type { WebGLDrawing } from './controller';
import { createPaintRenderer } from './paint-renderer';
import { createRibbonBrush, createTrimmingPaintBrush } from './ribbon';
import type { PaintBrush } from './ribbon';

export interface WebGLPaintOptions {
  /** Fixed 1/120-second steps painted before the first frame and on reset. Nonnegative safe integer, default 0. */
  readonly initialSteps?: number;
  /** Maximum retained brush samples. Positive safe integer; defaults to 12000. */
  readonly maxSamples?: number;
  /** Pause to preserve earlier paint (default), or replace oldest paint while continuing. */
  readonly limitBehavior?: 'pause' | 'trim-oldest';
}

export const createPaintDrawing = <Sample extends MotionSample>(paint: WebGLPaintOptions, onPaintLimit?: () => void): WebGLDrawing<Sample> => {
  const initialSteps = paint.initialSteps === undefined ? 0 : paint.initialSteps;
  if (!Number.isSafeInteger(initialSteps) || initialSteps < 0) {
    throw new RangeError('WebGL paint initialSteps must be a nonnegative safe integer');
  }
  const paintLimitBehavior = paint.limitBehavior ?? 'pause';
  if (paintLimitBehavior !== 'pause' && paintLimitBehavior !== 'trim-oldest') {
    throw new TypeError('WebGL paint limitBehavior must be pause or trim-oldest');
  }
  const ribbon: PaintBrush = paintLimitBehavior === 'trim-oldest'
    ? createTrimmingPaintBrush(paint.maxSamples) : createRibbonBrush(paint.maxSamples);
  let previousBrushPose: Pose | undefined;
  let previousBrushPathSegment: number | undefined;
  let brushBasis: { x: number[]; y: number[]; xx: number; yy: number; xy: number; determinant: number; preserveViewPlane: boolean } | undefined;
  let currentBrush = false;
  const projection = new Float32Array(16);
  const resetStroke = (): void => {
    previousBrushPose = undefined;
    previousBrushPathSegment = undefined;
    brushBasis = undefined;
  };

  return {
    initialSteps,
    clear() { ribbon.clear(); resetStroke(); },
    isPaintFull: () => ribbon.full,
    isPaintPaused: () => paintLimitBehavior === 'pause' && currentBrush && ribbon.full,
    attach(renderer) {
      const surface = createPaintRenderer(renderer.geometry);
      return {
        update({ frame, marker, camera }, pause) {
          const { pose, project } = frame;
          currentBrush = marker !== null;
          if (marker !== null) {
            if (previousBrushPose && previousBrushPathSegment !== frame.pathSegment) {
              ribbon.breakStroke();
              previousBrushPose = undefined;
              brushBasis = undefined;
            }
            const radius = (marker.radius ?? 5) * (pose.scale ?? 1);
            if (!Number.isFinite(radius) || radius < 0 || (marker.radius ?? 5) < 0 || (pose.scale ?? 1) < 0) {
              throw new RangeError('WebGL brush radius and scale must be finite and non-negative');
            }
            // Calibrate the brush in its starting view once per stroke. Keep
            // this basis for future samples so camera motion cannot twist paint.
            if (!brushBasis) {
              const origin = project({ x: 0, y: 0, z: 0 });
              const axes = [project({ x: 1, y: 0, z: 0 }), project({ x: 0, y: 1, z: 0 }), project({ x: 0, y: 0, z: 1 })];
              const x = axes.map((axis) => axis.x - origin.x);
              const y = axes.map((axis) => axis.y - origin.y);
              const xx = x.reduce((sum, value) => sum + value * value, 0);
              const yy = y.reduce((sum, value) => sum + value * value, 0);
              const xy = x.reduce((sum, value, index) => sum + value * y[index], 0);
              const determinant = xx * yy - xy * xy;
              if (Number.isFinite(determinant) && determinant > 0) {
                brushBasis = { x, y, xx, yy, xy, determinant, preserveViewPlane: camera === undefined };
              }
            }
            const delta = previousBrushPose ? [pose.x - previousBrushPose.x, pose.y - previousBrushPose.y, (pose.z ?? 0) - (previousBrushPose.z ?? 0)] : [0, 0, 0];
            const dx = brushBasis?.x.reduce((sum, value, index) => sum + value * delta[index], 0) ?? 0;
            const dy = brushBasis?.y.reduce((sum, value, index) => sum + value * delta[index], 0) ?? 0;
            const length = Math.hypot(dx, dy);
            const nx = length > 0 ? -dy / length : 0;
            const ny = length > 0 ? dx / length : 1;
            if (brushBasis && radius > 0) {
              const { x, y, xx, yy, xy, determinant, preserveViewPlane } = brushBasis;
              const a = (yy * nx - xy * ny) / determinant;
              const b = (xx * ny - xy * nx) / determinant;
              const side = { x: x[0] * a + y[0] * b, y: x[1] * a + y[1] * b, z: x[2] * a + y[2] * b };
              const worldPerPixel = Math.hypot(side.x, side.y, side.z);
              const wasFull = ribbon.full;
              const footprint = marker.shape === 'square' ? Math.abs(nx) + Math.abs(ny) : 1;
              const axisX = x.map((value, index) => radius * (value * yy - y[index] * xy) / determinant);
              const axisY = y.map((value, index) => radius * (value * xx - x[index] * xy) / determinant);
              ribbon.add(pose, frame.elapsedSeconds, 2 * radius * worldPerPixel * footprint, side, marker.color ?? [1, 0, 0], {
                shape: marker.shape ?? 'circle',
                axisX: { x: axisX[0], y: axisX[1], z: axisX[2] },
                axisY: { x: axisY[0], y: axisY[1], z: axisY[2] },
                preserveViewPlane,
              });
              previousBrushPose = { ...pose };
              previousBrushPathSegment = frame.pathSegment;
              if (ribbon.full && paintLimitBehavior === 'pause') {
                pause();
                if (!wasFull) onPaintLimit?.();
              }
            } else {
              // Contain padding can collapse a tiny viewport to zero drawable
              // scale. Lift the brush instead of inverting a singular mapping.
              ribbon.breakStroke();
              resetStroke();
            }
          } else {
            ribbon.breakStroke();
            resetStroke();
          }
        },
        draw({ frame }) {
          const footprints = ribbon.footprints;
          if (footprints.count === 0) return;
          writeProjectionMatrix(frame.project, frame.viewport, projection);
          surface.drawPaintFootprints(footprints, projection);
        },
        dispose: surface.dispose,
      };
    },
  };
};
