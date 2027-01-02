import type { AnalyticMotion, AnalyticMotionOptions, AnalyticSample, Bounds, Point3D } from '../core';
import { createAnalyticMotion } from './analytic';

export interface HelixOptions extends AnalyticMotionOptions {
  /** Radius in the XY plane. Defaults to 1. */
  readonly radius?: number;
  /** Length along the positive Z axis. Defaults to 2. */
  readonly length?: number;
  /** Signed revolutions about the Z axis, with a finite angular span. Defaults to 4. */
  readonly turns?: number;
}

export interface HelixSample extends AnalyticSample, Point3D {
  readonly angleRadians: number;
}

export const createHelixMotion = (options: HelixOptions = {}): AnalyticMotion<HelixSample> => {
  const radius = options.radius ?? 1;
  const length = options.length ?? 2;
  const turns = options.turns ?? 4;
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(length) || length <= 0) {
    throw new RangeError('helix radius and length must be finite numbers greater than zero');
  }
  const angleSpanRadians = turns * (2 * Math.PI);
  if (!Number.isFinite(turns) || !Number.isFinite(angleSpanRadians) || turns === 0) {
    throw new RangeError('helix turns must be nonzero with a finite angular span');
  }
  // The planar adapters frame X against the axial coordinate.
  const bounds: Bounds = { minX: -radius, maxX: radius, minY: 0, maxY: length };

  return createAnalyticMotion('helix', bounds, 12, options, (phase, pathSegment) => {
    const angleRadians = phase * angleSpanRadians;
    const x = radius * Math.cos(angleRadians);
    const y = radius * Math.sin(angleRadians);
    const z = phase * length;
    return { phase, angleRadians, x, y, z, pathSegment };
  });
};
