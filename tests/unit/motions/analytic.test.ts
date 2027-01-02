import { expect, test } from '@rstest/core';
import type { AnalyticMotionOptions } from '../../../src/core';
import { toPose } from '../../../src/runtime';
import { createEllipseMotion, createRoseMotion, createLissajousMotion } from '../../../src/motions';

test('analytic factories expose raw coordinates and their default periods', () => {
  const ellipse = createEllipseMotion();
  const rose = createRoseMotion();
  const lissajous = createLissajousMotion();

  expect(ellipse.kind).toBe('analytic');
  expect(ellipse.periodSeconds).toBe(15);
  expect(ellipse.sample(0)).toEqual({ x: -0, y: 1, z: 0, phase: 0, angleRadians: 0 });
  expect(toPose(ellipse, ellipse.sample(0)).scale).toBe(1);
  expect(rose.periodSeconds).toBe(15 * Math.PI);
  expect(rose.sample(0)).toEqual({ x: 0, y: 0, z: 0, phase: 0, radialAngleRadians: 0, petalAngleRadians: 0 });
  expect(lissajous.periodSeconds).toBe(60);
  expect('reset' in ellipse).toBe(false);
});

test('analytic parameters reject invalid radii and fractional cycles', () => {
  expect(() => createLissajousMotion({ cyclesX: 1.5 })).toThrow(RangeError);
  expect(() => createEllipseMotion({ radiusX: 0 })).toThrow(RangeError);
  expect(() => createEllipseMotion({ radiusY: Number.POSITIVE_INFINITY })).toThrow(RangeError);
});

test.each([
  { name: 'ellipse', create: createEllipseMotion },
  { name: 'rose', create: createRoseMotion },
  { name: 'Lissajous', create: createLissajousMotion },
])('$name separates direct phase from signed playback over a closed path', ({ create }) => {
  const forward = create({ periodSeconds: 8 });
  expect(forward.sample(0)).toEqual(forward.at(0));
  expect(forward.sample(8)).toEqual(forward.sample(0));
  expect(forward.sample(2)).toEqual(forward.at(0.25));
  expect(forward.sample(-2)).toEqual(forward.at(0.75));
  expect(forward.sample(8).pathSegment).toBeUndefined();

  const reverse = create({ periodSeconds: 8, direction: 'reverse' });
  expect(reverse.sample(0)).toEqual(forward.at(1));
  expect(reverse.sample(8)).toEqual(reverse.sample(0));
  expect(reverse.sample(2)).toEqual(forward.at(0.75));
  expect(reverse.sample(-2)).toEqual(forward.at(0.25));
  expect(reverse.at(1).x).toBeCloseTo(forward.at(0).x, 12);
  expect(reverse.at(1).y).toBeCloseTo(forward.at(0).y, 12);

  const shifted = create({ periodSeconds: 8, phase: 0.125, direction: 'reverse' });
  expect(shifted.at(0.25)).toEqual(forward.at(0.25));
  expect(shifted.sample(0)).toEqual(forward.at(0.125));
  expect(shifted.sample(2)).toEqual(forward.at(0.875));
  expect(shifted.sample(-2)).toEqual(forward.at(0.375));
  expect(shifted.sample(8).pathSegment).toBeUndefined();
});

test('analytic playback keeps explicit starting endpoints', () => {
  const forward = createEllipseMotion({ phase: 1 });
  const reverse = createEllipseMotion({ phase: 0, direction: 'reverse' });
  expect(forward.sample(0)).toEqual(forward.at(1));
  expect(reverse.sample(0)).toEqual(reverse.at(0));
  expect(forward.sample(1)).toEqual(forward.at(1 / 15));
  expect(reverse.sample(1)).toEqual(reverse.at(1 - 1 / 15));
});

test('analytic evaluation rejects invalid phase, period, direction and time', () => {
  const motion = createEllipseMotion();
  for (const phase of [-0.01, 1.01, NaN, -Infinity, Infinity]) {
    expect(() => createEllipseMotion({ phase })).toThrow(/phase/);
    expect(() => motion.at(phase)).toThrow(/phase/);
  }
  for (const periodSeconds of [0, -1, NaN, Infinity]) {
    expect(() => createEllipseMotion({ periodSeconds })).toThrow(/periodSeconds/);
  }
  for (const seconds of [NaN, -Infinity, Infinity]) {
    expect(() => motion.sample(seconds)).toThrow(/seconds/);
  }
  for (const invalid of ['', 'backwards', 'FORWARD', false, 1]) {
    expect(() => createEllipseMotion({ direction: invalid as AnalyticMotionOptions['direction'] })).toThrow(/direction/);
  }
});

test('Rose rotates the petal plane around X without changing the underlying curve or playback', () => {
  const base = createRoseMotion();
  const tilted = createRoseMotion({ inclination: -Math.PI / 3, phase: 0.125, direction: 'reverse' });
  expect(tilted.sample(0)).toEqual(tilted.at(0.125));
  expect(tilted.bounds).toEqual(base.bounds);
  for (const phase of [0.05, 0.125, 0.4, 0.8, 1]) {
    const point = base.at(phase);
    const sample = tilted.at(phase);
    expect(sample.x).toBe(point.x);
    expect(sample.y).toBeCloseTo(point.y / 2, 12);
    expect(sample.z).toBeCloseTo(-point.y * Math.sqrt(3) / 2, 12);
    expect(toPose(tilted, sample).scale).toBeCloseTo(1 + sample.z / 2);
    expect(sample.pathSegment).toBeUndefined();
  }
  const edge = createRoseMotion({ inclination: Math.PI / 2 });
  expect(edge.bounds).toEqual(base.bounds);
  expect(edge.at(0.05).y).toBe(0);
  expect(edge.at(0.05).z).toBeCloseTo(base.at(0.05).y);
  expect(() => createRoseMotion({ inclination: NaN })).toThrow(/inclination/);
});
