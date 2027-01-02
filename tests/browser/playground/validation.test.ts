import { test, expect } from '../fixtures';

test('motion parameter validation describes the range and restores the committed value', async ({ page }) => {
  await page.goto('/');
  await page.locator('#tab-svg').click();
  await page.locator('#pause').click();
  await page.selectOption('#motion', 'helix');

  const phase = page.getByRole('spinbutton', { name: 'Initial phase' });
  const position = await page.locator('#svg-marker').getAttribute('transform');
  await phase.fill('1.1');
  await phase.press('Tab');
  await expect(phase).toHaveValue('');
  await expect(phase).toHaveAttribute('aria-invalid', 'true');
  await expect(phase).toHaveAccessibleDescription(/at least 0 and at most 1/);
  await expect(page.locator('#motion-config .field-error')).toBeVisible();
  await expect(page.locator('#svg-marker')).toHaveAttribute('transform', position!);

  await phase.fill('1');
  await phase.press('Tab');
  await expect(phase).toHaveValue('1');
  await expect(phase).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#motion-config .field-error')).toHaveCount(0);

  const turns = page.getByRole('spinbutton', { name: 'Turns' });
  await turns.fill('0');
  await turns.press('Tab');
  await expect(turns).toHaveValue('4');
  await expect(turns).toHaveAccessibleDescription(/nonzero/);
  await turns.fill('-4');
  await turns.press('Tab');
  await expect(turns).toHaveValue('-4');
  await expect(turns).not.toHaveAttribute('aria-invalid', 'true');

  await page.selectOption('#motion', 'ellipse');
  const radius = page.getByRole('spinbutton', { name: 'Horizontal radius' });
  const ellipsePosition = await page.locator('#svg-marker').getAttribute('transform');
  await radius.fill('1e308');
  await radius.press('Tab');
  await expect(radius).toHaveValue('1');
  await expect(radius).toHaveAccessibleDescription(/motion bounds must fit a finite view/i);
  await expect(page.locator('#svg-marker')).toHaveAttribute('transform', ellipsePosition!);
  await expect(page.locator('#pause')).toBeEnabled();
});

test('bounds and marker-scale pairs identify affected fields and clear after correction', async ({ page }) => {
  await page.goto('/');
  await page.locator('#tab-svg').click();
  await page.locator('#projection-config > summary').click();
  await page.locator('#marker-config > summary').click();
  await page.locator('#custom-bounds').check();

  const minX = page.locator('#min-x');
  const maxX = page.locator('#max-x');
  await minX.fill('');
  await minX.press('Tab');
  await expect(minX).toHaveAccessibleDescription(/custom bounds require all four numbers/i);
  await minX.fill(await maxX.inputValue());
  await minX.press('Tab');
  for (const bound of [minX, maxX]) {
    await expect(bound).toHaveAttribute('aria-invalid', 'true');
    await expect(bound).toHaveAccessibleDescription(/X minimum must be smaller/);
  }
  await expect(page.locator('#projection-config .field-error')).toHaveCount(1);
  expect((await minX.boundingBox())!.y).toBe((await maxX.boundingBox())!.y);
  await minX.fill('-2');
  await minX.press('Tab');
  for (const bound of [minX, maxX]) await expect(bound).not.toHaveAttribute('aria-invalid', 'true');

  await page.locator('#clamp-marker-scale').check();
  const minimum = page.locator('#min-marker-scale');
  const maximum = page.locator('#max-marker-scale');
  await minimum.fill('2');
  await minimum.press('Tab');
  for (const scale of [minimum, maximum]) {
    await expect(scale).toHaveAttribute('aria-invalid', 'true');
    await expect(scale).toHaveAccessibleDescription(/minimum marker scale must not exceed maximum marker scale/i);
  }
  await maximum.fill('3');
  await maximum.press('Tab');
  for (const scale of [minimum, maximum]) {
    await expect(scale).not.toHaveAttribute('aria-invalid', 'true');
    await expect(scale).toHaveAttribute('aria-describedby', 'marker-scale-note');
  }
  await expect(page.locator('.field-error')).toHaveCount(0);
});

test('planar trail validation keeps the sample limit editable and clears on correction', async ({ page }) => {
  await page.goto('/');
  await page.locator('#tab-canvas').click();
  await page.locator('#history-config > summary').click();
  await page.locator('#show-trail').check();
  const length = page.getByRole('spinbutton', { name: 'Tail length (samples)' });

  await length.fill('0');
  await length.press('Tab');
  await expect(length).toHaveValue('0');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await expect(length).toHaveAccessibleDescription(/positive safe integer/);
  await expect(page.locator('#history-config .field-error')).toBeVisible();
  await length.fill('32');
  await length.press('Tab');
  await expect(length).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#status')).toContainText('32 samples');
  await page.locator('#tab-webgl').click();
  await expect(page.locator('#webgl-trail')).toBeChecked();
  await expect(length).toHaveValue('32');
});

test('unavailable WebGL disables controller actions and Canvas restores playback', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: [options?: object]) {
      return type === 'webgl' ? null : getContext.call(this, type, ...args);
    } as typeof getContext;
  });
  await page.goto('/');

  await expect(page.locator('#playback-note')).toContainText('WebGL rendering context');
  for (const id of ['pause', 'reset', 'clear-drawing']) {
    await expect(page.locator(`#${id}`)).toBeDisabled();
    await expect(page.locator(`#${id}`)).toHaveAccessibleDescription(/playback is unavailable/i);
  }
  await expect(page.locator('#defaults')).toBeEnabled();

  await page.locator('#tab-canvas').click();
  await expect(page.locator('#playback-note')).toBeHidden();
  await expect(page.locator('#pause')).toBeEnabled();
  await expect(page.locator('#reset')).toBeEnabled();
  await page.locator('#pause').click();
  await expect(page.locator('#pause')).toHaveText('Resume');
});
