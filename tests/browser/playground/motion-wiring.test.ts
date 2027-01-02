import assert from 'node:assert/strict';
import { test, expect } from '../fixtures';
import { webglControls } from './webgl.helpers';
import type { PixelSummary } from './webgl.helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.click('#pause');
  await expect(page.locator('#pause')).toHaveText('Resume');
});

for (const direction of ['forward', 'reverse']) {
  test(`Helix ${direction} playback progresses along the Z axis`, async ({ page }) => {
    const { change, animate } = await webglControls(page);
    await change('#webgl-camera', 'front');
    await page.getByRole('combobox', { name: 'Direction', exact: true }).selectOption(direction);
    const first = await animate(0.4);
    const second = await animate(0.4);
    assert.ok(first.center && second.center, `${direction} paints its front view`);
    const delta = second.center[1] - first.center[1];
    // readPixels uses bottom-to-top rows, opposite CSS screen Y.
    assert.ok(direction === 'reverse' ? delta > 1 : delta < -1, `${direction} front view progresses in the selected screen direction`);
  });
}

test('Helix signed turns mirror the rendered depth size cue at the same axial position', async ({ page }) => {
  const { change, readout } = await webglControls(page);
  await change('#webgl-camera', 'front');
  const positive = await change('#parameter-phase', 0.0625);
  const positiveSize = (await readout()).size;
  const negative = await change('#parameter-turns', -4);
  const negativeSize = (await readout()).size;
  assert.ok(positive.center && negative.center, 'Both windings render a marker');
  assert.ok(Math.abs(positive.center[1] - negative.center[1]) < 1, 'Reversing the winding preserves the axial position');
  assert.ok(positiveSize - negativeSize > 0.6, 'Reversing the winding mirrors the depth cue');
});

test('Ellipse inclination tilts the XYZ view and supplies a planar size cue', async ({ page }) => {
  const { change, readout } = await webglControls(page);
  await change('#motion', 'ellipse');
  await expect(page.locator('#motion optgroup[label="True 3D"] option[value="ellipse"]')).toHaveCount(1);
  await expect(page.locator('#webgl-view')).toHaveValue('spatial');
  await expect(page.locator('#webgl-lighting')).toBeEnabled();
  const inclination = page.getByRole('spinbutton', { name: 'Inclination (degrees)' });
  await expect(inclination).toHaveValue('0');

  const level = await change('#webgl-camera', 'front');
  const levelReadout = await readout();
  assert.equal(levelReadout.size, 1);
  const inclined = await change('#parameter-inclinationDegrees', 60);
  const near = await readout();
  assert.equal(near.time, 0);
  assert.equal(near.pause, 'Resume');
  assert.ok(near.depth < levelReadout.depth, 'Positive Z is nearer from the front');
  assert.ok(near.size > levelReadout.size, 'The near marker grows in camera space');

  const opposite = await change('#parameter-phase', 0.5);
  const far = await readout();
  assert.ok(far.depth > levelReadout.depth, 'The opposite end of the ellipse has negative Z');
  assert.ok(far.size < levelReadout.size, 'The far marker shrinks in camera space');
  assert.ok(level.center && inclined.center && opposite.center);
  const midY = (inclined.center[1] + opposite.center[1]) / 2;
  assert.ok(inclined.center[1] > midY, 'The front camera keeps positive Y up');
  assert.ok(Math.abs((inclined.center[1] - midY) / (level.center[1] - midY) - 0.5) < 0.03,
    'A 60-degree inclination halves the front-view height');

  const stage = page.locator('#webgl-stage');
  await stage.press('ArrowUp');
  await expect(page.locator('#webgl-camera')).toHaveValue('custom');
  const orbited = await readout();
  assert.notEqual(orbited.depth, far.depth, 'Orbit changes view depth at the same phase');
  assert.notEqual(orbited.size, far.size, 'Orbit recalculates marker size for the camera direction');
  assert.equal(orbited.time, far.time);
  assert.equal(orbited.pause, 'Resume');
  assert.equal((await change('#webgl-camera', 'front')).hash, opposite.hash);

  await change('#webgl-view', 'planar');
  assert.deepEqual(await readout(), { time: far.time, size: 0.57, depth: 0.5, pause: 'Resume' });
  await expect(page.locator('#webgl-camera')).toBeDisabled();
  await expect(page.locator('#webgl-lighting')).toBeDisabled();
  await expect(stage).not.toHaveAttribute('data-orbit-enabled');

  await change('#webgl-view', 'spatial');
  await change('#parameter-radiusX', 12);
  await change('#parameter-radiusY', 8);
  const edgeOnFar = await change('#parameter-inclinationDegrees', 90);
  const edgeOnNear = await change('#parameter-phase', 0);
  assert.ok(edgeOnFar.center && edgeOnNear.center, 'Both endpoints render at large radii');
  assert.ok(Math.abs(edgeOnNear.center[1] - edgeOnFar.center[1]) < 1, 'An edge-on ellipse projects its endpoints to the same height');
  const edgeOnReadout = await readout();
  await inclination.fill('');
  await inclination.press('Tab');
  await expect(inclination).toHaveValue('90');
  await expect(inclination).toHaveAccessibleDescription(/enter a finite number/i);
  assert.deepEqual(await readout(), edgeOnReadout, 'Rejected input preserves the paused ellipse');

  await change('#webgl-view', 'planar');
  // The untilted planar diameter fits in a finite span while the larger
  // camera bounds would overflow.
  await change('#parameter-radiusY', '8e307');
  const planarEdge = await readout();
  await change('#webgl-view', 'spatial');
  await expect(page.locator('#webgl-view')).toHaveValue('planar');
  await expect(page.locator('#webgl-view')).toHaveAccessibleDescription(/ellipse radii must fit a finite camera view/i);
  assert.deepEqual(await readout(), planarEdge, 'Rejected camera keeps the paused planar view');
});

