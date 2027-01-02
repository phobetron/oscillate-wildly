import type { Bounds, MotionSample, Point3D, StatefulMotion } from '../core';
import { createStatefulMotion, type NumericalOptions } from './numerical';

export interface LorenzOptions extends NumericalOptions {
  readonly sigma?: number;
  readonly rho?: number;
  readonly beta?: number;
  readonly initialX?: number;
  readonly initialY?: number;
  readonly initialZ?: number;
}

export interface LorenzSample extends MotionSample, Point3D {
  readonly timeSeconds: number;
}

export const createLorenzMotion = (options: LorenzOptions = {}): StatefulMotion<LorenzSample> => {
  const sigma = options.sigma ?? 10;
  const rho = options.rho ?? 28;
  const beta = options.beta ?? 8 / 3;
  const initialX = options.initialX ?? 18.89688574723792;
  const initialY = options.initialY ?? 2.799477162418296;
  const initialZ = options.initialZ ?? 53.555488125917094;
  if (![sigma, rho, beta, initialX, initialY, initialZ].every(Number.isFinite)) throw new RangeError('Lorenz parameters must be finite');
  // Fixed envelope sampled from the nominal seeded trajectory, with margin.
  const bounds: Bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1.1 };
  return createStatefulMotion({
    name: 'lorenz',
    bounds,
    initialState: [initialX, initialY, initialZ] as const,
    initialTimeSeconds: 40 * 0.01,
    derivative: ([x, y, z]) => [sigma * (y - x), x * (rho - z) - y, x * y - beta * z] as const,
    snapshot: ([x, y, z], timeSeconds) => ({ timeSeconds, x, y, z }),
    // Legacy Lorenz used h = .01 at 24 updates per second.
    timeScale: options.timeScale ?? 0.24,
    runawayLimit: options.runawayLimit,
  });
};
