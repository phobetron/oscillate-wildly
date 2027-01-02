import type { AnalyticMotion, AnalyticMotionOptions, AnalyticSample, InclinationOptions, Point3D } from '../core';
import { inclinedPlane } from './inclination';
import { createAnalyticMotion } from './analytic';

export type RoseOptions = AnalyticMotionOptions & InclinationOptions;

export interface RoseSample extends AnalyticSample, Point3D {
  readonly radialAngleRadians: number;
  readonly petalAngleRadians: number;
}

/** The default phase relationship retains the original rose shape. */
export const createRoseMotion = (options: RoseOptions = {}): AnalyticMotion<RoseSample> => {
  const plane = inclinedPlane(options, 1, 1);

  return createAnalyticMotion('rose', plane.bounds, 15 * Math.PI, options, (phase) => {
    const radialAngleRadians = phase * Math.PI * 4;
    const petalAngleRadians = phase * Math.PI * 10;
    const radius = Math.sin(radialAngleRadians);
    const x = radius * Math.cos(petalAngleRadians);
    const radialY = radius * Math.sin(petalAngleRadians);
    return { phase, radialAngleRadians, petalAngleRadians, x, y: plane.y(radialY), z: plane.z(radialY) };
  });
};
