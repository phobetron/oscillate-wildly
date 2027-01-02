import { describe, expect, it } from '@rstest/core';
import { createRibbonBrush } from '../../../src/webgl/ribbon';
import { PAINT_CAP_OFFSET, PAINT_SLOT_FLOATS, paintVertex } from './geometry';

const up = { x: 0, y: 1, z: 0 };
const right = { x: 1, y: 0, z: 0 };
const flat = { shape: 'circle' as const, axisX: right, axisY: up };
const red = [1, 0, 0] as const;
const blue = [0, 0, 1] as const;
const green = [0, 1, 0] as const;

describe('world-space ribbon archive', () => {
  it('joins changing widths and sides without moving or recoloring frozen connectors', () => {
    const brush = createRibbonBrush(8);
    const color: [number, number, number] = [1, 0, 0];
    brush.add({ x: 0, y: 0 }, 0, 2, up, color, flat);
    color[0] = 0;
    brush.add({ x: 1, y: 0 }, 1, 4, up, blue, flat);
    const first = brush.footprints.vertices.slice(PAINT_SLOT_FLOATS, PAINT_SLOT_FLOATS + PAINT_CAP_OFFSET);
    expect([0, 1, 2, 3, 4, 5].map((index) => paintVertex(brush.footprints.vertices, 1, index))).toEqual([
      [0, -1, 0, ...red, 0, 0, 0],
      [0, 1, 0, ...red, 0, 0, 0],
      [1, -2, 0, ...blue, 0, 0, 0],
      [0, 1, 0, ...red, 0, 0, 0],
      [1, 2, 0, ...blue, 0, 0, 0],
      [1, -2, 0, ...blue, 0, 0, 0],
    ]);

    brush.add({ x: 1, y: 1, z: 1 }, 2, 6, right, green, flat);
    const { count, vertices } = brush.footprints;
    expect(count).toBe(3);
    expect(vertices.slice(PAINT_SLOT_FLOATS, PAINT_SLOT_FLOATS + PAINT_CAP_OFFSET)).toEqual(first);
    expect(paintVertex(vertices, 2, 0)).toEqual(paintVertex(vertices, 1, 2));
    expect(paintVertex(vertices, 2, 1)).toEqual(paintVertex(vertices, 1, 4));
    expect(paintVertex(vertices, 2, 2)).toEqual([-2, 1, 1, ...green, 0, 0, 0]);
    expect(paintVertex(vertices, 2, 4)).toEqual([4, 1, 1, ...green, 0, 0, 0]);
  });

  it('normalizes supplied 3D sides, including very large and subnormal directions', () => {
    for (const magnitude of [3, Number.MAX_VALUE, Number.MIN_VALUE]) {
      const brush = createRibbonBrush();
      const side = { x: magnitude, y: magnitude, z: magnitude };
      brush.add({ x: 0, y: 0, z: 0 }, 0, 0.6, side, red, flat);
      brush.add({ x: 1, y: 2, z: 3 }, 1, 0.6, side, red, flat);
      const left = paintVertex(brush.footprints.vertices, 1, 2).slice(0, 3);
      const right = paintVertex(brush.footprints.vertices, 1, 4).slice(0, 3);
      expect(Math.hypot(...right.map((value, index) => value - left[index]))).toBeCloseTo(0.6, 6);
      left.forEach((value, index) => expect((value + right[index]) / 2).toBeCloseTo(index + 1, 6));
    }
  });

  it('orients each stroke’s starting edges with the first moving sample at the original width', () => {
    const brush = createRibbonBrush();
    brush.add({ x: 0, y: 0 }, 0, 2, up, red, flat);
    brush.add({ x: 0, y: 1 }, 1, 4, right, blue, flat);
    expect(paintVertex(brush.footprints.vertices, 1, 0)).toEqual([-1, 0, 0, ...red, 0, 0, 0]);
    expect(paintVertex(brush.footprints.vertices, 1, 2)).toEqual([-2, 1, 0, ...blue, 0, 0, 0]);
    brush.breakStroke();
    brush.add({ x: 10, y: 0 }, 2, 6, up, red, flat);
    brush.add({ x: 10, y: 1 }, 3, 2, right, red, flat);
    expect(paintVertex(brush.footprints.vertices, 3, 0).slice(0, 3)).toEqual([7, 0, 0]);
    expect(paintVertex(brush.footprints.vertices, 3, 1).slice(0, 3)).toEqual([13, 0, 0]);
  });

  it('skips duplicate centers without aging paint or repainting the previous footprint', () => {
    const brush = createRibbonBrush(3);
    brush.add({ x: 0, y: 0 }, 0, 2, up, red, flat);
    brush.add({ x: 1, y: 0 }, 1, 2, up, red, flat);
    const { revision, vertices } = brush.footprints;
    const before = vertices.slice();
    for (const time of [1, 2, 3, 4]) brush.add({ x: 1, y: 0 }, time, 20, up, red, flat);
    expect(brush.footprints.revision).toBe(revision);
    expect(brush.footprints.vertices).toEqual(before);
    expect(brush.full).toBe(false);
    brush.add({ x: 2, y: 0 }, 4, 4, up, red, flat);
    expect(brush.footprints.count).toBe(2);
    brush.add({ x: 2, y: 0 }, 5, 4, up, red, flat);
    expect(brush.footprints.count).toBe(3);
    expect(paintVertex(brush.footprints.vertices, 2, 0).slice(0, 3)).toEqual([1, -1, 0]);
    expect(brush.full).toBe(true);
  });

  it('uses width zero to lift the brush without consuming its sample budget', () => {
    const brush = createRibbonBrush(4);
    brush.add({ x: 0, y: 0 }, 0, 2, up, red, flat);
    brush.add({ x: 1, y: 0 }, 1, 2, up, red, flat);
    brush.add({ x: 2, y: 0 }, 2, 0, up, red, flat);
    brush.add({ x: 3, y: 0 }, 3, 2, up, red, flat);
    expect(brush.footprints.count).toBe(3);
    expect(paintVertex(brush.footprints.vertices, 2, 0).slice(0, 3)).toEqual([3, 0, 0]);
    expect(brush.full).toBe(false);
    brush.add({ x: 4, y: 0 }, 4, 2, up, red, flat);
    expect(paintVertex(brush.footprints.vertices, 3, 0).slice(0, 3)).toEqual([3, -1, 0]);
    expect(brush.full).toBe(true);
  });

  it('retains paint when time rewinds', () => {
    const brush = createRibbonBrush(3);
    brush.add({ x: 0, y: 0 }, 0, 2, up, red, flat);
    brush.add({ x: 1, y: 0 }, 1, 2, up, red, flat);
    brush.add({ x: 2, y: 0 }, 0, 2, up, red, flat);
    expect(brush.footprints.count).toBe(3);
    expect(paintVertex(brush.footprints.vertices, 2, 0).slice(0, 3)).toEqual([1, -1, 0]);
  });

  it('allocates only for deposited samples even with a huge budget', () => {
    const brush = createRibbonBrush(Number.MAX_SAFE_INTEGER);
    expect(brush.footprints.vertices.length).toBe(0);
    brush.add({ x: 0, y: 0 }, 0, 2, up, red, flat);
    expect(brush.footprints.vertices.length).toBe(PAINT_SLOT_FLOATS);
  });

  it('rejects invalid inputs before any mutation, including redraws and full brushes', () => {
    for (const limit of [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => createRibbonBrush(limit)).toThrow(RangeError);
    }
    const brush = createRibbonBrush(3);
    brush.add({ x: 0, y: 0 }, 0, 2, up, red, flat);
    brush.add({ x: 1, y: 0 }, 1, 2, up, red, flat);
    const invalidCalls = [
      () => brush.add({ x: NaN, y: 0 }, 0, 2, up, red, flat),
      () => brush.add({ x: 0, y: Infinity }, 0, 2, up, red, flat),
      () => brush.add({ x: 0, y: 0, z: NaN }, 0, 2, up, red, flat),
      () => brush.add({ x: 0, y: 0 }, NaN, 2, up, red, flat),
      ...[-1, Infinity, NaN].map((width) => () => brush.add({ x: 0, y: 0 }, 1, width, up, red, flat)),
      ...[-1, 2, Infinity, NaN].map((value) => () => brush.add({ x: 0, y: 0 }, 1, 2, up, [value, 0, 0], flat)),
      ...[{ x: 0, y: 0, z: 0 }, { x: Infinity, y: 1, z: 0 }, { x: 0, y: 0, z: NaN }]
        .map((side) => () => brush.add({ x: 0, y: 0 }, 1, 2, side, red, flat)),
    ];
    for (const full of [false, true]) {
      if (full) brush.add({ x: 2, y: 0 }, 2, 2, up, red, flat);
      const { revision, vertices } = brush.footprints;
      const before = vertices.slice();
      for (const call of invalidCalls) expect(call).toThrow(RangeError);
      expect(brush.footprints.revision).toBe(revision);
      expect(brush.footprints.vertices).toEqual(before);
      expect(brush.full).toBe(full);
    }
  });
});
