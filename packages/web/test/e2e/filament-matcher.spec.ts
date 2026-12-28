import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// opened from disk, as a double-click does
const page3 = pathToFileURL(fileURLToPath(new URL('../../../../tools/filament-matcher.html', import.meta.url))).href;
test.setTimeout(15_000);
const model = () => ({ name: 'heart.3mf', mimeType: 'model/3mf', buffer: Buffer.from(zipSync({ 'Metadata/project_settings.config': strToU8(JSON.stringify({ filament_colour: ['#C12E1F', '#000000'] })) })) });
const row = (page: Page, id: string) => page.locator(`[data-id="${id}"]`);

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) errors.push(`went online: ${r.url()}`); });
  await page.goto(page3);
  (page as unknown as { errors: string[] }).errors = errors;
});
test.afterEach(({ page }) => expect((page as unknown as { errors: string[] }).errors).toEqual([]));

test('matches a 3MF, and counting a spool turns "to buy" into "have"', async ({ page }) => {
  await page.locator('#file').setInputFiles(model());
  const red = page.locator('[data-color="#c12e1f"]');
  await expect(red.locator('.item')).toHaveCount(3);
  await expect(red.locator('.item').first()).toContainText('PLA Basic Red');
  await expect(red.locator('.item').first()).toContainText('same color');
  await expect(page.locator('#summary')).toContainText('To buy (2)');
  await red.locator('.item').first().getByRole('button', { name: '+ Have it: PLA Basic Red' }).click();
  await expect(page.locator('#summary')).toContainText('have 1');
  await expect(page.locator('#summary')).toContainText('To buy (1)');
  await red.getByRole('radio').nth(1).check();
  await expect(page.locator('#summary')).toContainText('To buy (2)');
});

test('reads a dropped-in picture and typed colors', async ({ page }) => {
  await page.locator('#file').setInputFiles({ name: 'potion.png', mimeType: 'image/png', buffer: readFileSync(new URL('../../../../examples/potion.png', import.meta.url)) });
  expect(await page.locator('[data-color]').count()).toBeGreaterThan(2);
  await page.locator('#typed').fill('0a2989');
  await page.getByRole('button', { name: 'Add color' }).click();
  await expect(page.locator('[data-color="#0a2989"] .item').first()).toContainText('PLA Basic Blue');
});

test('keeps spools, location and other brands across a reload; back up and restore', async ({ page }) => {
  await page.getByRole('tab', { name: 'All filaments' }).click();
  await page.locator('#find').fill('10200');
  await row(page, 'b:10200').getByRole('button', { name: '+ Have it' }).click();
  await row(page, 'b:10200').getByRole('button', { name: 'One spool more' }).click();
  await page.getByRole('tab', { name: 'My filaments' }).click();
  await page.getByPlaceholder('Brand').fill('Inland');
  await page.getByPlaceholder('Material (PLA)').fill('PLA');
  await page.getByPlaceholder('Color name').fill('<b>Wood</b>');
  const form = page.locator('#custom');
  await form.getByLabel('Color code').fill('#d2b48c');
  await expect(form.getByLabel('Pick the color')).toHaveValue('#d2b48c');
  await form.getByLabel('Spools').fill('4');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await row(page, 'b:10200').getByRole('spinbutton').fill('3');
  await row(page, 'b:10200').getByRole('spinbutton').blur();
  await row(page, 'b:10200').getByPlaceholder('Location').fill('Shelf 2');
  await row(page, 'b:10200').getByPlaceholder('Location').blur();
  await page.reload();
  await page.getByRole('tab', { name: 'My filaments' }).click();
  await expect(page.getByText('7 spools, 2 filaments on hand')).toBeVisible();
  await expect(page.getByText('<b>Wood</b>')).toBeVisible();
  await expect(row(page, 'b:10200').getByPlaceholder('Location')).toHaveValue('Shelf 2');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Back up' }).click()]);
  const saved = readFileSync((await download.path())!);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('#restoreFile').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: saved });
  await expect(page.getByText('7 spools, 2 filaments on hand')).toBeVisible();
  for (let i = 0; i < 3; i++) await row(page, 'b:10200').getByRole('button', { name: 'One spool less' }).click();
  await expect(page.getByText('1 used up')).toBeVisible();
});

test('says what is wrong with a file it cannot use', async ({ page }) => {
  const give = (name: string) => page.locator('#file').setInputFiles({ name, mimeType: '', buffer: Buffer.from('nope') });
  await give('a.stl');
  await expect(page.locator('#banner')).toContainText('carries no filament colors');
  await give('a.3mf');
  await expect(page.locator('#banner')).toContainText('not a readable 3MF');
  await page.locator('#restoreFile').setInputFiles({ name: 'x.json', mimeType: '', buffer: Buffer.from('nope') });
  await expect(page.locator('#banner')).toContainText('not a filament matcher backup');
});

test('saves your own buy link, and only a web address', async ({ page }) => {
  await page.locator('#file').setInputFiles(model());
  const black = page.locator('[data-color="#000000"] .item').first();
  page.once('dialog', (d) => d.accept('javascript:alert(1)'));
  await black.getByRole('button', { name: 'Buy link for' }).click();
  await expect(page.locator('#banner')).toContainText('not a web address');
  page.once('dialog', (d) => d.accept('https://example.com/black'));
  await black.getByRole('button', { name: 'Buy link for' }).click();
  await expect(black.getByRole('link')).toHaveAttribute('href', 'https://example.com/black');
});

test('takes the links of a whole material from a saved store page', async ({ page }) => {
  const url = 'https://us.store.bambulab.com/products/pla-basic-filament?id=123';
  const html = `<script type="application/ld+json">${JSON.stringify({ hasVariant: [{ name: 'PLA Basic - Black (10101) / Refill / 1kg', offers: { url } }] })}</script>`;
  await page.locator('#file').setInputFiles({ name: 'PLA Basic.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await expect(page.locator('#banner')).toContainText('Saved direct links for 1 color of PLA Basic');
  await page.reload();
  await page.getByRole('tab', { name: 'All filaments' }).click();
  await expect(row(page, 'b:10101').getByRole('link')).toHaveAttribute('href', url);
});
