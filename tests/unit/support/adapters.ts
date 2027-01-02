import type { AnalyticMotion, AnalyticSample, Pose } from '../../../src/core';

/** A fixed pose isolates adapter projection and rendering from motion formulas. */
export const fixedMotion = (pose: Pose = { x: 0, y: 0 }): AnalyticMotion<AnalyticSample & Pose> => ({
  kind: 'analytic',
  periodSeconds: 1,
  bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
  sample: () => ({ ...pose, phase: 0 }),
  at: (phase) => ({ ...pose, phase }),
});

export const invalidCapacities = [
  ['positive infinity', Infinity],
  ['negative infinity', -Infinity],
  ['NaN', NaN],
  ['zero', 0],
  ['negative integer', -1],
  ['fraction', 1.5],
  ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
] as const;
