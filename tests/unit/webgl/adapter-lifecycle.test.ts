import { mockBrowser, mockClock } from '../support/browser';
import { describe, expect, it } from '@rstest/core';
import { animateWebGL } from '../../../src/webgl';

import { fakeGL, Canvas, source, camera, loss, restore, lastUniform } from './fixtures';

describe('WebGL lifecycle', () => {
  it.each([
    ['accumulated markers', { accumulate: true }],
    ['paint', { paint: true }],
    ['trail', { trail: true }],
    ['current marker', {}],
  ] as const)('redraws the initial paused marker when reset follows clear during context loss (%s)', (_name, mode) => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const platform = mockClock();
    let time = -1;
    const controller = animateWebGL(canvas.asElement(), source(), {
      ...mode, marker: (frame) => { time = frame.elapsedSeconds; return { color: [0, 1, 0] }; },
    });
    platform.fire(0); platform.fire(100); controller.pause();
    controller.clear();
    loss(canvas, gl);
    controller.reset();
    const drawings = gl.count('drawArrays');
    restore(canvas, gl);
    expect(time).toBe(0);
    expect(gl.count('drawArrays')).toBeGreaterThan(drawings + 1); // Restored marker/paint and presentation.
    expect(controller.isPaused()).toBe(true);
    expect(platform.callbacks.size).toBe(0);
    controller.dispose();
  });

  it.each([['accumulated markers', { accumulate: true }], ['current marker', {}]] as const)('applies marker scale changes made during context loss to the restored current marker (%s)', (_name, mode) => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), source(), {
      autoplay: false, ...mode,
    });
    expect(lastUniform(gl, 'radius')).toEqual([0.1, 0.2]);
    loss(canvas, gl);
    controller.setMarkerScale({ strength: 0 });
    restore(canvas, gl);
    expect(lastUniform(gl, 'radius')).toEqual([0.05, 0.1]);
    expect(controller.isPaused()).toBe(true);
    controller.dispose();
  });

  it('applies marker changes made while the lost canvas has no drawable area', () => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), source(), { autoplay: false });
    loss(canvas, gl);
    canvas.cssWidth = 0;
    controller.setMarkerScale(false);
    canvas.cssWidth = 200;
    restore(canvas, gl);
    expect(lastUniform(gl, 'radius')).toEqual([0.05, 0.1]);
    controller.dispose();
  });

  it('restores a cleared canvas without mapping a sample after a lighting change', () => {
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    let mappings = 0;
    const controller = animateWebGL(canvas.asElement(), source(), {
      autoplay: false,
      mapSample(sample) { mappings++; return sample; },
    });
    controller.clear();
    loss(canvas, gl);
    controller.setLighting(true);
    restore(canvas, gl);
    expect(mappings).toBe(1);
    controller.reset();
    expect(mappings).toBe(2);
    controller.dispose();
  });

  it('suspends lost contexts without advancing time and preserves pause changes made during loss', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    let time = 0;
    const controller = animateWebGL(canvas.asElement(), source(), {
      accumulate: true, marker: (frame) => { time = frame.elapsedSeconds; return {}; },
    });
    platform.fire(0); platform.fire(20);
    const elapsed = time;
    loss(canvas, gl);
    expect(controller.isPaused()).toBe(true);
    expect(platform.callbacks.size).toBe(0);
    controller.pause();
    controller.clear();
    controller.setCamera(camera);
    platform.fire(1000);
    restore(canvas, gl);
    expect(time).toBe(elapsed);
    expect(controller.isPaused()).toBe(true);
    expect(platform.callbacks.size).toBe(0);
    expect(gl.count('createProgram')).toBe(5);
    controller.resume();
    platform.fire(10000); platform.fire(10010);
    expect(time).toBeCloseTo(elapsed + 0.01);
    loss(canvas, gl);
    controller.pause();
    controller.resume();
    restore(canvas, gl);
    expect(controller.isPaused()).toBe(false);
    controller.dispose();
    const programs = gl.count('createProgram');
    const event = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(gl.count('createProgram')).toBe(programs);
  });

  it.each([['hidden document', 'hidden'], ['reduced motion', 'reduced'], ['offscreen canvas', 'offscreen']] as const)('restoration retains document, reduced-motion, and offscreen preferences (%s)', (_name, preference) => {
    const gl = fakeGL();
    const platform = mockBrowser();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), source());
    loss(canvas, gl);
    if (preference === 'hidden') platform.setVisible(false);
    if (preference === 'reduced') platform.setReducedMotion(true);
    if (preference === 'offscreen') platform.setIntersecting(false);
    restore(canvas, gl);
    expect(controller.isPaused()).toBe(true);
    expect(platform.callbacks.size).toBe(0);
    if (preference === 'hidden') platform.setVisible(true);
    if (preference === 'reduced') platform.setReducedMotion(false);
    if (preference === 'offscreen') platform.setIntersecting(true);
    expect(controller.isPaused()).toBe(false);
    controller.dispose();
  });

  it('mounts an initially lost context without scheduling and restores its paused still frame', () => {
    const gl = fakeGL();
    gl.setLost(true);
    const platform = mockClock();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), source(), { autoplay: false });
    expect(controller.isPaused()).toBe(true);
    expect(gl.count('createProgram')).toBe(0);
    expect(platform.callbacks.size).toBe(0);
    restore(canvas, gl);
    expect(controller.isPaused()).toBe(true);
    expect(gl.count('createProgram')).toBe(2);
    expect(gl.count('drawArrays')).toBe(2);
    controller.dispose();
  });

  it('releases controller ownership and partially rebuilt resources when restoration fails', () => {
    const gl = fakeGL();
    const platform = mockBrowser();
    const canvas = new Canvas(gl.value);
    // Capture the browser listener to exercise its error path synchronously.
    const listeners = new Map<string, EventListener>();
    canvas.addEventListener = (name: string, callback: EventListenerOrEventListenerObject | null) => {
      if (typeof callback === 'function') listeners.set(name, callback);
    };
    canvas.removeEventListener = (name: string) => { listeners.delete(name); };
    const controller = animateWebGL(canvas.asElement(), source());
    listeners.get('webglcontextlost')?.(new Event('webglcontextlost', { cancelable: true }));
    gl.failCompile();
    expect(() => listeners.get('webglcontextrestored')?.(new Event('webglcontextrestored'))).toThrow(/bad shader/);
    expect(listeners.size).toBe(0);
    expect(platform.callbacks.size).toBe(0);
    expect(platform.resizeCallbacks.size).toBe(0);
    expect(gl.count('createProgram')).toBe(3);
    expect(gl.count('deleteProgram')).toBe(1); // original lost programs were invalidated by GL
    expect(gl.count('deleteShader')).toBe(5);
    Object.assign(gl.value, { getShaderParameter: () => true });
    const replacement = animateWebGL(canvas.asElement(), source(), { autoplay: false });
    replacement.dispose();
    controller.dispose();
  });

  it('cleans up after setup failures and releases target ownership', () => {
    for (const failure of ['shader', 'uniform', 'framebuffer', 'marker']) {
      const gl = fakeGL();
      const platform = mockBrowser();
      const canvas = new Canvas(gl.value);
      if (failure === 'shader') gl.failCompile();
      if (failure === 'uniform') gl.failUniform();
      if (failure === 'framebuffer') gl.failFramebuffer();
      expect(() => animateWebGL(canvas.asElement(), source(), {
        autoplay: false,
        marker: failure === 'marker' ? { color: [1, -1, 0] } : {},
      })).toThrow();
      expect(gl.count('deleteProgram')).toBe(gl.count('createProgram'));
      expect(gl.count('deleteShader')).toBe(gl.count('createShader'));
      expect(gl.count('deleteTexture')).toBe(gl.count('createTexture'));
      expect(platform.resizeCallbacks.size).toBe(0);
      const event = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    const gl = fakeGL();
    const canvas = new Canvas(gl.value);
    const controller = animateWebGL(canvas.asElement(), source(), { autoplay: false });
    controller.dispose();
    const replacement = animateWebGL(canvas.asElement(), source(), { autoplay: false });
    replacement.dispose();
    expect(() => animateWebGL(new Canvas(null).asElement(), source())).toThrow(/WebGL/);
  });

  it('faults and releases resources when a later appearance callback fails', () => {
    const gl = fakeGL();
    const platform = mockClock();
    const controller = animateWebGL(new Canvas(gl.value).asElement(), source(), {
      marker: (frame) => {
        if (frame.elapsedSeconds > 0) throw new Error('appearance failed');
        return {};
      },
    });
    platform.fire(0);
    expect(() => platform.fire(10)).toThrow(/appearance failed/);
    expect(gl.count('deleteProgram')).toBe(2);
    expect(platform.callbacks.size).toBe(0);
    controller.dispose();
  });
});
