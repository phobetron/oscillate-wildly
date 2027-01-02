import { expect, test } from '@rstest/core';
import { createDuffingMotion, createLorenzMotion, createVanderPolMotion } from '../../../src/motions';
import { toPose } from '../../../src/runtime';

test.each([
  { name: 'Duffing', create: () => createDuffingMotion(), modelSeconds: 0.02 },
  { name: 'Lorenz', create: () => createLorenzMotion(), modelSeconds: 0.402 },
])('$name advances model time at its default speed', ({ create, modelSeconds }) => {
  const motion = create();

  motion.step(1 / 120);

  expect(motion.snapshot().timeSeconds).toBeCloseTo(modelSeconds);
});

test.each([
  { name: 'Van der Pol', create: () => createVanderPolMotion(), bounds: { minX: -0.75, maxX: 0.75, minY: -1, maxY: 1 } },
  { name: 'Duffing', create: () => createDuffingMotion(), bounds: { minX: -0.55, maxX: 0.55, minY: -0.35, maxY: 0.35 } },
  { name: 'Lorenz', create: () => createLorenzMotion(), bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1.1 } },
])('$name exposes its nominal framing bounds', ({ create, bounds }) => {
  expect(create().bounds).toEqual(bounds);
});

test('Lorenz snapshots preserve raw coordinates and reset to the full seeded state', () => {
  const motion = createLorenzMotion({ initialX: 1, initialY: 2, initialZ: 3, timeScale: 1 });
  const initial = { timeSeconds: 0.4, x: 1, y: 2, z: 3 };
  expect(motion.snapshot()).toEqual(initial);

  motion.step(0.01);
  const advanced = motion.snapshot();
  expect(advanced.timeSeconds).toBeCloseTo(0.41, 12);
  expect(advanced.x).toBeCloseTo(1.1065, 12);
  expect(advanced.y).toBeCloseTo(2.241665, 12);
  expect(advanced.z).toBeCloseTo(2.9430075, 12);

  motion.reset();
  expect(motion.snapshot()).toEqual(initial);
});

test('Lorenz presentation keeps its marker size positive after advancing the trajectory', () => {
  const motion = createLorenzMotion();

  for (let index = 0; index < 100; index += 1) motion.step(1 / 120);

  const scale = toPose(motion, motion.snapshot()).scale;
  expect(scale).toBeGreaterThan(0);
  expect(scale).toBeLessThanOrEqual(1);
});
