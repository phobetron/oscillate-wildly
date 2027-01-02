import { expect, test } from '@rstest/core';
import type { MarkerScaleOptions, Pose } from '../../../src/core';
import { createMarkerScaleMapper } from '../../../src/runtime/markerScale';
const poses = [
  { name: 'planar pose without a size cue', pose: { x: 1, y: 2 } },
  { name: 'zero size cue', pose: { x: 1, y: 2, scale: 0 } },
  { name: 'size cue above one', pose: { x: 1, y: 2, scale: 1.5 } },
  { name: 'all visual channels', pose: { x: 1, y: 2, z: 3, scale: 0.5, opacity: 0.25 } },
] satisfies ReadonlyArray<{ name: string; pose: Pose }>;

test.each(poses)('default settings preserve $name by reference', ({ pose }) => {
  const defaults = createMarkerScaleMapper();
  const explicit = createMarkerScaleMapper({ strength: 1, min: 0 });

  expect(defaults(pose)).toBe(pose);
  expect(explicit(pose)).toBe(pose);
});

test('strength adjusts contrast about base size and leaves other pose channels intact', () => {
  const pose: Pose = { x: 2, y: 3, z: 4, opacity: 0.5, scale: 0.75 };
  expect(createMarkerScaleMapper({ strength: 2 })(pose)).toEqual({ ...pose, scale: 0.5 });
  expect(createMarkerScaleMapper({ strength: 2 })({ ...pose, scale: 1.5 }).scale).toBe(2);
  expect(createMarkerScaleMapper({ strength: 0 })(pose)).toEqual({ ...pose, scale: 1 });
  expect(createMarkerScaleMapper({ strength: 2 })({ ...pose, scale: 0.25 }).scale).toBe(0);
  expect(pose.scale).toBe(0.75);
});

test('limits clamp rather than remap cues and can size motions without a scale cue', () => {
  const clamp = createMarkerScaleMapper({ min: 0.5, max: 2 });
  expect(clamp({ x: 0, y: 0, scale: 0.25 }).scale).toBe(0.5);
  expect(clamp({ x: 0, y: 0, scale: 3 }).scale).toBe(2);
  expect(clamp({ x: 0, y: 0, scale: 0.75 }).scale).toBe(0.75);
  const planar: Pose = { x: 0, y: 0 };
  expect(createMarkerScaleMapper({ strength: 3 })(planar)).toBe(planar);
  expect(createMarkerScaleMapper({ min: 1.5, max: 1.5 })(planar).scale).toBe(1.5);
  expect(createMarkerScaleMapper({ min: 0, max: 0 })(planar).scale).toBe(0);
  expect(createMarkerScaleMapper({ strength: 0, max: 0.5 })(planar).scale).toBe(0.5);
  // An omitted maximum preserves the ellipse's native values above one.
  expect(createMarkerScaleMapper({ min: 0.25 })({ ...planar, scale: 1.5 }).scale).toBe(1.5);
});

test('marker settings are validated and snapshotted before rendering', () => {
  for (const key of ['strength', 'min', 'max'] as const) {
    for (const value of [NaN, Infinity, -Infinity, -0.1]) {
      expect(() => createMarkerScaleMapper({ [key]: value })).toThrow(/finite and nonnegative/);
    }
  }
  expect(() => createMarkerScaleMapper({ min: 2, max: 1 })).toThrow(/Minimum.*maximum/);
  const options: { strength: number } = { strength: 2 };
  const mapper = createMarkerScaleMapper(options);
  options.strength = 0;
  expect(mapper({ x: 0, y: 0, scale: 1.5 }).scale).toBe(2);
});

test('nonfinite effective scales fail unless a finite limit bounds the amplified value', () => {
  const options: MarkerScaleOptions = { strength: Number.MAX_VALUE };
  const pose = { x: 0, y: 0, scale: Number.MAX_VALUE };
  expect(() => createMarkerScaleMapper(options)(pose)).toThrow(/Resulting marker scale must be finite/);
  expect(createMarkerScaleMapper({ ...options, max: 2 })(pose).scale).toBe(2);
  expect(createMarkerScaleMapper({ min: Number.MAX_VALUE, max: Number.MAX_VALUE })({ x: 0, y: 0 }).scale).toBe(Number.MAX_VALUE);
});

test.each(poses)('false disables size variation and preserves position and opacity for $name', ({ pose }) => {
  const flat = createMarkerScaleMapper(false)(pose);
  expect(flat.scale ?? 1).toBe(1);
  expect({ ...flat, scale: 1 }).toEqual({ ...pose, scale: 1 });
});
