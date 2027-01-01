import assert from 'node:assert/strict';
import { test, expect } from '../fixtures';
import { webglControls } from './webgl.helpers';
import type { PixelSummary } from './webgl.helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.locator('#pause').click();
  await expect(page.locator('#pause')).toHaveText('Resume');
  await page.locator('#history-config > summary').click();
});

test('initial paint steps prefill a paused ribbon on mount and reset', async ({ page }) => {
  const { change, click, readout } = await webglControls(page);
  const initialSteps = page.getByRole('spinbutton', { name: 'Initial steps' });
  await expect(page.locator('#paint-initial-steps')).toBeHidden();
  await change('#motion', 'ellipse');
  await change('#parameter-controls [data-parameter="periodSeconds"]', 2);
  const seed = await change('#webgl-paint', true);
  await expect(initialSteps).toBeVisible();
  await expect(initialSteps).toHaveValue('0');
  assert.equal((await readout()).time, 0);

  const prefilled = await change('#paint-initial-steps', 30);
  assert.ok(prefilled.count > seed.count);
  const paused = await readout();
  assert.equal(paused.time, 0.25);
  assert.equal(paused.pause, 'Resume');

  for (const invalid of [-1, 1.5, '', 120001]) {
    await change('#paint-initial-steps', invalid);
    await expect(initialSteps).toHaveValue('30');
    await expect(initialSteps).toHaveAttribute('aria-invalid', 'true');
    await expect(initialSteps).toHaveAccessibleDescription(/initial steps must be a whole number/i);
    await expect(page.locator('#status')).toContainText('Initial steps must be a whole number');
    assert.deepEqual(await readout(), paused);
  }

  assert.equal((await click('#clear-drawing')).count, 0);
  assert.deepEqual(await readout(), paused);
  assert.equal((await click('#reset')).hash, prefilled.hash);
  assert.deepEqual(await readout(), paused);

  await page.locator('#tab-canvas').click();
  await expect(page.locator('#paint-initial-steps')).toBeHidden();
  await expect(page.locator('#history-config .field-error')).toHaveCount(0);
  await page.locator('#tab-webgl').click();
  await expect(initialSteps).toHaveValue('30');
  assert.deepEqual(await readout(), paused);
  await page.locator('#defaults').click();
  await expect(page.locator('#paint-initial-steps')).toBeHidden();
  await expect(page.locator('#paint-initial-steps')).toHaveValue('0');
});

test('initial paint steps honor both paint limit policies', async ({ page }) => {
  const { change, readout } = await webglControls(page);
  await change('#motion', 'ellipse');
  await change('#parameter-controls [data-parameter="periodSeconds"]', 2);
  await change('#webgl-paint', true);
  await change('#accumulation-length', 3);
  await change('#paint-limit-behavior', 'trim-oldest');
  const rolled = await change('#paint-initial-steps', 30);
  assert.equal((await readout()).time, 0.25);
  assert.ok(rolled.count > 0);
  await expect(page.locator('#status')).toContainText('Paint capacity reached');

  const capped = await page.evaluate(() => {
    // Remount from playing state before the next animation frame.
    document.querySelector<HTMLButtonElement>('#pause')!.click();
    const policy = document.querySelector<HTMLSelectElement>('#paint-limit-behavior')!;
    policy.value = 'pause';
    policy.dispatchEvent(new Event('change', { bubbles: true }));
    return window.demoWebGLPixels();
  });
  const stopped = await readout();
  assert.equal(stopped.time, 0.017);
  assert.equal(stopped.pause, 'Resume');
  assert.ok(capped.count > 0);
  assert.notEqual(capped.hash, rolled.hash);
  await expect(page.locator('#status')).toContainText('Paint limit reached');
  await expect(page.locator('#pause')).toBeDisabled();
  await expect(page.locator('#pause')).toHaveAccessibleDescription(/clear the drawing to resume/i);
  await page.locator('#reset').click();
  await expect(page.locator('#pause')).toBeDisabled();
  assert.deepEqual(await readout(), stopped);
  await page.locator('#clear-drawing').click();
  await expect(page.locator('#pause')).toBeEnabled();
  assert.deepEqual(await readout(), stopped);
});

