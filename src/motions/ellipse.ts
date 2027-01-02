import type { AnalyticMotion, AnalyticMotionOptions, AnalyticSample, InclinationOptions, Point3D } from '../core';
import { createAnalyticMotion } from './analytic';
import { inclinedPlane } from './inclination';

export interface EllipseOptions extends AnalyticMotionOptions, InclinationOptions {
  readonly radiusX?: number;
  readonly radiusY?: number;
}

export interface EllipseSample extends AnalyticSample, Point3D {
  readonly angleRadians: number;
}

export const createEllipseMotion = (options: EllipseOptions = {}): AnalyticMotion<EllipseSample> => {
  const radiusX = options.radiusX ?? 1;
  const radiusY = options.radiusY ?? 1;
  if (!Number.isFinite(radiusX) || radiusX <= 0 || !Number.isFinite(radiusY) || radiusY <= 0) {
    throw new RangeError('radiusX and radiusY must be finite numbers greater than zero');
  }
  const plane = inclinedPlane(options, radiusX, radiusY);

  return createAnalyticMotion('ellipse', plane.bounds, 15, options, (phase) => {
    const angleRadians = phase * Math.PI * 2;
    const x = -Math.sin(angleRadians) * radiusX;
    const radial = Math.cos(angleRadians) * radiusY;
    return { phase, angleRadians, x, y: plane.y(radial), z: plane.z(radial) };
  });
};
