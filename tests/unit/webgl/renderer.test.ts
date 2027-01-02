import { PAINT_SLOT_FLOATS, NORMAL_SLOT_FLOATS, FLOAT_BYTES } from './geometry';
import { fakeGL } from './fixtures';
import { describe, expect, it } from '@rstest/core';
import { createRenderer } from '../../../src/webgl/renderer';
import { createPaintRenderer } from '../../../src/webgl/paint-renderer';
import type { PaintFootprints } from '../../../src/webgl/ribbon';
import { createRibbonBrush } from '../../../src/webgl/ribbon';
import { resolveWebGLLighting } from '../../../src/webgl/lighting';

const recordingRendererGL = () => {
  const uploads: [offset: number, length: number][] = [];
  const draws: { first: number; count: number }[] = [];
  const allocations: number[] = [];
  const normalProjections: Float32Array[] = [];
  const gl = fakeGL(false).value;
  gl.bufferData = (_target: number, data: number | AllowSharedBufferSource | null) => {
    allocations.push(typeof data === 'number' ? data : data?.byteLength ?? 0);
  };
  gl.bufferSubData = (_target: number, offset: number, data: AllowSharedBufferSource) => {
    uploads.push([offset, (data as Float32Array).length]);
  };
  gl.drawArrays = (_mode: number, first: number, count: number) => { draws.push({ first, count }); };
  gl.uniformMatrix3fv = (_location: WebGLUniformLocation | null, _transpose: boolean, matrix: Float32List) => {
    normalProjections.push(new Float32Array(matrix));
  };
  return { gl, uploads, draws, allocations, normalProjections };
};

const geometry = (capacity = 8): PaintFootprints => ({
  vertices: new Float32Array(capacity * PAINT_SLOT_FLOATS),
  normals: new Float32Array(capacity * NORMAL_SLOT_FLOATS),
  count: capacity,
  start: 0,
  revision: 1,
  dirtySlots: [],
});
const createFootprintRenderer = (gl: WebGLRenderingContext) => {
  const renderer = createRenderer(gl);
  const paint = createPaintRenderer(renderer.geometry);
  return {
    drawPaintFootprints: paint.drawPaintFootprints,
    setLighting: renderer.setLighting,
    dispose() { renderer.dispose(); paint.dispose(); },
  };
};
const projection = new Float32Array(16);

const setup = () => {
  const fake = recordingRendererGL();
  const renderer = createFootprintRenderer(fake.gl);
  const initial = geometry();
  renderer.drawPaintFootprints(initial, projection);
  fake.uploads.length = 0;
  fake.draws.length = 0;
  return { ...fake, renderer, initial };
};

