import type { InclinationOptions, MotionSample, Point3D, StatefulMotion } from '../core';
import { inclinedPlane } from './inclination';
import { createStatefulMotion, type NumericalOptions } from './numerical';

export interface VanderPolOptions extends NumericalOptions, InclinationOptions {
  readonly mu?: number;
  readonly initialX?: number;
  /** Initial velocity before the phase portrait is tilted. */
  readonly initialY?: number;
}

export interface VanderPolSample extends MotionSample, Point3D {
  /** Unrotated oscillator velocity, including when the phase portrait is edge-on. */
  readonly velocity: number;
  readonly timeSeconds: number;
}

export const createVanderPolMotion = (options: VanderPolOptions = {}): StatefulMotion<VanderPolSample> => {
  const mu = options.mu ?? 1;
  const initialX = options.initialX ?? 1;
  const initialY = options.initialY ?? 1;
  if (!Number.isFinite(mu) || !Number.isFinite(initialX) || !Number.isFinite(initialY)) throw new RangeError('Van der Pol parameters must be finite');
  // Fixed envelope sampled from the nominal seeded trajectory, with margin.
  const plane = inclinedPlane(options, 0.75, 1);
  return createStatefulMotion({
    name: 'vander-pol',
    bounds: plane.bounds,
    initialState: [initialX, initialY] as const,
    derivative: (state) => {
      const x = state[0], velocity = state[1];
      return [velocity, -x - mu * (x * x - 1) * velocity] as const;
    },
    snapshot: (state, timeSeconds) => {
      const velocity = state[1];
      return { timeSeconds, x: state[0], velocity, y: plane.y(velocity), z: plane.z(velocity) };
    },
    timeScale: options.timeScale ?? 2.4,
    runawayLimit: options.runawayLimit,
  });
};
