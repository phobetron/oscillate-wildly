import type { Response } from 'playwright/test';
import { expect, test } from './fixtures';

test('the playground loads its assets and runs under the GitHub Pages project path', async ({ page, baseURL }) => {
  const playgroundUrl = new URL('/oscillate-wildly/', baseURL).href;
  const assets: Response[] = [];
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (type === 'script' || type === 'stylesheet') assets.push(response);
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(playgroundUrl);

  await expect(page.locator('body')).toHaveCSS('color', 'rgb(40, 40, 40)');
  await page.getByRole('tab', { name: 'Canvas 2D', exact: true }).click();
  await expect(page.getByRole('tabpanel', { name: 'Canvas 2D', exact: true })).toBeVisible();

  for (const type of ['script', 'stylesheet']) {
    expect(assets.some((asset) => asset.request().resourceType() === type), `Loaded a ${type}`).toBe(true);
  }
  for (const asset of assets) {
    expect(asset.url().startsWith(playgroundUrl), `Asset URL under ${playgroundUrl}: ${asset.url()}`).toBe(true);
    expect(asset.ok(), asset.url()).toBe(true);
  }
  const icon = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href);
  expect(icon.startsWith(playgroundUrl), `Favicon URL under ${playgroundUrl}: ${icon}`).toBe(true);
  const favicon = await page.request.get(icon);
  expect(favicon.ok(), icon).toBe(true);
  expect(favicon.headers()['content-type']).toBe('image/svg+xml');
});

for (const mount of ['/', '/oscillate-wildly/']) {
  test(`documentation navigation and theme work at ${mount} on a narrow screen`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(mount);

    await page.getByRole('button', { name: 'Primary navigation' }).click();
    await expect(page.getByRole('link', { name: 'Playground', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: 'Documentation', exact: true }).click();
    await expect(page).toHaveURL(`${mount}docs/`);
    await expect(page.getByRole('heading', { name: 'Documentation', level: 1 })).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(40, 40, 40)');
    await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(230, 230, 230)');

    await page.getByRole('link', { name: 'Quickstart', exact: true }).click();
    await expect(page).toHaveURL(`${mount}docs/quickstart.html`);
    await expect(page.getByRole('heading', { name: 'Runnable quickstart', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch to light mode', exact: true })).toBeEnabled();
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(230, 230, 230)');
    const { scrollWidth, clientWidth } = await page.locator('html').evaluate((root) => ({
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

    await page.getByRole('button', { name: 'Primary navigation' }).click();
    await page.getByRole('link', { name: 'Playground', exact: true }).click();
    await expect(page).toHaveURL(mount);
    await expect(page.getByRole('tablist', { name: 'Renderer' })).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(230, 230, 230)');
  });
}

test('mobile guides open from the sidebar and code can wrap without widening the page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/docs/');
  const toggle = page.getByRole('button', { name: 'Toggle Sidebar' });
  const guides = page.getByRole('dialog', { name: 'Documentation guides' });
  const close = guides.getByRole('button', { name: 'Close', exact: true });

  await toggle.press('Enter');
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(guides).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(guides).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await close.click();
  await expect(guides).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await guides.getByRole('link', { name: 'Quickstart' }).click();
  await toggle.click();
  await guides.getByRole('link', { name: 'Add the files' }).click();
  await expect(page).toHaveURL('/docs/quickstart.html#add-the-files');
  await expect(guides).toBeHidden();

  const example = page.locator('.code-block').filter({ hasText: 'defineConfig' });
  const code = example.locator('pre');
  const wrap = example.getByRole('checkbox', { name: 'Wrap' });
  await wrap.check();
  await expect(code).toHaveCSS('white-space', 'pre-wrap');
  expect(await code.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('a cached playground can resume its paused animation', async ({ page }) => {
  await page.goto('/oscillate-wildly/');
  await page.getByRole('tab', { name: 'DOM', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();

  // Playwright disables Chromium's back-forward cache by default.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeunload'));
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });

  await expect(page.getByRole('tabpanel', { name: 'DOM', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
});

test.describe('static documentation', () => {
  test.use({ javaScriptEnabled: false });

  test('a cross-page link opens its section without client rendering', async ({ page }) => {
    await page.goto('/oscillate-wildly/docs/quickstart.html');
    await page.getByRole('link', { name: 'HTML marker example' }).click();
    await expect(page).toHaveURL('/oscillate-wildly/docs/overview.html#animate-a-dom-marker-with-an-adapter');
    await expect(page.locator('h3:target')).toHaveText('Animate a DOM marker with an adapter');
  });
});
