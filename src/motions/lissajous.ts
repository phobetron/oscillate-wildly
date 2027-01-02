import type { AnalyticMotion, AnalyticMotionOptions, AnalyticSample, Bounds, Point3D } from '../core';
import { createAnalyticMotion } from './analytic';

export interface LissajousOptions extends AnalyticMotionOptions {
  /** Complete horizontal cycles during one period. */
  readonly cyclesX?: number;
  /** Complete vertical cycles during one period. */
  readonly cyclesY?: number;
  /** Complete Z-axis cycles during one period. */
  readonly cyclesZ?: number;
}

export interface LissajousSample extends AnalyticSample, Point3D {
  readonly xAngleRadians: number;
  readonly yAngleRadians: number;
  readonly zAngleRadians: number;
}

export const createLissajousMotion = (options: LissajousOptions = {}): AnalyticMotion<LissajousSample> => {
  const cyclesX = options.cyclesX ?? 5;
  const cyclesY = options.cyclesY ?? 4;
  const cyclesZ = options.cyclesZ ?? 3;
  if (!Number.isSafeInteger(cyclesX) || cyclesX <= 0 || !Number.isSafeInteger(cyclesY) || cyclesY <= 0) {
    throw new RangeError('cyclesX and cyclesY must be positive integers');
  }
  if (!Number.isSafeInteger(cyclesZ) || cyclesZ <= 0) {
    throw new RangeError('cyclesZ must be a positive integer');
  }
  const bounds: Bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };

  return createAnalyticMotion('lissajous', bounds, 60, options, (phase) => {
    const xAngleRadians = phase * cyclesX * Math.PI * 2;
    const yAngleRadians = phase * cyclesY * Math.PI * 2;
    const zAngleRadians = phase * cyclesZ * Math.PI * 2;
    const x = -Math.cos(xAngleRadians);
    const y = Math.sin(yAngleRadians);
    const z = Math.sin(zAngleRadians);
    return { phase, xAngleRadians, yAngleRadians, zAngleRadians, x, y, z };
  });
};
