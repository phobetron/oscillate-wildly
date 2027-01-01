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
  await page.locator('#projection-config > summary').click();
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
  await page.locator('#projection-config > summary').click();
  await page.locator('#marker-config > summary').click();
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

test('every renderer spans the mobile viewport above inset settings in both themes', async ({ page }) => {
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
        const surface = (await stage.locator('.stage').boundingBox())!;
        expect([surface.x, surface.width]).toEqual([0, 320]);
        await expect(stage).toHaveCSS('border-radius', '0px');
        await expect(stage).toHaveCSS('border-width', '0px');
        expect(settingsBox!.x).toBeGreaterThan(0);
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

test('the preview follows the theme until a custom marker color is chosen', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const color = page.locator('#marker-color');
  await expect(color).toHaveValue('#c53246');
  await page.locator('#pause').click();
  await page.locator('#tab-canvas').click();
  await page.selectOption('#motion', 'ellipse');
  await page.locator('#history-config > summary').click();
  await page.locator('#show-path').check();
  const canvas = page.locator('#canvas-stage');
  const markerPixels = () => canvas.evaluate((element: HTMLCanvasElement) => {
    const { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 255) return Array.from(data.slice(i, i + 3));
    }
  });
  expect(await markerPixels()).toEqual([197, 50, 70]);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(color).toHaveValue('#ec5865');
  expect(await markerPixels()).toEqual([236, 88, 101]);
  await expect(page.locator('#pause')).toHaveText('Resume');

  await page.locator('#tab-dom').click();
  await expect(page.locator('#dom-marker')).toHaveCSS('background-color', 'rgb(236, 88, 101)');
  await page.locator('#tab-svg').click();
  const circle = page.locator('#svg-marker circle');
  await expect(circle).toHaveCSS('fill', 'rgb(236, 88, 101)');
  await color.evaluate((input: HTMLInputElement) => {
    input.value = '#008855';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(color).toHaveValue('#008855');
  await expect(circle).toHaveCSS('fill', 'rgb(0, 136, 85)');
  await expect(circle).toHaveCSS('stroke', 'rgb(0, 136, 85)');
  await page.locator('#defaults').click();
  await expect(color).toHaveValue('#c53246');
});

test('all preview surfaces use the neutral theme roles', async ({ page }) => {
  await page.goto('/');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectTheme(page, colorScheme);
    const muted = await page.getByRole('tablist').evaluate(element => getComputedStyle(element).backgroundColor);
    const card = await page.locator('#motion-config').evaluate(element => getComputedStyle(element).backgroundColor);
    for (const shell of await page.locator('.stage-shell').all()) {
      await expect(shell).toHaveCSS('background-color', muted);
      const stage = shell.locator('.stage');
      await expect(stage).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const image = await stage.evaluate(element => getComputedStyle(element).backgroundImage);
      const id = await stage.getAttribute('id');
      if (id === 'dom-stage') {
        expect(image).toContain(card);
        expect(image).toContain(muted);
      } else if (id === 'svg-stage') {
        expect(image).toBe('none');
      } else {
        const border = await shell.evaluate(element => getComputedStyle(element).borderTopColor);
        expect(image).toContain(border);
      }
    }
  }
});
