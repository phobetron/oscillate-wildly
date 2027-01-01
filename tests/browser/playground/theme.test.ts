import type { Page } from 'playwright/test';
import { test, expect } from '../fixtures';

const themes = {
  light: { background: '#ffffff', foreground: 'rgb(40, 40, 40)', ring: '#c53246', ringColor: 'rgb(197, 50, 70)' },
  dark: { background: '#0a0a0a', foreground: 'rgb(230, 230, 230)', ring: '#ec5865', ringColor: 'rgb(236, 88, 101)' },
} as const;

async function expectTheme(page: Page, theme: keyof typeof themes) {
  const { background, foreground, ring } = themes[theme];
  const root = page.locator('html');
  if (theme === 'dark') await expect(root).toHaveClass(/\bdark\b/);
  else await expect(root).not.toHaveClass(/\bdark\b/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', background);
  await expect(page.locator('body')).toHaveCSS('color', foreground);
  await expect.poll(() => root.evaluate((element) => getComputedStyle(element).getPropertyValue('--ring').trim())).toBe(ring);
  const target = theme === 'dark' ? 'light' : 'dark';
  const toggle = page.getByRole('button', { name: `Switch to ${target} mode`, exact: true });
  await expect(toggle).toBeVisible();
  await expect(toggle).toBeEnabled();
  return toggle;
}

test('theme follows live system changes until an explicit choice, then survives reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expectTheme(page, 'dark');

  await page.emulateMedia({ colorScheme: 'light' });
  await expectTheme(page, 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectTheme(page, 'dark');

  await page.getByRole('tab', { name: 'Canvas 2D' }).click();
  await page.selectOption('#motion', 'ellipse');
  await page.selectOption('#fit', 'cover');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  const toggle = page.getByRole('button', { name: 'Switch to light mode', exact: true });
  await page.getByRole('link', { name: 'GitHub' }).press('Tab');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveCSS('outline-style', 'solid');
  await expect(toggle).toHaveCSS('outline-color', themes.dark.ringColor);
  await expect(toggle).toHaveCSS('outline-width', '3px');
  await expect(toggle).toHaveCSS('outline-offset', '3px');
  await toggle.press('Space');
  const lightToggle = await expectTheme(page, 'light');
  await expect(lightToggle).toBeFocused();
  await expect(lightToggle).toHaveCSS('outline-color', themes.light.ringColor);
  await expect(page.getByRole('tab', { name: 'Canvas 2D', selected: true })).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: 'Canvas 2D' })).toBeVisible();
  await expect(page.locator('#motion')).toHaveValue('ellipse');
  await expect(page.locator('#fit')).toHaveValue('cover');
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();

  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await expectTheme(page, 'light');
  await page.reload();
  await expectTheme(page, 'light');
});

test('a blocked preference store leaves the toggle usable for the current page', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage blocked', 'SecurityError'); },
    });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const toggle = await expectTheme(page, 'light');
  await toggle.click();
  await expectTheme(page, 'dark');
  await page.reload();
  await expectTheme(page, 'light');
});

test('range labels, disabled bounds and invalid inputs remain clear in both themes', async ({ page }) => {
  await page.goto('/');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectTheme(page, colorScheme);
    for (const name of ['Zoom', 'Horizontal position', 'Vertical position', 'Marker radius']) {
      await expect(page.getByRole('slider', { name, exact: true })).toBeEnabled();
    }
    await expect(page.locator('#min-x')).toHaveCSS('cursor', 'not-allowed');
    const depth = page.getByRole('spinbutton', { name: 'Depth strength' });
    await depth.fill('-1');
    await depth.press('Tab');
    await expect(depth).toHaveCSS('outline-width', '3px');
    await depth.fill('1');
    await depth.press('Tab');
    await expect(depth).toHaveCSS('outline-style', 'none');
  }
});

test('every renderer fits at 320px with its stage above settings in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');

  for (const theme of ['light', 'dark'] as const) {
    const toggle = await expectTheme(page, theme);
    for (const renderer of ['WebGL', 'Canvas 2D', 'DOM', 'SVG']) {
      await test.step(`${theme} theme, ${renderer} renderer`, async () => {
        await page.getByRole('tab', { name: renderer, exact: true }).click();
        const panel = page.getByRole('tabpanel', { name: renderer, exact: true });
        const stage = panel.locator('.stage-shell');
        const settings = panel.locator('#library-settings');
        await expect(stage).toBeVisible();
        await expect(settings).toBeVisible();
        const stageBox = await stage.boundingBox();
        const settingsBox = await settings.boundingBox();
        expect(stageBox!.y + stageBox!.height).toBeLessThanOrEqual(settingsBox!.y);
        const { scrollWidth, clientWidth } = await page.locator('html').evaluate((root) => ({
          scrollWidth: root.scrollWidth,
          clientWidth: root.clientWidth,
        }));
        expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
      });
    }
    if (theme === 'light') await toggle.click();
  }
});