describe('paint footprint renderer', () => {
  it('rotates normals without introducing orthographic zoom, aspect or clipping-depth scale', () => {
    const { gl, uploads, normalProjections } = recordingRendererGL();
    const renderer = createFootprintRenderer(gl);
    const initial = geometry();
    const matrix = new Float32Array([2, 0, 0, 0, 0, 3, 0, 0, 0, 0, -0.1, 0, 0, 0, 0, 1]);
    renderer.drawPaintFootprints(initial, matrix);
    expect(Array.from(normalProjections.at(-1)!, (value) => value + 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    uploads.length = 0;
    matrix[0] = 10; matrix[5] = 20; matrix[10] = -0.05;
    renderer.drawPaintFootprints(initial, matrix);
    expect(Array.from(normalProjections.at(-1)!, (value) => value + 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(uploads).toEqual([]);
  });

  it('uploads production normals in the same dirty ranges and reuses them on camera/lighting redraws', () => {
    const { gl, uploads, draws, allocations } = recordingRendererGL();
    const renderer = createFootprintRenderer(gl);
    const brush = createRibbonBrush(8);
    const footprint = { shape: 'circle' as const, axisX: { x: 0.2, y: 0, z: 0 }, axisY: { x: 0, y: 0.2, z: 0 } };
    for (let index = 0; index < 4; index++) {
      brush.add({ x: index, y: 0, z: index % 2 }, index, 0.4, { x: 0, y: 1, z: 0 }, [0.2, 0.6, 1], footprint);
    }
    renderer.drawPaintFootprints(brush.footprints, projection);
    const allocated = allocations.length;
    uploads.length = 0;
    const lighting = resolveWebGLLighting(true);
    renderer.setLighting(lighting, [1, 1, 2], lighting.direction);
    renderer.drawPaintFootprints(brush.footprints, new Float32Array(16).fill(1));
    expect(uploads).toEqual([]);
    brush.add({ x: 4, y: 0, z: 0 }, 4, 0.4, { x: 0, y: 1, z: 0 }, [0.2, 0.6, 1], footprint);
    renderer.drawPaintFootprints(brush.footprints, projection);
    // Capacity growth reallocates both storage buffers together.
    expect(uploads).toEqual([[0, 8 * PAINT_SLOT_FLOATS], [0, 8 * NORMAL_SLOT_FLOATS]]);
    expect(allocations.length).toBe(allocated + 2);
    uploads.length = 0;
    brush.add({ x: 5, y: 0, z: 1 }, 5, 0.4, { x: 0, y: 1, z: 0 }, [0.2, 0.6, 1], footprint);
    renderer.drawPaintFootprints(brush.footprints, projection);
    expect(uploads).toEqual([
      [4 * PAINT_SLOT_FLOATS * FLOAT_BYTES, 2 * PAINT_SLOT_FLOATS],
      [4 * NORMAL_SLOT_FLOATS * FLOAT_BYTES, 2 * NORMAL_SLOT_FLOATS],
    ]);
    expect(draws.at(-1)).toEqual({ first: 0, count: 72 });
    expect(allocations.length).toBe(allocated + 2);
  });

  it('rejects mismatched and nonfinite normals before submitting geometry', () => {
    const { renderer, uploads, initial } = setup();
    expect(() => renderer.drawPaintFootprints({ ...initial, normals: new Float32Array(3) }, projection)).toThrow(RangeError);
    initial.normals[7 * NORMAL_SLOT_FLOATS] = NaN;
    expect(() => renderer.drawPaintFootprints({ ...initial, revision: 2, dirtySlots: [7] }, projection)).toThrow(RangeError);
    expect(uploads).toEqual([]);
  });
  it('draws wrapped samples oldest first in two physical ranges', () => {
    const { renderer, draws, initial } = setup();
    renderer.drawPaintFootprints({ ...initial, start: 6 }, projection);
    expect(draws).toEqual([{ first: 72, count: 24 }, { first: 0, count: 72 }]);
  });

  it('merges unsorted adjacent dirty slots without uploading intervening ring history', () => {
    const { renderer, uploads, allocations, initial } = setup();
    const allocated = allocations.length;
    renderer.drawPaintFootprints({ ...initial, revision: 2, dirtySlots: [7, 1, 0] }, projection);
    expect(uploads).toEqual([
      [0, 2 * PAINT_SLOT_FLOATS], [7 * PAINT_SLOT_FLOATS * FLOAT_BYTES, PAINT_SLOT_FLOATS],
      [0, 2 * NORMAL_SLOT_FLOATS], [7 * NORMAL_SLOT_FLOATS * FLOAT_BYTES, NORMAL_SLOT_FLOATS],
    ]);
    expect(allocations.length).toBe(allocated);
  });

  it('uploads all storage after skipped revisions', () => {
    const { renderer, uploads, initial } = setup();
    renderer.drawPaintFootprints({ ...initial, revision: 3, dirtySlots: [0] }, projection);
    expect(uploads).toEqual([[0, 8 * PAINT_SLOT_FLOATS], [0, 8 * NORMAL_SLOT_FLOATS]]);
  });

  it('uploads replacement backing storage and a recreated renderer in full', () => {
    const { renderer, gl, uploads, initial } = setup();
    renderer.drawPaintFootprints({ ...initial, vertices: new Float32Array(initial.vertices), dirtySlots: [0] }, projection);
    expect(uploads).toEqual([[0, 8 * PAINT_SLOT_FLOATS], [0, 8 * NORMAL_SLOT_FLOATS]]);
    uploads.length = 0;
    renderer.dispose();
    createFootprintRenderer(gl).drawPaintFootprints({ ...initial, start: 6, dirtySlots: [0] }, projection);
    expect(uploads).toEqual([[0, 8 * PAINT_SLOT_FLOATS], [0, 8 * NORMAL_SLOT_FLOATS]]);
  });

  it('rejects invalid start and dirty slots before uploading', () => {
    const { renderer, uploads, initial } = setup();
    for (const start of [-1, 8, 0.5, NaN]) {
      expect(() => renderer.drawPaintFootprints({ ...initial, start }, projection)).toThrow(RangeError);
    }
    for (const slot of [-1, 8, 0.5, NaN]) {
      expect(() => renderer.drawPaintFootprints({ ...initial, dirtySlots: [slot] }, projection)).toThrow(RangeError);
    }
    expect(uploads).toEqual([]);
  });

  it('validates disjoint uploaded slots before submitting any of them', () => {
    const { renderer, uploads, initial } = setup();
    initial.vertices[7 * PAINT_SLOT_FLOATS + 3] = 2;
    expect(() => renderer.drawPaintFootprints({ ...initial, revision: 2, dirtySlots: [0, 7] }, projection)).toThrow(RangeError);
    expect(uploads).toEqual([]);
  });
});