for (const [motion, label] of [['rose', 'Rose'], ['vander-pol', 'Van der Pol']] as const) {
  test(`${label} inclination changes projection and size in spatial and planar views`, async ({ page }) => {
    const { change, readout } = await webglControls(page);
    await change('#motion', motion);
    await expect(page.locator(`#motion optgroup[label="True 3D"] option[value="${motion}"]`)).toHaveCount(1);
    await expect(page.locator('#webgl-view')).toHaveValue('spatial');
    await expect(page.locator('#webgl-lighting')).toBeEnabled();
    await expect(page.locator('#depth-strength')).toBeEnabled();
    const inclination = page.getByRole('spinbutton', { name: 'Inclination (degrees)' });
    await expect(inclination).toHaveValue('0');
    if (motion === 'rose') await change('#parameter-phase', 0.05);

    const level = await change('#webgl-camera', 'front');
    const levelFrame = await readout();
    const tilted = await change('#parameter-inclinationDegrees', 60);
    const tiltedFrame = await readout();
    assert.ok(tiltedFrame.depth < levelFrame.depth && tiltedFrame.size > levelFrame.size,
      'Tilting positive Y toward the camera makes the paused marker nearer and larger');
    assert.ok(level.center && tilted.center);
    const stage = page.locator('#webgl-stage');
    const middleY = await stage.evaluate((canvas: HTMLCanvasElement) => (canvas.height - 1) / 2);
    assert.ok(Math.abs((tilted.center[1] - middleY) / (level.center[1] - middleY) - 0.5) < 0.05,
      'Tilting 60 degrees halves the projected height relative to the camera target');

    await stage.press('ArrowDown');
    await expect(page.locator('#webgl-camera')).toHaveValue('custom');
    assert.notEqual((await readout()).depth, tiltedFrame.depth);
    assert.equal((await readout()).time, tiltedFrame.time);
    assert.equal((await change('#webgl-camera', 'front')).hash, tilted.hash);

    await change('#webgl-view', 'planar');
    await expect(stage).not.toHaveAttribute('data-orbit-enabled');
    const planar = await readout();
    assert.equal(planar.time, tiltedFrame.time);
    assert.equal(planar.depth, 0.5);
    assert.ok(planar.size > 1, 'Positive model Z increases planar size');
    await change('#depth-strength', 0);
    assert.equal((await readout()).size, 1);
    await change('#depth-strength', 1);
    await change('#parameter-inclinationDegrees', -60);
    const inverted = await readout();
    assert.ok(inverted.size < 1, 'Negative model Z decreases planar size');
    assert.equal(inverted.pause, 'Resume');
    await inclination.fill('');
    await inclination.press('Tab');
    await expect(inclination).toHaveValue('-60');
    await expect(inclination).toHaveAccessibleDescription(/enter a finite number/i);
    assert.deepEqual(await readout(), inverted);
  });
}

