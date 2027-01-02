import { expect, test } from '../fixtures';

test('standalone playback advances without a target and honors reduced motion and disposal', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/fixtures');
  await page.evaluate(async () => {
    const { animate, createHelixMotion } = await import('/lib/index.js' as string) as typeof import('../../../src');
    const motion = createHelixMotion({ length: 8, periodSeconds: 8, direction: 'reverse' });
    const output = document.createElement('output');
    document.body.append(output);
    // The animation itself has no element to measure, observe, or project.
    const controller = animate(motion, (point, timing) => {
      if (Math.abs(point.z - (8 - timing.elapsedSeconds)) > 1e-8) throw Error('Wrong model coordinates');
      if (timing.elapsedSeconds === 0) output.value = 'initial';
      else if (timing.deltaSeconds > 0) output.value = 'playing';
    }, { fps: 24 });
    if (!controller.isPaused()) throw Error('Playback ignored reduced motion');
    document.addEventListener('stop-playback', () => {
      controller.dispose();
      controller.reset();
      output.value = 'disposed';
    }, { once: true });
  });
  const output = page.locator('output');
  await expect(output).toHaveText('initial');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(output).toHaveText('playing');
  await page.evaluate(() => {
    document.dispatchEvent(new Event('stop-playback'));
    return new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(output).toHaveText('disposed');
});
