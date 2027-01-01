import type { Response } from 'playwright/test';
import { expect, test } from './fixtures';

test('the playground loads its assets and runs under the GitHub Pages project path', async ({ page, baseURL }) => {
  const demoUrl = new URL('/oscillate-wildly/', baseURL).href;
  const assets: Response[] = [];
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (type === 'script' || type === 'stylesheet') assets.push(response);
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(demoUrl);

  await expect(page.locator('body')).toHaveCSS('color', 'rgb(40, 40, 40)');
  await page.getByRole('tab', { name: 'Canvas 2D', exact: true }).click();
  await expect(page.getByRole('tabpanel', { name: 'Canvas 2D', exact: true })).toBeVisible();

  for (const type of ['script', 'stylesheet']) {
    expect(assets.some((asset) => asset.request().resourceType() === type), `Loaded a ${type}`).toBe(true);
  }
  for (const asset of assets) {
    expect(asset.url().startsWith(demoUrl), `Asset URL under ${demoUrl}: ${asset.url()}`).toBe(true);
    expect(asset.ok(), asset.url()).toBe(true);
  }
  const icon = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href);
  expect(icon.startsWith(demoUrl), `Favicon URL under ${demoUrl}: ${icon}`).toBe(true);
  const favicon = await page.request.get(icon);
  expect(favicon.ok(), icon).toBe(true);
  expect(favicon.headers()['content-type']).toBe('image/svg+xml');
});
