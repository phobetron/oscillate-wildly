import { mockBrowser, mockClock } from '../support/browser';
import { PAINT_CAP_OFFSET, PAINT_SLOT_FLOATS, PAINT_VERTEX_COMPONENTS, NORMAL_SLOT_FLOATS, capVertex, paintStrip } from './geometry';
import { describe, expect, it } from '@rstest/core';
import { animateWebGL } from '../../../src/webgl';
import { animateWebGLPaint } from '../../../src/webgl/paint';
import { createLorenzMotion } from '../../../src/motions/lorenz';
import { createHelixMotion } from '../../../src/motions/helix';

import { fakeGL, Canvas, source, camera, loss, restore, uploadedTrail, lastUniform } from './fixtures';

describe('WebGL paint', () => {
  it('paints from an advanced Lorenz seed with one upload and continues from its exact endpoint', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const motion = createLorenzMotion();
    const reference = createLorenzMotion();
    for (let i = 0; i < 200; i++) motion.step(1 / 120);
    const start = motion.snapshot();
    for (let i = 0; i < 1400; i++) reference.step(1 / 120);
    const samples: { time: number; x: number }[] = [];
    const controller = animateWebGLPaint(new Canvas(gl.value).asElement(), motion, {
      autoplay: false, paint: { initialSteps: 1200, limitBehavior: 'trim-oldest' },
      marker({ elapsedSeconds, pose }) {
        samples.push({ time: elapsedSeconds, x: pose.x });
        return { radius: 3 };
      },
    });
    expect(samples).toHaveLength(1201);
    expect(samples[0]).toEqual({ time: 0, x: 2 * start.y / 55 });
    expect(samples.at(-1)).toEqual({ time: 10, x: 2 * reference.snapshot().y / 55 });
    expect(motion.snapshot()).toEqual(reference.snapshot());
    expect(gl.count('bufferSubData')).toBe(2); // One upload each for positions and normals.
    expect(gl.count('drawArrays')).toBe(2); // Ribbon and presentation.
    expect(platform.callbacks.size).toBe(0);
    controller.resume();
    platform.fire(0);
    platform.fire(4);
    expect(samples.at(-1)?.x).toBe(2 * reference.snapshot().y / 55);
    platform.fire(12);
    reference.step(1 / 120);
    expect(motion.snapshot()).toEqual(reference.snapshot());
    expect(samples.at(-1)?.time).toBeCloseTo(10.012);
    controller.dispose();
  });

  it('waits for the first drawable view, repeats initial steps only on reset and honors brush lifts at the limit', () => {
    const gl = fakeGL();
    const platform = mockBrowser();
    const canvas = new Canvas(gl.value);
    canvas.cssWidth = 0;
    const times: number[] = [];
    let limits = 0;
    const controller = animateWebGL(canvas.asElement(), source(), {
      paint: { initialSteps: 10, maxSamples: 3 },
      marker({ elapsedSeconds }) {
        times.push(elapsedSeconds);
        return elapsedSeconds === 1 / 120 ? null : {};
      },
      onPaintLimit() { limits++; },
    });
    expect(times).toEqual([]);
    canvas.cssWidth = 200;
    platform.resizeCallbacks.get(canvas)?.();
    expect(times).toEqual([0, 1 / 120, 2 / 120, 3 / 120]);
    expect(limits).toBe(1);
    expect(controller.isPaused()).toBe(true);
    expect(controller.isPaintFull()).toBe(true);
    times.length = 0;
    controller.setCamera(camera);
    loss(canvas, gl); restore(canvas, gl);
    controller.clear();
    controller.setFraming({ fit: 'stretch' });
    expect(times).toEqual([3 / 120, 3 / 120]);
    expect(controller.isPaintFull()).toBe(false);
    times.length = 0;
    controller.reset();
    expect(times).toEqual([0, 1 / 120, 2 / 120, 3 / 120]);
    expect(limits).toBe(2);
    controller.dispose();
  });

  it('rejects invalid initial step counts before allocating WebGL resources', () => {
    const gl = fakeGL();
    for (const initialSteps of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => animateWebGLPaint(new Canvas(gl.value).asElement(), source(), {
        paint: { initialSteps },
      })).toThrow(/initialSteps/);
    }
    expect(gl.count('createProgram')).toBe(0);
  });

  it.each([
    ['planar pause at limit', 'pause', false],
    ['spatial pause at limit', 'pause', true],
    ['planar trim oldest', 'trim-oldest', false],
    ['spatial trim oldest', 'trim-oldest', true],
  ] as const)('starts a separate Helix paint stroke at each wrap while retaining earlier deposits (%s)', (_name, limitBehavior, spatial) => {
    const gl = fakeGL();
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), createHelixMotion({ periodSeconds: 0.18, turns: 1 }), {
      paint: { maxSamples: 12, limitBehavior }, marker: { radius: 2 },
      ...(spatial ? { camera } : {}),
    });
    platform.fire(0);
    for (let time = 40; time <= 160; time += 40) platform.fire(time);
    const oldCycle = gl.uploadedBuffer().slice(0, 5 * PAINT_SLOT_FLOATS);
    platform.fire(200);
    const atWrap = gl.uploadedBuffer();
    expect(atWrap.slice(0, 5 * PAINT_SLOT_FLOATS)).toEqual(oldCycle);
    const strip = paintStrip(atWrap, 5);
    const xyz = [0, 1, 2].map((axis) => strip.filter((_, index) => index % PAINT_VERTEX_COMPONENTS === axis));
    for (const channel of xyz) expect(new Set(channel).size).toBe(1); // A dab, without a bridge to the old endpoint.
    platform.fire(240);
    controller.pause();
    const after = gl.uploadedBuffer();
    const nextStrip = paintStrip(after, 6);
    expect(new Set(nextStrip.filter((_, index) => index % PAINT_VERTEX_COMPONENTS === 0)).size).toBeGreaterThan(1);
    controller.setFraming({ fit: 'stretch' });
    expect(gl.uploadedBuffer()).toEqual(after);
    loss(canvas, gl); restore(canvas, gl);
    expect(gl.uploadedBuffer()).toEqual(after);
    expect(controller.isPaused()).toBe(true);
    controller.dispose();
  });

  it.each([
    ['pause', 'circle', 1],
    ['pause', 'square', 1],
    ['trim-oldest', 'circle', 2],
    ['trim-oldest', 'square', 2],
  ] as const)('keeps both planar Helix end caps at the brush size with %s and a %s brush', (limitBehavior, shape, initialSteps) => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const motion = createHelixMotion();
    const controller = animateWebGLPaint(canvas.asElement(), motion, {
      autoplay: false, markerScale: false, marker: { radius: 5, shape },
      paint: { initialSteps, limitBehavior, maxSamples: 2 },
    });
    const vertices = gl.uploadedPositions();
    const projection = lastUniform(gl, 'projection')?.[1] as Float32Array;
    for (const slot of [0, 1]) {
      const corners = [0, 1, 2, 5].map((index) => capVertex(vertices, slot, index));
      const screen = (row: number) => corners.map(([x, y, z]) =>
        x * projection[row] + y * projection[row + 4] + z * projection[row + 8] + projection[row + 12]);
      const xs = screen(0);
      const ys = screen(1);
      expect((Math.max(...xs) - Math.min(...xs)) * canvas.cssWidth / 2).toBeCloseTo(10);
      expect((Math.max(...ys) - Math.min(...ys)) * canvas.cssHeight / 2).toBeCloseTo(10);
    }
    // Both samples still retain the original hidden-axis positions.
    const first = motion.sample((initialSteps - 1) / 120);
    const next = motion.sample(initialSteps / 120);
    const firstSlot = limitBehavior === 'pause' ? 0 : 1;
    expect(capVertex(vertices, firstSlot, 0)[1]).toBeCloseTo(first.y, 6);
    expect(capVertex(vertices, 1 - firstSlot, 0)[1]).toBeCloseTo(next.y, 6);
    controller.dispose();
  });

  it('preserves deposited paint sizes and uses the new scale for future footprints', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      camera, framing: { fit: 'cover' }, paint: { maxSamples: 8 }, marker: { radius: 5 },
    });
    platform.fire(0); platform.fire(100); platform.fire(200);
    controller.pause();
    const before = gl.uploadedBuffer();
    const uploads = gl.count('bufferSubData');
    controller.setMarkerScale({ strength: 0 });
    expect(gl.uploadedBuffer()).toEqual(before);
    expect(gl.count('bufferSubData')).toBe(uploads);
    controller.resume();
    platform.fire(300); platform.fire(400);
    const after = gl.uploadedBuffer();
    expect(after.slice(0, PAINT_SLOT_FLOATS)).toEqual(before.slice(0, PAINT_SLOT_FLOATS));
    const footprintHeight = (slot: number) => {
      const ys = after.slice(slot * PAINT_SLOT_FLOATS + PAINT_CAP_OFFSET, (slot + 1) * PAINT_SLOT_FLOATS).filter((_, index) => index % PAINT_VERTEX_COMPONENTS === 1);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(footprintHeight(0)).toBeCloseTo(0.4);
    expect(footprintHeight(3)).toBeCloseTo(0.2);
    controller.dispose();
  });

  it('paints with the marker footprint, preserves the whole stroke, and pauses at the paint limit', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    let limits = 0;
    const controller = animateWebGL(canvas.asElement(), source(), {
      paint: { maxSamples: 4 }, camera, framing: { fit: 'cover' },
      marker: { shape: 'circle', radius: 5 }, onPaintLimit: () => { limits++; },
    });
    platform.fire(0);
    for (let index = 1; index <= 4; index++) platform.fire(index * 100);
    expect(controller.isPaintFull()).toBe(true);
    expect(controller.isPaused()).toBe(true);
    expect(limits).toBe(1);
    const positions = gl.uploadedPositions();
    const ys = Array.from(positions).filter((_, index) => index % PAINT_VERTEX_COMPONENTS === 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.4); // radius 5 × pose.scale 2 gives 20 CSS pixels.
    const uploads = gl.count('bufferSubData');
    const draws = gl.count('drawArrays');
    controller.setCamera({ ...camera, position: { x: 0, y: -10, z: 0 }, up: { x: 0, y: 0, z: 1 } });
    expect(gl.count('bufferSubData')).toBe(uploads);
    expect(gl.count('drawArrays')).toBe(draws + 2); // Continuous surface and endpoint caps, then presentation.
    controller.resume();
    expect(platform.callbacks.size).toBe(0); // Full paint cannot silently discard its beginning.
    loss(canvas, gl); restore(canvas, gl);
    expect(controller.isPaintFull()).toBe(true);
    expect(controller.isPaused()).toBe(true);
    controller.clear();
    expect(controller.isPaintFull()).toBe(false);
    controller.resume();
    platform.fire(1000); platform.fire(1100);
    expect(gl.count('bufferSubData')).toBeGreaterThan(uploads);
    controller.dispose();
    expect(gl.count('deleteBuffer')).toBe(3); // Quad, paint vertices and smooth normals.
  });

  it('paints independently of marker shape and rejects invalid brushes', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), { paint: true, marker: { shape: 'circle' } });
    platform.fire(0); platform.fire(100);
    expect(uploadedTrail(gl)).toHaveLength(216); // Two samples, each with surface and endpoint geometry.
    controller.dispose();
    for (const marker of [
      { shape: 'circle' as const, radius: -1 }, { shape: 'circle' as const, radius: NaN },
      { shape: 'circle' as const, color: [1, -1, 0] as const },
    ]) {
      expect(() => animateWebGL(new Canvas(fakeGL().value).asElement(), source(), { paint: true, marker })).toThrow();
    }
    expect(() => animateWebGL(new Canvas(fakeGL().value).asElement(), source(), {
      trail: true, paint: true, marker: { shape: 'circle' },
    })).toThrow(/cannot be combined/);
  });

  it('continues bounded painting in trim-oldest mode and preserves retained geometry on redraw and recovery', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    let limits = 0;
    const sampleTimes: number[] = [];
    const controller = animateWebGL(canvas.asElement(), source(), {
      camera, framing: { fit: 'cover' }, paint: { maxSamples: 5, limitBehavior: 'trim-oldest' },
      onPaintLimit: () => { limits++; }, marker(frame) {
        if (sampleTimes.at(-1) !== frame.elapsedSeconds) sampleTimes.push(frame.elapsedSeconds);
        return { radius: 5 };
      },
    });
    platform.fire(0);
    for (let index = 1; index <= 8; index++) platform.fire(index * 100);
    expect(controller.isPaintFull()).toBe(true);
    expect(controller.isPaused()).toBe(false);
    expect(limits).toBe(0);
    const allocations = gl.count('bufferData');
    for (let index = 9; index <= 40; index++) {
      const firstOperation = gl.operations.length;
      platform.fire(index * 100);
      const uploads = gl.operations.slice(firstOperation).filter(([name]) => name === 'bufferSubData');
      // Head, previous head, exposed tail and its outgoing strip; each has XYZ normals too.
      expect(uploads.reduce((sum, upload) => sum + (upload[3] as Float32Array).length, 0)).toBeLessThanOrEqual(4 * (PAINT_SLOT_FLOATS + NORMAL_SLOT_FLOATS));
    }
    expect(gl.count('bufferData')).toBe(allocations);
    const stored = gl.uploadedBuffer();
    expect(stored).toHaveLength(5 * PAINT_SLOT_FLOATS);
    // Connector slot XYZ begins at the prior point: no evicted point remains in geometry.
    const xs = stored.filter((_, index) => index % PAINT_VERTEX_COMPONENTS === 0);
    expect(Math.min(...xs)).toBeCloseTo(sampleTimes.at(-5)! - 0.2);
    controller.pause();
    const uploads = gl.count('bufferSubData');
    controller.setCamera({ ...camera, position: { x: 2, y: -3, z: 8 } });
    controller.setLighting(true);
    expect(gl.count('bufferSubData')).toBe(uploads);
    expect(controller.isPaused()).toBe(true);
    loss(canvas, gl); restore(canvas, gl);
    expect(gl.uploadedBuffer()).toEqual(stored);
    expect(controller.isPaintFull()).toBe(true);
    controller.resume();
    expect(platform.callbacks.size).toBe(1);
    controller.clear();
    expect(controller.isPaintFull()).toBe(false);
    platform.fire(4100); platform.fire(4200);
    expect(controller.isPaused()).toBe(false);
    controller.dispose();
  });

  it('supports a one-sample rolling dab and rejects invalid paint limit policies before resource allocation', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      paint: { maxSamples: 1, limitBehavior: 'trim-oldest' },
    });
    expect(controller.isPaintFull()).toBe(true);
    expect(controller.isPaused()).toBe(false);
    platform.fire(0); platform.fire(100);
    expect(controller.isPaused()).toBe(false);
    expect(gl.uploadedBuffer()).toHaveLength(PAINT_SLOT_FLOATS);
    controller.pause(); controller.resume();
    expect(platform.callbacks.size).toBe(1);
    controller.dispose();
    const invalidGL = fakeGL();
    expect(() => animateWebGL(new Canvas(invalidGL.value).asElement(), source(), {
      paint: { limitBehavior: 'invalid' as 'pause' },
    })).toThrow(/limitBehavior/);
    expect(invalidGL.count('createProgram')).toBe(0);
    for (const maxSamples of [0, -1, 1.5, NaN, Infinity]) {
      expect(() => animateWebGL(new Canvas(invalidGL.value).asElement(), source(), {
        paint: { maxSamples, limitBehavior: 'trim-oldest' },
      })).toThrow(RangeError);
    }
  });

  it('lifts the brush when contain padding collapses a tiny viewport without losing paint or faulting', () => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    canvas.cssWidth = canvas.cssHeight = 20;
    const platform = mockBrowser();
    const controller = animateWebGL(canvas.asElement(), source(), {
      paint: true, framing: { fit: 'contain', padding: 16 }, marker: { shape: 'circle' },
    });
    platform.fire(0); platform.fire(100);
    expect(gl.count('bufferSubData')).toBe(0);
    canvas.cssWidth = 200; canvas.cssHeight = 100;
    platform.resizeCallbacks.get(canvas)?.();
    platform.fire(200); platform.fire(300);
    expect(gl.count('bufferSubData')).toBeGreaterThan(0);
    controller.dispose();
  });

  it('deposits identical world-space paint while moving with a fixed or rotating camera', () => {
    const { fire } = mockClock();
    const create = () => {
      const gl = fakeGL();
      const at = (phase: number) => ({ x: 3 * phase, y: 5 * phase, z: 7 * phase, phase });
      const motion = { ...source(), sample: at, at };
      const controller = animateWebGL(new Canvas(gl.value).asElement(), motion, {
        camera, markerScale: false, paint: true, marker: { radius: 5 },
      });
      return { gl, controller };
    };
    const fixed = create();
    const orbiting = create();
    fire(0); fire(100);
    orbiting.controller.setCamera({ ...camera, position: { x: 7, y: -7, z: 3 }, up: { x: 0, y: 0, z: 1 } });
    fire(200);
    const positions = (gl: ReturnType<typeof fakeGL>) => gl.uploadedPositions();
    expect(positions(orbiting.gl)).toEqual(positions(fixed.gl));
    orbiting.controller.setFraming({ fit: 'contain', zoom: 2 });
    fire(300);
    expect(positions(orbiting.gl)).toEqual(positions(fixed.gl));
    fixed.controller.dispose(); orbiting.controller.dispose();
  });

  it('changes future brush footprints from circle to square without replacing paint or resetting motion', () => {
    const gl = fakeGL();
    const platform = mockClock();
    let shape: 'circle' | 'square' = 'circle';
    let time = 0;
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      paint: true, marker(frame) { time = frame.elapsedSeconds; return { shape }; },
    });
    platform.fire(0); platform.fire(100); controller.pause();
    const elapsed = time;
    const uploads = gl.count('bufferSubData');
    shape = 'square';
    controller.setFraming({ fit: 'stretch' });
    expect(time).toBe(elapsed);
    expect(gl.count('bufferSubData')).toBe(uploads);
    expect(gl.operations.filter(([name, uniform]) => name === 'uniform3f' && uniform === 'color')).toHaveLength(0); // No separate head marker.
    expect(controller.isPaused()).toBe(true);
    controller.resume(); platform.fire(200); platform.fire(300);
    const footprints = gl.uploadedBuffer();
    expect(footprints[PAINT_CAP_OFFSET + 8]).toBe(1); // Captured circular starting cap.
    expect(footprints[PAINT_SLOT_FLOATS + PAINT_CAP_OFFSET + 6]).toBe(0); // Intermediate cap is collapsed.
    expect(footprints[216 + PAINT_CAP_OFFSET + 6]).toBe(-1); // Leading cap is still present.
    expect(footprints[216 + PAINT_CAP_OFFSET + 8]).toBe(0); // Newly selected square brush.
    controller.dispose();
  });
});
