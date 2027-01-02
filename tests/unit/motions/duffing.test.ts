import { mockClock } from '../support/browser';
import { expect, test } from '@rstest/core';
import { createDuffingMotion } from '../../../src/motions';
import { createController, toPose } from '../../../src/runtime';

test('Duffing forcing phase follows scaled model time and resets with the model', () => {
  const motion = createDuffingMotion({ timeScale: 3, angularFrequency: 2 });
  const initial = motion.snapshot();
  expect(initial).toEqual({ timeSeconds: 0, forcingPhaseRadians: 0, x: 0.2, y: -0.3 });
  for (let index = 0; index < 120; index += 1) motion.step(1 / 120);
  expect(motion.snapshot().timeSeconds).toBeCloseTo(3);
  expect(motion.snapshot().forcingPhaseRadians).toBeCloseTo(6);
  motion.step(0.1);
  const crossed = motion.snapshot();
  expect(crossed.forcingPhaseRadians).toBeCloseTo(6.6);
  expect(crossed.forcingPhaseRadians).toBeGreaterThan(2 * Math.PI);
  expect('z' in crossed).toBe(false);
  motion.reset();
  expect(motion.snapshot()).toEqual(initial);
});

test('Duffing retains zero and negative forcing frequencies and runaway reset behavior', () => {
  for (const angularFrequency of [0, -2]) {
    const motion = createDuffingMotion({ angularFrequency });
    motion.step(0.1);
    const sample = motion.snapshot();
    expect(sample.forcingPhaseRadians).toBe(angularFrequency * sample.timeSeconds);
    if (angularFrequency === 0) expect(toPose(motion, sample).scale).toBe(0.625);
    else expect(toPose(motion, sample).scale).toBeLessThan(0.625);
  }
  const runaway = createDuffingMotion({ angularFrequency: 2 });
  const initial = runaway.snapshot();
  runaway.step(0.1);
  expect(runaway.snapshot().forcingPhaseRadians).toBeGreaterThan(0);
  runaway.step(1_000_000);
  expect(runaway.snapshot()).toEqual(initial);
});

test('Duffing follows its reference trajectory through fixed and variable steps', () => {
  // Reference trajectory protects integration accuracy independently of the solver formula.
  const motion = createDuffingMotion();
  for (let index = 0; index < 120; index += 1) motion.step(1 / 120);
  const fixedStep = motion.snapshot();
  expect(fixedStep.timeSeconds).toBeCloseTo(2.4, 12);
  expect(fixedStep.x).toBeCloseTo(0.43411399643227366, 12);
  expect(fixedStep.y).toBeCloseTo(0.2972396348950929, 12);
  const fixedPose = toPose(motion, fixedStep);
  expect(fixedPose.x).toBeCloseTo(0.14470466547742455, 12);
  expect(fixedPose.y).toBeCloseTo(0.0990798782983643, 12);

  motion.step(0.125);
  const variableStep = motion.snapshot();
  expect(variableStep.timeSeconds).toBeCloseTo(2.7, 12);
  expect(variableStep.x).toBeCloseTo(0.5258407635383029, 12);
  expect(variableStep.y).toBeCloseTo(0.3103043580570707, 12);
  const variablePose = toPose(motion, variableStep);
  expect(variablePose.x).toBeCloseTo(0.17528025451276763, 12);
  expect(variablePose.y).toBeCloseTo(0.10343478601902356, 12);
});

test('Duffing presentation uses a bounded size cue and resets to its midpoint', () => {
  const motion = createDuffingMotion({ angularFrequency: Math.PI / 2, timeScale: 1 });
  expect(toPose(motion, motion.snapshot()).scale).toBe(0.625);
  for (let index = 0; index < 360; index += 1) {
    motion.step(1 / 120);
    const scale = toPose(motion, motion.snapshot()).scale;
    expect(scale).toBeGreaterThanOrEqual(0.25);
    expect(scale).toBeLessThanOrEqual(1);
    if (index === 119) expect(scale).toBeCloseTo(1, 12);
  }
  expect(toPose(motion, motion.snapshot()).scale).toBeCloseTo(0.25, 12);
  motion.reset();
  expect(toPose(motion, motion.snapshot()).scale).toBe(0.625);
});

test('Duffing size cues are interpolated by the shared controller with the pose', () => {
  const source = createDuffingMotion({ angularFrequency: 120, timeScale: 1 });
  const { fire } = mockClock();
  let renderedScale = 0;
  let renderedPhase = 0;
  const controller = createController({
    target: {}, source, measureViewport: () => ({ width: 100, height: 100 }),
    render: ({ pose, sample }) => {
      renderedScale = pose.scale!;
      renderedPhase = sample.forcingPhaseRadians;
    },
  });
  fire(0);
  fire(10);
  expect(renderedPhase).toBe(1);
  expect(source.snapshot().forcingPhaseRadians).toBe(1);
  expect(renderedScale).toBeCloseTo(0.6881103238605922, 12);
  controller.dispose();
});
