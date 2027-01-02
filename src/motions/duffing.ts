import type { Bounds, MotionSample, StatefulMotion } from '../core';
import { createStatefulMotion, type NumericalOptions } from './numerical';

export interface DuffingOptions extends NumericalOptions {
  readonly damping?: number;
  readonly forcing?: number;
  readonly angularFrequency?: number;
  readonly initialX?: number;
  readonly initialY?: number;
}

export interface DuffingSample extends MotionSample {
  readonly timeSeconds: number;
  /** Unwrapped forcing angle at the current model time, in radians. */
  readonly forcingPhaseRadians: number;
}

export const createDuffingMotion = (options: DuffingOptions = {}): StatefulMotion<DuffingSample> => {
  const damping = options.damping ?? 0.25;
  const forcing = options.forcing ?? 0.3;
  const angularFrequency = options.angularFrequency ?? 1;
  const initialX = options.initialX ?? 0.2;
  const initialY = options.initialY ?? -0.3;
  if (![damping, forcing, angularFrequency, initialX, initialY].every(Number.isFinite)) throw new RangeError('Duffing parameters must be finite');
  // Fixed envelope sampled from the nominal seeded trajectory, with margin.
  const bounds: Bounds = { minX: -0.55, maxX: 0.55, minY: -0.35, maxY: 0.35 };
  return createStatefulMotion({
    name: 'duffing',
    bounds,
    initialState: [initialX, initialY] as const,
    derivative: ([x, y], timeSeconds) => [y, x - x ** 3 - damping * y + forcing * Math.cos(angularFrequency * timeSeconds)] as const,
    snapshot: ([x, y], timeSeconds) => ({
      timeSeconds,
      forcingPhaseRadians: angularFrequency * timeSeconds,
      x,
      y,
    }),
    timeScale: options.timeScale ?? 2.4,
    runawayLimit: options.runawayLimit,
  });
};