test('spatial size follows the camera for Lissajous, Lorenz, and the Duffing cylinder', async ({ page }) => {
  const { change, readout } = await webglControls(page);
  for (const motion of ['lissajous', 'lorenz', 'duffing']) {
    await change('#motion', motion);
    const front = await change('#webgl-camera', 'front');
    const frontFrame = await readout();
    const oblique = await change('#webgl-camera', 'oblique');
    const obliqueFrame = await readout();
    assert.ok(front.count > 0 && oblique.count > 0, `${motion} paints its paused seed from both angles`);
    assert.ok([frontFrame.size, obliqueFrame.size].every((size) => size >= 0.5 && size <= 1.5));
    assert.notEqual(obliqueFrame.size, frontFrame.size, `${motion} sizes the same point relative to the camera`);
    assert.notEqual(oblique.count, front.count, `${motion} applies its scale to the pixels`);
    assert.equal(obliqueFrame.time, frontFrame.time);
    assert.equal(obliqueFrame.pause, 'Resume');
    if (motion === 'duffing') {
      await change('#flat-marker-scale', true);
      assert.deepEqual(await readout(), { ...obliqueFrame, size: 1 });
    }
  }
});

test('Duffing cylindrical projection remains continuous across forcing phase wrap', async ({ page }) => {
  const { change: webglChange, readout: webglReadout } = await webglControls(page);
  const bitmapWidth = await page.locator('#webgl-stage').evaluate((canvas: HTMLCanvasElement) => canvas.width);
  await webglChange('#motion', 'duffing');
  await webglChange('#webgl-view', 'spatial');
  await webglChange('#webgl-camera', 'front');

  await webglChange('#webgl-current', true);
  await webglChange('#parameter-controls [data-parameter="angularFrequency"]', 10);
  await webglChange('#parameter-controls [data-parameter="timeScale"]', 2.4);
  assert.equal((await webglReadout()).time, 0);
  assert.equal((await webglReadout()).pause, 'Resume');
  await page.locator('#webgl-stage').scrollIntoViewIfNeeded();
  const phaseFrames = await page.evaluate(() => new Promise<(PixelSummary & { time: number })[]>((resolveFrames, reject) => {
    const output = document.querySelector<HTMLElement>('#webgl-time')!;
    const frames: (PixelSummary & { time: number })[] = [];
    const observer = new MutationObserver(() => {
      const time = Number(output.textContent);
      try {
        frames.push({ time, ...window.demoWebGLPixels() });
        if (time < 0.36) return;
        observer.disconnect();
        clearTimeout(timeout);
        document.querySelector<HTMLElement>('#pause')!.click();
        resolveFrames(frames);
      } catch (error) {
        observer.disconnect();
        clearTimeout(timeout);
        document.querySelector<HTMLElement>('#pause')!.click();
        reject(error);
      }
    });
    const timeout = setTimeout(() => {
      observer.disconnect();
      document.querySelector<HTMLElement>('#pause')!.click();
      reject(new Error('Duffing example did not advance across its forcing phase wrap'));
    }, 5000);
    observer.observe(output, { childList: true, characterData: true, subtree: true });
    document.querySelector<HTMLElement>('#pause')!.click();
  }));
  const wrapTime = 2 * Math.PI / (10 * 2.4);
  const afterWrapIndex = phaseFrames.findIndex((frame) => frame.time >= wrapTime);
  assert.ok(afterWrapIndex > 0, 'Duffing renders samples before and after one complete forcing cycle');
  const beforeWrap = phaseFrames[afterWrapIndex - 1];
  const afterWrap = phaseFrames[afterWrapIndex];
  assert.ok(beforeWrap.count > 0 && afterWrap.count > 0, 'Duffing marker remains visible across the forcing phase wrap');
  const wrapDistance = Math.hypot(afterWrap.center![0] - beforeWrap.center![0], afterWrap.center![1] - beforeWrap.center![1]);
  const phaseStep = (afterWrap.time - beforeWrap.time) * 10 * 2.4;
  assert.ok(wrapDistance / bitmapWidth < 0.4 * phaseStep + 0.01, 'Duffing cylindrical view moves continuously across the forcing phase wrap');
  assert.equal((await webglReadout()).pause, 'Resume');
});