test('paint retains deposited geometry through appearance and camera changes', async ({ page }) => {
  const { change: webglChange, click: webglClick, readout: webglReadout, animate: animateWebGLFor } = await webglControls(page);
  await webglChange('#motion', 'lissajous');
  await webglChange('#parameter-controls [data-parameter="periodSeconds"]', 4);
  await webglChange('#webgl-camera', 'front');
  await webglChange('#webgl-shape', 'circle');
  await webglChange('#webgl-lighting', false);
  await webglChange('#webgl-paint', true);
  assert.equal(await page.locator('#webgl-accumulate').isChecked(), false);
  await expect(page.locator('#webgl-trail')).not.toBeChecked();
  assert.equal(await page.locator('#accumulation-length').isDisabled(), false);
  const ribbonRaster = await animateWebGLFor(0.3);
  const ribbonTime = await webglReadout();
  const litRibbon = await webglChange('#webgl-lighting', true);
  assert.equal(litRibbon.count, ribbonRaster.count, 'Lighting preserves ribbon coverage and the size cue');
  assert.notEqual(litRibbon.hash, ribbonRaster.hash, 'Lighting shades the entire retained ribbon while paused');
  assert.deepEqual(await webglReadout(), ribbonTime, 'Lighting preserves motion time, size, depth, and pause');
  const flatRibbonAgain = await webglChange('#webgl-lighting', false);
  assert.equal(flatRibbonAgain.hash, ribbonRaster.hash, 'Switching back to flat restores the original painted base colors');
  const squareBrush = await webglChange('#webgl-shape', 'square');
  assert.equal(squareBrush.hash, ribbonRaster.hash, 'Paused shape changes leave deposited brush footprints unchanged');
  assert.equal((await webglReadout()).time, ribbonTime.time, 'Shape changes preserve the painting and motion time');
  const circleBrush = await webglChange('#webgl-shape', 'circle');
  assert.equal(circleBrush.hash, ribbonRaster.hash, 'Switching marker shape back leaves the same deposited paint');
  const obliqueRibbon = await webglChange('#webgl-camera', 'oblique');
  assert.ok(obliqueRibbon.count > 0, 'World-space ribbon redraws through an oblique camera');
  assert.notEqual(obliqueRibbon.hash, ribbonRaster.hash, 'Ribbon geometry rotates with the camera');
  assert.equal((await webglChange('#webgl-camera', 'front')).hash, ribbonRaster.hash, 'Returning to the original view restores the same ribbon');
  assert.equal((await webglReadout()).time, ribbonTime.time);
  await webglChange('#accumulation-length', 3);
  const cappedBrush = await page.evaluate(() => new Promise<PixelSummary>((resolvePaint, reject) => {
    const pause = document.querySelector<HTMLElement>('#pause')!;
    const observer = new MutationObserver(() => {
      if (pause.textContent !== 'Resume') return;
      observer.disconnect(); clearTimeout(timeout);
      resolvePaint(window.demoWebGLPixels());
    });
    const timeout = setTimeout(() => { observer.disconnect(); reject(new Error('Brush did not pause at its paint limit')); }, 5000);
    observer.observe(pause, { childList: true, subtree: true, characterData: true });
    pause.focus();
    pause.click();
  }));
  assert.ok(cappedBrush.count > 0, 'The example retains painted geometry when the budget fills');
  assert.match((await page.locator('#status').textContent())!, /Paint limit reached/);
  const stoppedBrush = await webglReadout();
  await expect(page.locator('#pause')).toBeDisabled();
  await expect(page.locator('#clear-drawing')).toBeFocused();
  assert.deepEqual(await webglReadout(), stoppedBrush, 'Full brush cannot resume and overwrite its beginning');
  await webglChange('#accumulation-length', 0);
  await expect(page.locator('#accumulation-length')).toHaveAccessibleDescription(/positive safe integer/);
  await webglChange('#paint-limit-behavior', 'trim-oldest');
  await expect(page.locator('#paint-limit-behavior')).toHaveAccessibleDescription(/policy change rejected/i);
  assert.equal(await page.locator('#paint-limit-behavior').inputValue(), 'pause', 'Failed remount restores the applied limit policy');
  assert.deepEqual(await webglReadout(), stoppedBrush, 'Invalid remount preserves the paused paint controller');
  await expect(page.locator('#pause')).toBeDisabled();
  assert.deepEqual(await webglReadout(), stoppedBrush, 'Failed trim switch keeps the full-paint resume guard');
  await webglChange('#accumulation-length', 3);
  assert.equal((await webglClick('#clear-drawing')).count, 0, 'Clear removes the completed brush painting');
  assert.doesNotMatch((await page.locator('#status').textContent())!, /Paint limit reached/);
  assert.equal(await page.locator('#paint-limit-behavior').isVisible(), true);
  assert.equal(await page.locator('#paint-limit-behavior').inputValue(), 'pause');
  await webglChange('#paint-limit-behavior', 'trim-oldest');
  await expect(page.locator('#paint-limit-behavior')).not.toHaveAttribute('aria-invalid', 'true');
  const rollingBrush = await animateWebGLFor(0.25);
  assert.ok(rollingBrush.count > 0, 'Trim mode retains the most recent painted surface');
  assert.ok((await webglReadout()).time > 0.1, 'Trim mode keeps advancing beyond its three-sample budget');
  assert.doesNotMatch((await page.locator('#status').textContent())!, /Paint limit reached/);
  const rollingTime = await webglReadout();
  await webglChange('#webgl-camera', 'oblique');
  assert.equal((await webglReadout()).time, rollingTime.time, 'Camera redraw does not age rolling paint');
  assert.equal((await webglChange('#webgl-camera', 'front')).hash, rollingBrush.hash, 'Camera round trip preserves rolling geometry');
  await animateWebGLFor(0.1);
  assert.ok((await webglReadout()).time > rollingTime.time, 'A full rolling brush can resume after a manual pause');
  await webglChange('#accumulation-length', 12000);
  await webglChange('#webgl-current', true);
  assert.equal(await page.locator('#paint-limit-behavior').isVisible(), false);

});
