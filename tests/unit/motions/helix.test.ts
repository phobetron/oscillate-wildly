import { expect, test } from '@rstest/core';
import { createHelixMotion } from '../../../src/motions';
import { projectOrthographic, type OrthographicCamera } from '../../../src/core';
import { toPose } from '../../../src/runtime';

test('helix makes four revolutions about +Z over 12 seconds and exposes both endpoints', () => {
  const helix = createHelixMotion();
  const quarter = helix.sample(3);

  expect(helix.periodSeconds).toBe(12);
  expect(helix.bounds).toEqual({ minX: -1, maxX: 1, minY: 0, maxY: 2 });
  expect(helix.sample(0)).toEqual({ x: 1, y: 0, z: 0, phase: 0, angleRadians: 0, pathSegment: 0 });
  expect(quarter.x).toBeCloseTo(1);
  expect(quarter.y).toBeCloseTo(0);
  expect(quarter.z).toBe(0.5);
  expect(quarter.angleRadians).toBe(2 * Math.PI);
  expect(helix.at(1)).toMatchObject({ phase: 1, z: 2, angleRadians: 8 * Math.PI });
  expect(helix.at(1).pathSegment).toBeUndefined();
  expect(helix.sample(12)).toEqual({ ...helix.sample(0), pathSegment: 1 });
});

test('helix planar presentation uses axial travel and bounded size', () => {
  const helix = createHelixMotion();
  const poseAt = (seconds: number) => toPose(helix, helix.sample(seconds));
  expect(poseAt(0)).toEqual({ x: 1, y: 0, scale: 0.625 });
  expect(poseAt(3).y).toBeCloseTo(0.5);
  expect(poseAt(3).scale).toBeCloseTo(0.625);
  expect(poseAt(12)).toEqual(poseAt(0));

  const camera: OrthographicCamera = {
    target: { x: 0, y: 0, z: 1 },
    position: { x: 0, y: 7, z: 1 },
    up: { x: 0, y: 0, z: -1 },
    bounds: { minX: -2, maxX: 2, minY: -2, maxY: 2 },
  };
  const viewport = { width: 200, height: 200 };
  const framing = { fit: 'contain', padding: 0 } as const;
  const early = projectOrthographic(helix.sample(0.3), viewport, camera, framing);
  const later = projectOrthographic(helix.sample(3.3), viewport, camera, framing);
  expect(later.y - early.y).toBeCloseTo(25, 12);
  expect(poseAt(3.3).y - poseAt(0.3).y).toBeCloseTo((later.y - early.y) / 50, 12);
});

test.each([1, -1])('helix radius and length stay independent of %s turn', (turns) => {
  const radius = 3;
  const length = 7;
  const helix = createHelixMotion({ turns, radius, length });
  const quarter = helix.at(0.25);
  expect(quarter.x).toBeCloseTo(0, 12);
  expect(quarter.y).toBe(turns * radius);
  expect(quarter.z).toBe(1.75);
  expect(helix.at(1).z).toBe(length);
  expect(helix.bounds).toEqual({ minX: -radius, maxX: radius, minY: 0, maxY: length });
  expect(createHelixMotion({ turns }).at(1).z).toBe(2);
});

test('helix negative turns affect winding while reverse playback affects progress', () => {
  const reverse = createHelixMotion({ turns: -0.5, direction: 'reverse' });
  expect(reverse.at(1).x).toBeCloseTo(-1);
  expect(reverse.sample(0)).toEqual({ ...reverse.at(1), pathSegment: 0 });
  expect(reverse.sample(6)).toEqual({ ...reverse.at(0.5), pathSegment: 0 });
  expect(reverse.sample(12)).toEqual({ ...reverse.at(1), pathSegment: -1 });
  expect(reverse.sample(-0.25).pathSegment).toBe(1);
  expect(reverse.sample(11.999).z).toBeLessThan(0.001);
  expect(reverse.sample(12.001).z).toBeGreaterThan(1.999);
});

test('helix validates geometry options', () => {
  for (const value of [0, -1, NaN, Infinity]) {
    expect(() => createHelixMotion({ radius: value })).toThrow(/radius/);
    expect(() => createHelixMotion({ length: value })).toThrow(/length/);
  }
  for (const turns of [0, -0, NaN, -Infinity, Infinity, Number.MAX_VALUE]) {
    expect(() => createHelixMotion({ turns })).toThrow(/turns/);
  }
});

test('helix assigns loop identity at positive and negative boundaries', () => {
  const helix = createHelixMotion({ periodSeconds: 2 });
  expect(helix.sample(0).pathSegment).toBe(0);
  expect(helix.sample(1.999).pathSegment).toBe(0);
  expect(helix.sample(2).pathSegment).toBe(1);
  expect(helix.sample(2.001).pathSegment).toBe(1);
  expect(helix.sample(8.001).pathSegment).toBe(4);
  expect(helix.sample(-0.001).pathSegment).toBe(-1);
  expect(helix.sample(-2).pathSegment).toBe(-1);
  expect(helix.sample(2)).toEqual({ ...helix.sample(0), pathSegment: 1 });
});

test('helix path identity changes with phase-offset wraps', () => {
  const forward = createHelixMotion({ periodSeconds: 8, phase: 0.75 });
  expect(forward.sample(1.99).pathSegment).toBe(0);
  expect(forward.sample(2)).toEqual({ ...forward.at(0), pathSegment: 1 });
  expect(forward.sample(-6.01).pathSegment).toBe(-1);
  expect(forward.sample(-6)).toEqual({ ...forward.at(0), pathSegment: 0 });
  const reverse = createHelixMotion({ periodSeconds: 8, phase: 0.25, direction: 'reverse' });
  expect(reverse.sample(1.99).pathSegment).toBe(0);
  expect(reverse.sample(2)).toEqual({ ...reverse.at(1), pathSegment: -1 });
  expect(reverse.sample(-6.01).pathSegment).toBe(1);
  expect(reverse.sample(-6)).toEqual({ ...reverse.at(1), pathSegment: 0 });
});

test('helix breaks its path just after starting from the opposite endpoint', () => {
  const forward = createHelixMotion({ periodSeconds: 8, phase: 1 });
  expect(forward.sample(0)).toEqual({ ...forward.at(1), pathSegment: 0 });
  expect(forward.sample(1)).toEqual({ ...forward.at(0.125), pathSegment: 1 });

  const reverse = createHelixMotion({ periodSeconds: 8, phase: 0, direction: 'reverse' });
  expect(reverse.sample(0)).toEqual({ ...reverse.at(0), pathSegment: 0 });
  expect(reverse.sample(1)).toEqual({ ...reverse.at(0.875), pathSegment: -1 });
});

test('helix path identity changes with the actual wrap at repeated fractional periods', () => {
  const helix = createHelixMotion({ periodSeconds: 0.1, turns: 1 });
  expect(helix.sample(0.49).pathSegment).toBe(4);
  expect(helix.sample(0.5).pathSegment).toBe(4);
  expect(helix.sample(0.51).pathSegment).toBe(5);
  for (const periodSeconds of [0.1, 0.18, 1.2]) {
    for (const direction of ['forward', 'reverse'] as const) {
      const motion = createHelixMotion({ periodSeconds, phase: 0.3, direction });
      let previous = motion.sample(-10);
      for (let index = 1; index <= 1000; index += 1) {
        const current = motion.sample(-10 + index * periodSeconds / 10);
        const jumped = direction === 'forward' ? current.phase < previous.phase : current.phase > previous.phase;
        expect(current.pathSegment !== previous.pathSegment).toBe(jumped);
        previous = current;
      }
    }
  }
});
