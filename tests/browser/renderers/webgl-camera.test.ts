import { test } from '../fixtures';
import type { Pose } from '../../../src/core';
import type { WebGLMarkerOptions } from '../../../src/webgl';
import { installWebGLHarness } from './webgl-fixture';

test.beforeEach(async ({ page }) => {
  await page.goto('/fixtures');
  await page.evaluate(installWebGLHarness);
});

test.afterEach(async ({ page }) => {
  await page.evaluate(() => window.webglHarness?.disposeAll());
});

test('camera projection selects coordinates and updates paused geometry', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture, check } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const red = [255, 0, 0, 255];
    const green = [0, 255, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    for (const nearFirst of [false, true]) {
      const near = { pose: { z: 2 }, marker: { color: [0, 1, 0] as const } };
      const far = { pose: { z: -2 } };
      const target = fixture(nearFirst ? [near, far] : [far, near], { camera });
      target.advance(1);
      target.pixel(50, 50, green, `3D camera occlusion with nearFirst=${nearFirst}`);
      target.dispose();
    }
    const projected = fixture([{ pose: { x: -0.5, y: -0.5 }, point: { x: 0.5, y: 0.5, z: 0 } }], {
      camera, position: ({ sample }) => sample.point!,
    });
    projected.pixel(75, 25, red, 'Camera projects selected 3D coordinates');
    projected.pixel(25, 25, blank, 'Position override leaves the original point transparent');
    projected.controller.setCamera({ ...camera, bounds: { minX: -2, maxX: 2, minY: -2, maxY: 2 } });
    projected.pixel(75, 25, blank, 'Camera update moves retained geometry out of its old projection');
    projected.pixel(62, 37, red, 'Camera update reprojects current frame');
    check(projected.controller.isPaused() && projected.resets === 0 && projected.sampledTime === 0, 'Camera update changed motion or pause');
    projected.controller.setCamera(undefined);
    projected.pixel(75, 75, red, 'Removing camera restores planar projection');
    projected.pixel(62, 37, blank, 'Removing camera reprojects retained geometry');
    projected.dispose();
  });
});

test('camera rotation reverses retained marker occlusion', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const red = [255, 0, 0, 255];
    const green = [0, 255, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    const rotatingDepth = fixture([
      { pose: { x: -0.5, z: 2 } },
      { pose: { x: -0.5, z: -2 }, marker: { color: [0, 1, 0] as const } },
    ], { camera });
    rotatingDepth.advance(1);
    rotatingDepth.pixel(25, 50, red, 'Near retained marker occludes the far marker');
    rotatingDepth.controller.setCamera({ ...camera, position: { x: 0, y: 0, z: -5 } });
    rotatingDepth.pixel(75, 50, green, 'Orbiting reverses occlusion using all retained world positions');
    rotatingDepth.pixel(25, 50, blank, 'Orbiting leaves no paint in the old projection');
    rotatingDepth.controller.setCamera(camera);
    rotatingDepth.pixel(25, 50, red, 'Returning to the camera restores the original occlusion');
    rotatingDepth.dispose();
  });
});

test('a camera callback projects the current and retained markers in one draw', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture, check } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const red = [255, 0, 0, 255];
    const green = [0, 255, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    const elapsed: number[] = [];
    const rotating = fixture([
      { pose: { x: -0.5 } },
      { pose: { x: -0.5, y: -0.5 }, marker: { color: [0, 1, 0] } },
    ], {
      camera(frame) {
        elapsed.push(frame.elapsedSeconds);
        camera.position.z = frame.elapsedSeconds === 0 ? 5 : -5;
        return camera;
      },
    });
    const clear = rotating.gl.clear.bind(rotating.gl);
    let clears = 0;
    rotating.gl.clear = (mask) => { clears += 1; clear(mask); };
    rotating.pixel(25, 50, red, 'The initial still frame uses the camera callback');
    rotating.advance(1);
    rotating.pixel(75, 50, red, 'The retained marker moves with the current camera');
    rotating.pixel(75, 75, green, 'The current marker uses the same camera');
    rotating.pixel(25, 50, blank, 'The old projection is cleared in the same frame');
    await Promise.resolve();
    check(elapsed.length === 2 && elapsed[0] === 0 && elapsed[1] === rotating.sampledTime, 'The camera callback runs once per render at the current motion time');
    check(clears === 1, 'The frame presents one scene without a follow-up camera redraw');
    rotating.controller.setCamera({ ...camera, position: { x: 0, y: 0, z: 5 } });
    rotating.pixel(25, 50, red, 'A fixed camera immediately replaces the callback');
    rotating.advance(1);
    rotating.controller.setCamera(undefined);
    rotating.advance(1);
    rotating.pixel(25, 25, green, 'Removing the fixed camera selects planar projection');
    check(elapsed.length === 2, 'The callback stays disabled after camera overrides');
  });
});

