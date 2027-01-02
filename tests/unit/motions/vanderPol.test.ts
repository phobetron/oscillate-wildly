import { expect, test } from '@rstest/core';
import { toPose } from '../../../src/runtime';
import { createVanderPolMotion } from '../../../src/motions';

test('Van der Pol advances its model in scaled seconds and restores the initial state on reset', () => {
  const vanderPol = createVanderPolMotion();
  const initial = vanderPol.snapshot();
  vanderPol.step(1 / 120);
  const stepped = vanderPol.snapshot();

  expect(vanderPol.kind).toBe('stateful');
  expect(initial).toEqual({ timeSeconds: 0, x: 1, y: 1, z: 0, velocity: 1 });
  expect(stepped.timeSeconds).toBeCloseTo(0.02);
  expect(stepped.x).toBeCloseTo(1.0198);
  expect(stepped.y).toBeCloseTo(0.979402);
  vanderPol.reset();
  expect(vanderPol.snapshot()).toEqual(initial);
});

test('tilting the phase portrait preserves the integrated displacement, velocity and clock', () => {
  const options = { mu: 1.3, timeScale: 1.8, initialY: -2 };
  const level = createVanderPolMotion(options);
  const tilted = createVanderPolMotion({ ...options, inclination: Math.PI / 3 });
  const seed = tilted.snapshot();
  expect(tilted.bounds).toEqual(level.bounds);
  for (const step of [0, 0.01, 0.125, 0.04]) {
    level.step(step);
    tilted.step(step);
    const original = level.snapshot();
    const sample = tilted.snapshot();
    expect(sample.timeSeconds).toBe(original.timeSeconds);
    expect(sample.x).toBe(original.x);
    expect(sample.velocity).toBe(original.y);
    expect(sample.y).toBeCloseTo(sample.velocity / 2, 12);
    expect(sample.z).toBeCloseTo(sample.velocity * Math.sqrt(3) / 2, 12);
    const pose = toPose(tilted, sample);
    expect(pose.y).toBeCloseTo(sample.y / 3);
    expect(pose.scale).toBeCloseTo(1 + sample.z / 6);
  }
  tilted.reset();
  expect(tilted.snapshot()).toEqual(seed);
});

test('the edge-on Van der Pol view preserves large velocities and bounds their size cue', () => {
  const motion = createVanderPolMotion({ initialY: 30, inclination: -Math.PI / 2 });
  expect(motion.snapshot()).toMatchObject({ velocity: 30, y: 0, z: -30 });
  expect(motion.bounds.maxY).toBe(1);
  expect(toPose(motion, motion.snapshot()).scale).toBe(0.5);
  expect(() => createVanderPolMotion({ inclination: Infinity })).toThrow(/inclination/);
});
