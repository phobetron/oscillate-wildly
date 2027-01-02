import { mockBrowser, mockClock } from '../support/browser';
import { PAINT_VERTEX_COMPONENTS, paintStrip, MARKER_SLOT_FLOATS, markerRadius, markerVisibilityDepth } from './geometry';
import { describe, expect, it } from '@rstest/core';
import { animateWebGL } from '../../../src/webgl';
import type { WebGLFrame } from '../../../src/webgl';
import { animateWebGLPaint } from '../../../src/webgl/paint';
import { createDuffingMotion, createRoseMotion, createVanderPolMotion } from '../../../src/motions';
import { createEllipseMotion } from '../../../src/motions/ellipse';
import { createHelixMotion } from '../../../src/motions/helix';
import { createLissajousMotion } from '../../../src/motions/lissajous';
import { createLorenzMotion } from '../../../src/motions/lorenz';
import type { MotionSample, MotionSource, Point3D } from '../../../src/core';

import type { FixtureSample } from './fixtures';
import { fakeGL, Canvas, source, camera, loss, restore, uploadedTrail } from './fixtures';

describe('WebGL markers', () => {
  it.each([
    ['WebGL', animateWebGL],
    ['WebGL paint', animateWebGLPaint],
  ] as const)('limits %s renders through the shared FPS option', (_label, animate) => {
    const platform = mockClock();
    const times: number[] = [];
    const controller = animate(new Canvas(fakeGL().value).asElement(), source(), {
      fps: 10,
      marker(frame) { times.push(frame.elapsedSeconds); return {}; },
    });
    [0, 25, 50, 75, 100].forEach((time) => platform.fire(time));
    expect(times).toEqual([0, 0.1]);
    controller.dispose();
  });

  it.each([
    ['Ellipse', () => createEllipseMotion({ inclination: Math.PI / 3 }), 1 + Math.sqrt(3) / 4],
    ['Helix', () => createHelixMotion({ phase: 0.75, length: 8, radius: 2 }), 1.25],
    ['Lissajous', () => createLissajousMotion({ phase: 1 / 12 }), 1.5],
    ['Lorenz', () => createLorenzMotion({ initialZ: 41.25 }), 1.25],
    ['Rose', () => createRoseMotion({ inclination: Math.PI / 2, phase: 0.05 }), 1 + Math.sin(Math.PI / 5) / 2],
    ['Van der Pol', () => createVanderPolMotion({ inclination: Math.PI / 2, initialY: 1.5 }), 1.25],
  ] satisfies [string, () => MotionSource<MotionSample & Point3D>, number][])(
    'projects %s XYZ and reverses camera-relative marker scaling across the orbit', (_label, createMotion, near) => {
      const frames: WebGLFrame<MotionSample & Point3D>[] = [];
      const controller = animateWebGL<MotionSample & Point3D>(new Canvas(fakeGL().value).asElement(), createMotion(), {
        autoplay: false,
        marker(frame) { frames.push(frame); return null; },
      });
      controller.setCamera(camera);
      controller.setCamera({ ...camera, position: { x: 0, y: 0, z: -100 }, far: 200 });
      controller.setMarkerScale({ strength: 0 });
      controller.setMarkerScale({});
      controller.setCamera(undefined);
      const [planar, front, back, constant, restored, flat] = frames;
      expect(front.sample).toBe(planar.sample);
      const { x, y, z } = front.sample;
      expect(front.pose).toMatchObject({ x, y, z });
      expect(front.screen.visibilityDepth).toBeCloseTo((9 - z) / 20);
      expect(front.screen.scale).toBeCloseTo(near);
      expect(back.pose.scale).toBeCloseTo(2 - near);
      expect(constant.pose.scale).toBe(1);
      expect(restored.pose.scale).toBeCloseTo(2 - near);
      expect(flat.pose).toEqual(planar.pose);
      controller.dispose();
    },
  );

  it('bases the spatial Duffing cue on the mapped point and restores its planar forcing cue', () => {
    const frames: Pick<WebGLFrame, 'pose'>[] = [];
    const motion = createDuffingMotion();
    const controller = animateWebGL(new Canvas(fakeGL().value).asElement(), motion, {
      autoplay: false,
      position: ({ sample }) => ({ x: sample.x, y: sample.y, z: 3 }),
      marker(frame) { frames.push(frame); return {}; },
    });
    const target = { x: 0, y: 0, z: 2 };
    controller.setCamera({ ...camera, target });
    controller.setCamera({ ...camera, target, position: { x: 0, y: 0, z: -10 } });
    controller.setCamera(undefined);
    expect(frames.map(frame => frame.pose.scale)).toEqual([0.625, 1.25, 0.75, 0.625]);
    expect(motion.snapshot()).not.toHaveProperty('z');
    controller.dispose();
  });

  it('uses the final position and the native spatial extent for the camera cue', () => {
    const controller = animateWebGL(new Canvas(fakeGL().value).asElement(), createHelixMotion({ length: 8 }), {
      camera, autoplay: false,
      position: () => ({ x: 0, y: 0, z: 6 }),
      marker(frame) {
        expect(frame.pose).toEqual({ x: 0, y: 0, z: 6, scale: 1.25 });
        return {};
      },
    });
    controller.dispose();
  });

  it('projects native samples in the current camera without asking for another camera', () => {
    const motion = createHelixMotion({ phase: 0, length: 8 });
    const other = motion.at(0.75);
    let cameraCalls = 0;
    const controller = animateWebGL(new Canvas(fakeGL().value).asElement(), motion, {
      autoplay: false, framing: { fit: 'stretch' },
      camera() { cameraCalls++; return camera; },
      marker(frame) {
        expect(frame.projectSample(frame.sample)).toEqual(frame.screen);
        const projected = frame.projectSample(other);
        expect(projected.visibilityDepth).toBeCloseTo((9 - other.z) / 20);
        expect(projected.scale).toBe(1.25);
        return null;
      },
    });
    expect(cameraCalls).toBe(1);
    controller.dispose();
  });

  it('maps other samples before position and projects them with frame-specific marker settings', () => {
    const motion = createHelixMotion({ phase: 0.25, length: 8 });
    const other = motion.at(0.75);
    const frames: WebGLFrame<typeof other>[] = [];
    const planarScales: Array<number | undefined> = [];
    const controller = animateWebGL(new Canvas(fakeGL().value).asElement(), motion, {
      autoplay: false, framing: { fit: 'stretch' },
      markerScale: { strength: 2, max: 1.75 },
      mapSample(sample) { return { x: sample.phase, y: 0, z: sample.phase, scale: 0.75, opacity: 0.6 }; },
      position(frame) {
        expect(frame.elapsedSeconds).toBe(0);
        planarScales.push(frame.pose.scale);
        return { x: frame.pose.x + 0.25, y: frame.pose.y, z: frame.pose.z! + 1 };
      },
      visibilityDepth: ({ sample }) => sample.phase,
      marker(frame) { frames.push(frame); return null; },
    });
    const [planar] = frames;
    expect(planar.pose).toEqual({ x: 0.5, y: 0, z: 1.25, scale: 0.5, opacity: 0.6 });
    expect(planar.projectSample(other)).toMatchObject({ x: 200, y: 0, z: 1.75, scale: 0.5, opacity: 0.6, visibilityDepth: 0.75 });
    controller.setCamera(camera);
    const spatial = frames.at(-1)!;
    expect(spatial.projectSample(other)).toMatchObject({ x: 150, y: 50, z: 1.75, scale: 1.75, opacity: 0.6 });
    expect(spatial.projectSample(other).visibilityDepth).toBeCloseTo((9 - 1.75) / 20);
    expect(planarScales.every((scale) => scale === 0.5)).toBe(true);
    controller.setMarkerScale(false);
    expect(frames.at(-1)!.projectSample(other).scale).toBe(1);
    expect(spatial.projectSample(other).scale).toBe(1.75);
    controller.dispose();
  });

  it('uses the same default contain padding for planar and camera framing', () => {
    const frames: WebGLFrame<FixtureSample>[] = [];
    const controller = animateWebGL(new Canvas(fakeGL().value).asElement(), source(), {
      autoplay: false,
      marker(frame) { frames.push(frame); return null; },
    });
    controller.setCamera(camera);
    expect(frames.map(({ screen }) => [screen.scaleX, screen.scaleY])).toEqual([[34, 34], [34, 34]]);
    controller.dispose();
  });

  it('uses a custom sample mapping instead of native XYZ with a camera', () => {
    const motion = createHelixMotion({ phase: 0.75, length: 8 });
    const controller = animateWebGL(new Canvas(fakeGL().value).asElement(), motion, {
      autoplay: false, camera,
      mapSample(sample) { return { x: 1, y: -0.5, z: sample.phase }; },
      marker(frame) {
        expect(frame.pose).toEqual({ x: 1, y: -0.5, z: 0.75, scale: 1.1875 });
        expect(frame.projectSample(motion.at(0)).scale).toBe(1);
        return null;
      },
    });
    controller.dispose();
  });

  it('sizes an eccentric ellipse relative to the camera before applying live scale settings', () => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const motion = createEllipseMotion({ radiusX: 4, radiusY: 2, inclination: Math.PI / 2 });
    const frames: WebGLFrame<ReturnType<typeof motion.sample>>[] = [];
    const controller = animateWebGL(canvas.asElement(), motion, {
      camera, autoplay: false,
      marker(frame) { frames.push(frame); return { radius: 10 }; },
    });
    const last = () => frames.at(-1)!;
    const gpuScale = () => {
      const radius = gl.operations.filter(([op, key]) => op === 'uniform2f' && key === 'radius').at(-1)!;
      return Number(radius[2]) * canvas.cssWidth / 20;
    };
    expect(last().pose.scale).toBe(1.5);
    expect(gpuScale()).toBeCloseTo(1.5);
    controller.setCamera({ ...camera, position: { x: 1, y: 1, z: -6 }, target: { x: 1, y: 1, z: 1 }, far: 100 });
    expect(last().screen.scale).toBe(0.5);
    expect(gpuScale()).toBeCloseTo(0.5);
    controller.setMarkerScale({ strength: 2, min: 0.3 });
    expect(last().pose.scale).toBe(0.3);
    controller.setCamera({ ...camera, position: { x: 0, y: -10, z: 0 }, up: { x: 0, y: 0, z: 1 } });
    expect(last().pose.scale).toBe(1); // Face-on, even with amplified strength.
    controller.setMarkerScale({ strength: 0 });
    controller.setCamera(camera);
    expect(last().pose.scale).toBe(1);
    controller.setMarkerScale({ max: 1.1 });
    expect(last().pose.scale).toBe(1.1);
    const count = frames.length;
    loss(canvas, gl);
    restore(canvas, gl);
    expect(frames).toHaveLength(count);
    expect(gpuScale()).toBeCloseTo(1.1);
    controller.setCamera(undefined);
    expect(last().pose.scale).toBe(1.1);
    expect(last().elapsedSeconds).toBe(0);
    controller.dispose();
  });

  it('tracks a moving camera across the X axis of a level ellipse without changing its sample', () => {
    const gl = fakeGL();
    const platform = mockBrowser();
    const frames: Pick<WebGLFrame, 'sample' | 'pose'>[] = [];
    let side = 1;
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), createEllipseMotion({
      phase: 0.25, radiusX: 4, radiusY: 1,
    }), {
      camera: () => ({ ...camera, position: { x: 10 * side, y: 0, z: 0 } }),
      autoplay: false,
      marker(frame) { frames.push(frame); return {}; },
    });
    side = -1;
    platform.resizeCallbacks.get(canvas)!();
    expect(frames[0].sample).toBe(frames[1].sample);
    expect(frames.map(frame => frame.pose.scale)).toEqual([0.5, 1.5]);
    controller.dispose();
  });

  it('keeps tilted Van der Pol deposits in model space across projection changes', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const motion = createVanderPolMotion({ inclination: Math.PI / 2, initialY: 1.5 });
    const controller = animateWebGL(new Canvas(gl.value).asElement(), motion, {
      accumulate: true, marker: { radius: 8 },
    });
    platform.fire(0);
    platform.fire(10);
    controller.pause();
    const original = gl.uploadedBuffer();
    expect(original.slice(0, 3)).toEqual([1, 0, 1.5]);
    expect(markerRadius(original, 0)).toBeCloseTo(10);
    const projection = () => gl.operations.filter(([op]) => op === 'uniformMatrix4fv').at(-1)?.[3];
    const planar = projection();
    controller.setCamera({ ...camera, position: { x: 0, y: 0, z: -10 } });
    const rotated = gl.uploadedBuffer();
    expect(rotated.slice(0, MARKER_SLOT_FLOATS)).toEqual(original.slice(0, MARKER_SLOT_FLOATS));
    expect(markerRadius(rotated, 1)).toBeLessThan(8);
    expect(projection()).not.toEqual(planar);
    controller.setCamera(undefined);
    expect(gl.uploadedBuffer()).toEqual(original);
    expect(projection()).toEqual(planar);
    controller.dispose();
  });

  it('retains the interpolated Lorenz point in XYZ when drawing in the planar view', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const source = createLorenzMotion();
    const initial = source.snapshot();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source, { accumulate: true });
    platform.fire(0);
    platform.fire(10); // One complete 1/120 s step and a 20% interpolation remainder.
    const next = source.snapshot();
    const vertices = gl.uploadedBuffer();
    for (const [channel, axis] of (['x', 'y', 'z'] as const).entries()) {
      expect(vertices[MARKER_SLOT_FLOATS + channel]).toBeCloseTo(initial[axis] + 0.2 * (next[axis] - initial[axis]), 5);
    }
    controller.dispose();
  });

  it.each([['trail', false], ['paint', true]] as const)('keeps a closed ellipse connected across its period boundary (%s)', (_name, paint) => {
    const gl = fakeGL();
    const platform = mockClock();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), createEllipseMotion({ periodSeconds: 0.18 }), {
      ...(paint ? { paint: true, marker: { radius: 2 } } : { trail: { maxSamples: 12 }, marker: () => null }),
    });
    platform.fire(0);
    for (let time = 40; time <= 200; time += 40) platform.fire(time);
    if (paint) {
      const bridge = paintStrip(gl.uploadedBuffer(), 5);
      expect(new Set(bridge.filter((_, index) => index % PAINT_VERTEX_COMPONENTS === 0)).size).toBeGreaterThan(1);
    } else expect(uploadedTrail(gl)).toHaveLength(90); // Five strips include the continuous period crossing.
    controller.dispose();
  });

  it('keeps consumer dimensions, configures opaque depth testing, and evaluates appearance from the current frame', () => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const frames: WebGLFrame<FixtureSample>[] = [];
    const controller = animateWebGL(canvas.asElement(), source(), {
      autoplay: false, visibilityDepth: 0.2,
      marker: (frame) => { frames.push(frame); return { radius: 7, color: [0, 0.5, 1], shape: 'square' }; },
    });
    expect([canvas.width, canvas.height, canvas.cssWidth, canvas.cssHeight]).toEqual([400, 200, 200, 100]);
    expect(frames[0].screen.visibilityDepth).toBe(0.2);
    expect(frames[0].screen.scale).toBe(2);
    expect(frames[0].screen.opacity).toBe(0.1);
    expect(gl.operations).toContainEqual(['uniform2f', 'radius', 0.14, 0.28]);
    expect(gl.operations).toContainEqual(['uniform3f', 'color', 0, 0.5, 1]);
    expect(gl.operations).toContainEqual(['uniform1i', 'circle', 0]);
    expect(gl.operations).toContainEqual(['depthFunc', gl.value.LEQUAL]);
    expect(gl.operations).toContainEqual(['enable', gl.value.DEPTH_TEST]);
    expect(gl.operations).toContainEqual(['disable', gl.value.BLEND]);
    controller.dispose();
  });

  it('updates retained marker slots with stable GPU resources and clears independently of resetting motion', () => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const platform = mockBrowser();
    let resets = 0;
    let latestTime = 0;
    let time = 0;
    const analytic = source();
    const motion = {
      kind: 'stateful' as const,
      bounds: analytic.bounds,
      snapshot: () => analytic.sample(time),
      step(seconds: number) { time += seconds; },
      reset() { resets++; time = 0; },
    };
    const controller = animateWebGL(canvas.asElement(), motion, {
      accumulate: true,
      marker: (frame) => { latestTime = frame.elapsedSeconds; return {}; },
    });
    platform.fire(0);
    for (let index = 1; index <= 100; index++) platform.fire(index * 10);
    expect(gl.count('clear')).toBe(101);
    expect(gl.count('drawArrays')).toBe(202);
    expect(gl.count('createProgram')).toBe(3);
    expect(gl.count('createTexture')).toBe(1);
    expect((gl.operations.filter(([name]) => name === 'bufferSubData').at(-1)?.[3] as Float32Array).length).toBe(66);
    expect(gl.count('texImage2D')).toBe(1);
    const elapsed = latestTime;
    const drawings = gl.count('drawArrays');
    controller.pause();
    controller.clear();
    expect(resets).toBe(0);
    expect(latestTime).toBe(elapsed);
    expect(gl.count('drawArrays')).toBe(drawings + 1); // presentation only
    expect(controller.isPaused()).toBe(true);
    controller.reset();
    expect(resets).toBe(1);
    expect(latestTime).toBe(0);
    expect(gl.count('clear')).toBe(103);
    controller.dispose();
    controller.dispose();
    expect(gl.count('deleteProgram')).toBe(3);
    expect(gl.count('deleteShader')).toBe(6);
    expect(gl.count('deleteTexture')).toBe(1);
    expect(gl.count('deleteRenderbuffer')).toBe(1);
    expect(gl.count('deleteFramebuffer')).toBe(1);
    expect(gl.count('deleteBuffer')).toBe(2);
    expect(platform.callbacks.size).toBe(0);
    expect(platform.resizeCallbacks.size).toBe(0);
  });

  it('maps marker scale into appearance and GPU radius without changing geometry or playback', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const frames: WebGLFrame<FixtureSample>[] = [];
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      visibilityDepth: 0.2, markerScale: { strength: 2, max: 2.5 },
      marker: (frame) => { frames.push(frame); return { radius: 7 }; },
    });
    const radius = () => gl.operations.filter(([name, uniform]) => name === 'uniform2f' && uniform === 'radius').at(-1)?.slice(2);
    expect(frames.at(-1)!.pose.scale).toBe(2.5);
    expect(frames.at(-1)!.screen.scale).toBe(2.5);
    expect(radius()).toEqual([0.175, 0.35]);
    platform.fire(0); platform.fire(100);
    const before = frames.at(-1)!;
    const pending = [...platform.callbacks.keys()];
    controller.setMarkerScale({ strength: 0 });
    expect(controller.isPaused()).toBe(false);
    expect([...platform.callbacks.keys()]).toEqual(pending);
    expect(frames.at(-1)!.elapsedSeconds).toBe(before.elapsedSeconds);
    expect(frames.at(-1)!.sample).toBe(before.sample);
    expect(frames.at(-1)!.screen.x).toBe(before.screen.x);
    expect(frames.at(-1)!.screen.visibilityDepth).toBe(0.2);
    expect(frames.at(-1)!.pose.scale).toBe(1);
    expect(radius()).toEqual([0.07, 0.14]);
    controller.pause();
    controller.setMarkerScale({ strength: 0, min: 1.5 });
    expect(controller.isPaused()).toBe(true);
    expect(platform.callbacks.size).toBe(0);
    expect(frames.at(-1)!.elapsedSeconds).toBe(before.elapsedSeconds);
    expect(radius()).toEqual([0.105, 0.21]);
    controller.setMarkerScale({});
    expect(frames.at(-1)!.pose.scale).toBe(2);
    expect(radius()).toEqual([0.14, 0.28]);
    controller.dispose();
  });

  it('rejects invalid live scale settings while preserving the last rendered frame and scheduling', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const frames: WebGLFrame<FixtureSample>[] = [];
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      markerScale: { strength: 0 },
      marker: (frame) => { frames.push(frame); return {}; },
    });
    platform.fire(0); platform.fire(100);
    const latest = frames.at(-1);
    const pending = [...platform.callbacks.keys()];
    const operations = gl.operations.length;
    for (const options of [{ strength: -1 }, { min: NaN }, { max: Infinity },
      { min: 2, max: 1 }]) {
      expect(() => controller.setMarkerScale(options)).toThrow(RangeError);
      expect(frames.at(-1)).toBe(latest);
      expect(gl.operations.length).toBe(operations);
      expect([...platform.callbacks.keys()]).toEqual(pending);
      expect(controller.isPaused()).toBe(false);
    }
    platform.fire(200);
    expect(frames.at(-1)!.pose.scale).toBe(1);
    expect(frames.at(-1)!.elapsedSeconds).toBeGreaterThan(latest!.elapsedSeconds);
    controller.dispose();
  });

  it('replaces only the newest accumulated size on a same-time scale change', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      accumulate: { maxSamples: 4 }, marker: { radius: 5 },
    });
    platform.fire(0); platform.fire(100); platform.fire(200);
    controller.pause();
    // Each marker has six vertices of XYZ, local XY, RGB, shape, radius, and visibility depth.
    const before = gl.uploadedBuffer();
    expect([0, 1, 2].map((slot) => markerRadius(before, slot))).toEqual([10, 10, 10]);
    const allocations = gl.count('bufferData');
    controller.setMarkerScale({ strength: 0 });
    const after = gl.uploadedBuffer();
    expect(after).toHaveLength(before.length);
    expect(after.slice(0, 2 * MARKER_SLOT_FLOATS)).toEqual(before.slice(0, 2 * MARKER_SLOT_FLOATS));
    expect([0, 1, 2].map((slot) => markerRadius(after, slot))).toEqual([10, 10, 5]);
    expect(after[2 * MARKER_SLOT_FLOATS]).toBe(before[2 * MARKER_SLOT_FLOATS]);
    expect(markerVisibilityDepth(after, 2)).toBe(markerVisibilityDepth(before, 2));
    expect(gl.operations.filter(([name]) => name === 'drawArrays').at(-2)?.[3]).toBe(18);
    controller.setMarkerScale({ strength: 0 });
    expect(gl.uploadedBuffer()).toEqual(after);
    expect(gl.count('bufferData')).toBe(allocations);
    controller.resume();
    platform.fire(300); platform.fire(400);
    expect(markerRadius(gl.uploadedBuffer(), 3)).toBe(5);
    controller.dispose();
  });

  it('clears each frame by default and permits skipping a marker', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), source(), { marker: () => null });
    platform.fire(0);
    platform.fire(10);
    expect(gl.count('clear')).toBe(2);
    expect(gl.count('drawArrays')).toBe(2); // presentation only
    controller.dispose();
  });

  it('bounds accumulated markers and reprojects the entire history without adding paused samples', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    const color: [number, number, number] = [1, 0, 0];
    const at = (phase: number) => ({ x: phase * 10 - 0.5, y: 0, z: 0, phase });
    const motion = { ...source(), sample: at, at };
    const controller = animateWebGL(canvas.asElement(), motion, {
      accumulate: { maxSamples: 3 }, camera, framing: { fit: 'stretch' }, markerScale: false,
      marker: () => ({ color, shape: 'square', radius: 4 }),
    });
    platform.fire(0);
    for (let index = 1; index <= 4; index++) platform.fire(index * 100);
    controller.pause();
    const vertices = gl.uploadedBuffer();
    expect(vertices).toHaveLength(3 * 6 * 11);
    expect([0, 66, 132].map((start) => vertices[start]).sort()).toEqual([0.5, 1, 1.5]);
    const draws = gl.count('drawArrays');
    const uploadsBeforeOrbit = gl.count('bufferSubData');
    const projectionBefore = gl.operations.filter(([operation]) => operation === 'uniformMatrix4fv').at(-1)?.[3];
    controller.setCamera({ ...camera, position: { x: 10, y: 0, z: 0 } });
    const rotated = gl.uploadedBuffer();
    expect(rotated).toEqual(vertices); // Retained XYZ stays fixed; only the projection changes.
    expect(gl.count('bufferSubData')).toBe(uploadsBeforeOrbit);
    expect(gl.operations.filter(([operation]) => operation === 'uniformMatrix4fv').at(-1)?.[3]).not.toEqual(projectionBefore);
    expect(gl.count('drawArrays')).toBe(draws + 3); // Two wrapped ranges plus presentation.
    expect(controller.isPaused()).toBe(true);
    loss(canvas, gl);
    restore(canvas, gl);
    expect(gl.uploadedBuffer().filter((_, index) => index % 66 === 0).sort()).toEqual([0.5, 1, 1.5]);
    controller.clear();
    controller.setCamera(camera);
    expect(gl.count('drawArrays')).toBeGreaterThan(draws); // The new current marker is redrawn.
    controller.dispose();
  });

  it('validates accumulation limits before allocating resources', () => {
    for (const maxSamples of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      const gl = fakeGL();
      expect(() => animateWebGL(new Canvas(gl.value).asElement(), source(), {
        accumulate: { maxSamples },
      })).toThrow(RangeError);
      expect(gl.count('createProgram')).toBe(0);
    }
  });

  it('reprojects accumulated model coordinates on camera, framing, CSS, and bitmap changes while paused', () => {
    const gl = fakeGL();
    const platform = mockBrowser();
    const canvas = new Canvas(gl.value);
    let frame!: WebGLFrame<FixtureSample>;
    const mutableCamera = { ...camera, position: { ...camera.position } };
    const controller = animateWebGL(canvas.asElement(), source(), {
      accumulate: true, autoplay: false, camera: mutableCamera,
      framing: { fit: 'stretch' }, position: () => ({ x: 1, y: 0.5, z: 5 }),
      marker: (value) => { frame = value; return {}; },
    });
    expect(frame.screen).toMatchObject({ x: 150, y: 25, scale: 1.5, visibilityDepth: 0.2 });
    expect(frame.pose).toMatchObject({ x: 1, y: 0.5, z: 5 });
    expect(frame.project(frame.pose)).toEqual(frame.screen);
    mutableCamera.position.z = 100;
    platform.resizeCallbacks.get(canvas)?.();
    expect(frame.screen.visibilityDepth).toBe(0.2); // snapshot configuration
    expect(gl.count('clear')).toBe(2);
    controller.setCamera({ ...camera, position: { x: 0, y: 0, z: 15 } });
    expect(frame.screen.visibilityDepth).toBe(0.45);
    expect(gl.count('clear')).toBe(3);
    expect(gl.operations.filter(([operation]) => operation === 'clear').at(-1)).toEqual(['clear', gl.value.COLOR_BUFFER_BIT | gl.value.DEPTH_BUFFER_BIT]);
    controller.setFraming({ fit: 'stretch', offsetX: 0.1 });
    expect(frame.screen.x).toBe(170);
    expect(gl.count('clear')).toBe(4);
    expect(gl.operations.filter(([operation]) => operation === 'clear').at(-1)).toEqual(['clear', gl.value.COLOR_BUFFER_BIT | gl.value.DEPTH_BUFFER_BIT]);
    canvas.cssWidth = 300;
    platform.resizeCallbacks.get(canvas)?.();
    expect(gl.count('clear')).toBe(5);
    expect(gl.count('texImage2D')).toBe(1);
    canvas.width = 600;
    platform.resizeCallbacks.get(canvas)?.();
    expect(gl.count('clear')).toBe(6);
    expect(gl.count('texImage2D')).toBe(2);
    expect(gl.count('createTexture')).toBe(1);
    expect(controller.isPaused()).toBe(true);
    expect(() => controller.setCamera({ ...camera, far: 0 })).toThrow(/far/);
    platform.resizeCallbacks.get(canvas)?.();
    expect(frame.screen.visibilityDepth).toBe(0.45);
    controller.setCamera(undefined);
    expect(frame.screen.visibilityDepth).toBe(0.5);
    controller.dispose();
  });

  it('clips visibility depth independently of marker scale', () => {
    for (const depth of [-0.1, 1.1]) {
      for (const strength of [0, 10]) {
        const gl = fakeGL();
        const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
          autoplay: false, visibilityDepth: depth, markerScale: { strength },
        });
        expect(gl.count('drawArrays')).toBe(1);
        controller.dispose();
      }
    }
  });
});