test('camera callback results are validated and captured for redraw and recovery', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture, lose, check, waitForResize } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const red = [255, 0, 0, 255];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    let calls = 0;
    const retained = fixture([{ pose: { x: -0.5 } }], {
      camera() { calls += 1; return camera; },
    });
    await waitForResize(retained.canvas);
    const initialCalls = calls;
    camera.position.z = 0;
    let error: unknown;
    try { retained.controller.setFraming({ fit: 'stretch' }); }
    catch (caught) { error = caught; }
    check(error instanceof RangeError && calls === initialCalls + 1, 'Each fresh camera result is validated before drawing');
    retained.pixel(25, 50, red, 'An invalid camera leaves the last frame intact');
    retained.controller.setLighting(false);
    retained.pixel(25, 50, red, 'Lighting redraw uses the captured camera');
    const restore = await lose(retained);
    retained.controller.setLighting(false);
    await restore();
    retained.pixel(25, 50, red, 'Context restoration uses the captured camera');
    check(calls === initialCalls + 1, 'Lighting redraw and context replay do not invoke the camera callback');
    const restoreAfterOverride = await lose(retained);
    retained.canvas.width = 0;
    retained.controller.setCamera({ ...camera, position: { x: 0, y: 0, z: -5 } });
    retained.canvas.width = 100;
    await restoreAfterOverride();
    retained.pixel(75, 50, red, 'A fixed camera selected while unavailable takes effect on recovery');
    check(calls === initialCalls + 1, 'The camera override remains active after recovery');
  });
});

test('bounded marker history keeps sampled styles across camera rotation', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const green = [0, 255, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    const styledSamples: {
      pose: Partial<Pose>;
      marker: {
        radius: number;
        shape?: WebGLMarkerOptions["shape"];
        color?: WebGLMarkerOptions["color"];
      };
    }[] = [
      { pose: { x: -0.5 }, marker: { radius: 5 } },
      { pose: { x: 0 }, marker: { radius: 10, shape: 'square', color: [0, 1, 0] as const } },
      { pose: { x: 0.5 }, marker: { radius: 5, color: [0, 0, 1] as const } },
      { pose: { x: -0.5 }, marker: { radius: 5, color: [1, 1, 0] as const } },
    ];
    const bounded = fixture(styledSamples, { camera, accumulate: { maxSamples: 3 } });
    bounded.advance(1);
    bounded.advance(2);
    bounded.advance(3);
    // Changing the latest appearance at the same time replaces its wrapped
    // slot. Earlier shapes/colors must remain the captured values.
    styledSamples[3].marker.radius = 2;
    styledSamples[3].marker.shape = 'square';
    styledSamples[3].marker.color = [1, 0, 1];
    bounded.controller.setCamera({ ...camera, position: { x: 0, y: 0, z: -5 } });
    bounded.pixel(75, 50, [255, 0, 255, 255], 'Same-time replacement updates the latest wrapped slot');
    bounded.pixel(78, 50, blank, 'Replacement removes the old larger marker footprint');
    bounded.pixel(58, 58, green, 'Earlier square keeps its sampled shape and color');
    bounded.pixel(25, 50, [0, 0, 255, 255], 'Earlier circle keeps its sampled color');
    bounded.pixel(29, 54, blank, 'Earlier circle retains discarded corners');
    bounded.dispose();
  });
});

