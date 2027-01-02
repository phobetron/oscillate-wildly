import { expect, test } from '@rstest/core';
import { createEllipseMotion, projectToCssPixels, type Point3D } from '../../../src';
import { toPose } from '../../../src/runtime';

test('a level ellipse has a geometric Z of zero and constant marker size', () => {
  const orbit = createEllipseMotion({ radiusX: 2, radiusY: 3 });
  expect(orbit.bounds).toEqual({ minX: -2, maxX: 2, minY: -3, maxY: 3 });
  for (const phase of [0, 0.125, 0.25, 0.5, 0.75, 1]) {
    const point: Point3D = orbit.at(phase);
    expect(point.z).toBe(0);
    expect(toPose(orbit, point)).toEqual({ x: point.x, y: point.y, scale: 1 });
  }
});

test('inclination rotates a noncircular ellipse around X independently of playback', () => {
  const orbit = createEllipseMotion({
    radiusX: 2, radiusY: 4, inclination: Math.PI / 3, phase: 0.25, direction: 'reverse', periodSeconds: 8,
  });
  const start = orbit.at(0);
  expect(start.y).toBeCloseTo(2, 12);
  expect(start.z).toBeCloseTo(2 * Math.sqrt(3), 12);
  expect(orbit.sample(0).x).toBe(-2);
  expect(orbit.sample(2)).toEqual(orbit.at(1)); // Reverse playback wraps to the far endpoint.
  expect(orbit.sample(6)).toEqual(orbit.at(0.5));
  expect(orbit.bounds.maxX).toBe(2);
  expect(orbit.bounds.minY).toBe(-4);
  expect(orbit.bounds.maxY).toBe(4);
  for (const phase of [0, 0.125, 0.25, 0.5, 0.75, 1]) {
    const point = orbit.at(phase);
    expect((point.x / 2) ** 2 + (point.y ** 2 + point.z ** 2) / 16).toBeCloseTo(1, 12);
    expect(point.z).toBeCloseTo(Math.sqrt(3) * point.y, 12);
    expect(toPose(orbit, point).scale).toBeCloseTo(1 + point.z / 8, 12);
    expect(point.pathSegment).toBeUndefined();
  }
});

test.each([Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 2, 5 * Math.PI / 2])('edge-on inclination %s stays centered for every fit', (inclination) => {
  const motion = createEllipseMotion({ radiusX: 3, radiusY: 5, inclination });
  const direction = Math.sign(Math.sin(inclination));
  expect(motion.at(0).z).toBe(direction * 5);
  expect(toPose(motion, motion.at(0)).scale).toBe(1 + 0.5 * direction);
  expect(toPose(motion, motion.at(0.5)).scale).toBe(1 - 0.5 * direction);
  for (const fit of ['cover', 'contain', 'stretch'] as const) {
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      const pose = toPose(motion, motion.at(phase));
      const projected = projectToCssPixels(pose, { width: 400, height: 200 }, { fit }, motion.bounds);
      expect(projected.y).toBe(100);
      expect(Number.isFinite(projected.scaleY)).toBe(true);
      expect(Math.abs(projected.x - 200)).toBeLessThanOrEqual(200);
    }
  }
});

test('inverting the plane reverses projected Y and retains ordered framing bounds', () => {
  const orbit = createEllipseMotion({ radiusY: 3, inclination: Math.PI });
  expect(orbit.at(0)).toMatchObject({ y: -3, z: 0 });
  expect(orbit.bounds).toMatchObject({ minY: -3, maxY: 3 });
});

test.each([NaN, Infinity, -Infinity])('rejects nonfinite inclination %s', (inclination) => {
  expect(() => createEllipseMotion({ inclination })).toThrow(/inclination/);
});

test('default framing stays fixed through the edge-on angle and keeps the full orbit visible', () => {
  const size = { width: 800, height: 600 };
  for (const degrees of [0, 60, 89.9, 90, 90.1, 120]) {
    const orbit = createEllipseMotion({ inclination: degrees * Math.PI / 180 });
    for (let i = 0; i < 36; i++) {
      const point = projectToCssPixels(orbit.at(i / 36), size, {}, orbit.bounds);
      expect(point.scaleX).toBe(284);
      expect(point.scaleY).toBe(284);
      expect(point.x).toBeGreaterThanOrEqual(16);
      expect(point.x).toBeLessThanOrEqual(784);
      expect(point.y).toBeGreaterThanOrEqual(16);
      expect(point.y).toBeLessThanOrEqual(584);
    }
  }
});