test('expired marker geometry cannot reappear after camera rotation', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const red = [255, 0, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    const expired = fixture([{ pose: { x: -0.5 } }, { pose: { x: 0 } }, { pose: { x: 0.5 } }], {
      camera, accumulate: { maxSamples: 2 },
    });
    expired.advance(1);
    expired.advance(2);
    expired.pixel(25, 50, blank, 'Oldest geometry expires at the sample cap');
    expired.controller.setCamera({ ...camera, position: { x: 0, y: 0, z: -5 } });
    expired.pixel(75, 50, blank, 'Expired geometry cannot reappear after camera rotation');
    expired.pixel(25, 50, red, 'Latest geometry rotates after buffer wrap');
    expired.dispose();
  });
});

test('camera changes reveal retained geometry previously clipped', async ({ page }) => {
  await page.evaluate(async () => {
    const { fixture } = window.webglHarness;
    const bounds = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const red = [255, 0, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = { position: { x: 0, y: 0, z: 5 }, bounds, near: 1, far: 9 };
    const retainedClip = fixture([{ pose: { x: -0.5, z: 4.5 } }, { pose: { x: 0.5 } }], { camera });
    retainedClip.advance(1);
    retainedClip.pixel(25, 50, blank, 'Near-clipped samples are initially hidden');
    retainedClip.controller.setCamera({ ...camera, position: { x: 0, y: 0, z: 6 }, far: 10 });
    retainedClip.pixel(25, 50, red, 'Clipped retained geometry becomes visible in a new camera');
    retainedClip.dispose();
  });
});

test('switching between planar X/Z and camera X/Y reprojects every helix deposit', async ({ page }) => {
  await page.evaluate(() => {
    const { fixture, createHelixMotion } = window.webglHarness;
    const red = [255, 0, 0, 255];
    const blank = [0, 0, 0, 0];
    const camera = {
      position: { x: 0, y: 0, z: 5 }, near: 1, far: 9,
      bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
    };
    const motion = createHelixMotion({ phase: 0.125, turns: 1, periodSeconds: 0.2 });
    const target = fixture([], { markerScale: { strength: 0 } }, motion);
    target.controller.resume();
    target.step(0);
    target.step(50);
    target.controller.pause();
    // Two samples at phases 1/8 and 3/8 share Y and have distinct Z.
    target.pixel(85, 12, red, 'First deposit uses Z for planar screen Y');
    target.pixel(15, 37, red, 'Second deposit uses Z for planar screen Y');
    target.controller.setCamera(camera);
    target.pixel(85, 15, red, 'Initial deposit retained the radial Y coordinate');
    target.pixel(15, 15, red, 'Latest deposit uses the same camera projection');
    target.pixel(85, 38, blank, 'No stale deposit with Z substituted for model Y');
    target.controller.setCamera(undefined);
    target.pixel(85, 12, red, 'Restored planar projection uses the first Z');
    target.pixel(15, 37, red, 'Restored planar projection uses the last Z');
  });
});

test('camera sizing follows the mapped brush point and can be disabled independently of Z', async ({ page }) => {
  await page.evaluate(() => {
    const { fixture } = window.webglHarness;
    const camera = {
      position: { x: 0, y: 0, z: 5 }, near: 1, far: 9,
      bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
    };
    const red = [255, 0, 0, 255];
    const blank = [0, 0, 0, 0];
    for (const z of [-1, 1]) {
      const brush = fixture([{ pose: { z: -z }, point: { x: 0, y: 0, z } }], {
        camera, position: ({ sample }) => sample.point!, accumulate: false, paint: true,
      });
      // With a 10 px brush, the near and far footprints have radii of 15 and 5 px.
      brush.pixel(57, 50, z === 1 ? red : blank, 'The mapped point controls brush size');
      brush.pixel(62, 50, z === 1 ? red : blank, 'The near brush grows beyond its base radius');
      brush.controller.setMarkerScale(false);
      brush.pixel(57, 50, z === 1 ? red : blank, 'Existing paint retains the sampled brush size');
      brush.controller.reset();
      brush.pixel(57, 50, red, 'Constant size restores the base footprint');
      brush.pixel(62, 50, blank, 'Constant size disables enlargement');
      brush.dispose();
    }
  });
});
