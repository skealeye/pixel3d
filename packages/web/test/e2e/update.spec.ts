import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

/**
 * A new version of the site: the page takes it by itself when nothing is under way, and asks otherwise. The dev
 * server has no service worker, so the test hook says "a new version is ready" and counts how often the page took it.
 */
const pkg = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string };
const KEY = 'px3d.update';

interface Hook { needRefresh(): void; takenOver(): void; updateState(): { applied: number; started: boolean } }
const hook = (page: Page) => page.waitForFunction(() => !!(window as unknown as { __pixel3d?: Partial<Hook> }).__pixel3d?.updateState);
const state = (page: Page) => page.evaluate(() => (window as unknown as { __pixel3d: Hook }).__pixel3d.updateState());
const newVersion = (page: Page) => page.evaluate(() => (window as unknown as { __pixel3d: Hook }).__pixel3d.needRefresh());
/** Another tab took the new version: the new copy of the app is now serving this page too. */
const takenOver = (page: Page) => page.evaluate(() => (window as unknown as { __pixel3d: Hook }).__pixel3d.takenOver());
/** A mark on the page that a reload wipes. */
const mark = (page: Page) => page.evaluate(() => { (window as unknown as { marked?: boolean }).marked = true; });
const marked = (page: Page) => page.evaluate(() => (window as unknown as { marked?: boolean }).marked === true);
/** The page has reloaded: the mark is gone and the app is up again. */
async function reloaded(page: Page) {
  await expect.poll(() => marked(page).catch(() => true)).toBe(false);
  await hook(page);
}
const log = (page: Page) => page.evaluate((k) => JSON.parse(sessionStorage.getItem(k) ?? 'null') as { from: string | null; reloads: number[] } | null, KEY);
const notice = (page: Page) => page.locator('#updateToast');
/** The ordinary toast (the update notice borrows its look). */
const toastOf = (page: Page) => page.locator('.toast:not(.update)');

async function open(page: Page) {
  await page.goto('/?test');
  await hook(page);
}

/** The ways a user starts doing something in the page. */
const STARTS: [string, (page: Page) => Promise<unknown>][] = [
  ['a click', (page) => page.mouse.click(4, 4)],
  ['a key', (page) => page.keyboard.press('Shift')],
  ['a paste', (page) => page.dispatchEvent('body', 'paste')],
  ['a file dragged over the page', (page) => page.dispatchEvent('body', 'dragenter')],
  // a screen reader or voice control activates a button with a click and no press before it
  ['a click with no press before it', (page) => page.dispatchEvent('body', 'click')],
  ['a control changed with no press before it', (page) => page.dispatchEvent('body', 'change')],
];

test.describe('a new version of the site', () => {
  test('found before you have done anything, it is taken at once, without asking', async ({ page }) => {
    await open(page);
    expect(await state(page)).toEqual({ applied: 0, started: false });
    await newVersion(page);
    await expect.poll(async () => (await state(page)).applied).toBe(1);
    await expect(notice(page)).toHaveCount(0);
    // the tab remembers that it reloaded itself, and from which version
    const l = (await log(page))!;
    expect(l.from).toBe(pkg.version);
    expect(l.reloads).toHaveLength(1);
    expect(Math.abs(Date.now() - l.reloads[0]!)).toBeLessThan(30_000);
  });

  for (const [name, start] of STARTS) {
    test(`once you have started (${name}), it asks instead of reloading`, async ({ page }) => {
      await open(page);
      await start(page);
      expect((await state(page)).started).toBe(true);
      await newVersion(page);
      await expect(notice(page)).toContainText('A new version is ready.');
      await expect(page.locator('#updateReload')).toHaveText('Reload');
      expect((await state(page)).applied).toBe(0);
      expect(await log(page)).toBeNull();
    });
  }

  test('Reload on the notice takes it', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.mouse.click(4, 4);
    await newVersion(page);
    await mark(page);
    await page.locator('#updateReload').click();
    expect((await state(page)).applied).toBe(1);
    // which version it came from is kept for the note after the reload; a reload you asked for is not counted
    expect(await log(page)).toEqual({ from: pkg.version, reloads: [] });
    // the reload follows the take-over. Where none comes (nothing was waiting after all, or the page is not under
    // the offline copy yet), the button still reloads the page: it is never a dead button
    await page.clock.fastForward(1000);
    expect(await marked(page)).toBe(true);
    await page.clock.fastForward(1500);
    await reloaded(page);
  });

  test('another tab took the new version: an untouched tab reloads too, by itself', async ({ page }) => {
    await open(page);
    await mark(page);
    await takenOver(page);
    await reloaded(page);
    await expect(notice(page)).toHaveCount(0);
    // counted like any reload of its own
    expect((await log(page))!.reloads).toHaveLength(1);
  });

  test('told of the new version and taken over at the same moment (two untouched tabs): one reload, counted once', async ({ page }) => {
    await open(page);
    await mark(page);
    // the take-over arrives while this tab is still waiting to hear what the other tabs are doing; the reload it
    // starts takes a moment, and what the page does in that moment still counts
    await page.evaluate(() => {
      const h = (window as unknown as { __pixel3d: { needRefresh(): void; takenOver(): void } }).__pixel3d;
      h.needRefresh();
      h.takenOver();
    });
    await reloaded(page);
    expect((await log(page))!.reloads).toHaveLength(1);
    await expect(notice(page)).toHaveCount(0);
  });

  test('another tab took the new version: a started tab is not reloaded, it gets the notice, and Reload reloads at once', async ({ page }) => {
    await open(page);
    await page.mouse.click(4, 4);
    await mark(page);
    await takenOver(page);
    await expect(notice(page)).toContainText('A new version is ready.');
    await page.waitForTimeout(600);
    expect(await marked(page)).toBe(true);
    await page.locator('#updateReload').click();
    await reloaded(page);
  });

  test('another tab took the new version, but this tab has reloaded itself three times already: it asks', async ({ page }) => {
    await open(page);
    await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ from: null, reloads: [Date.now() - 3000, Date.now() - 2000, Date.now() - 1000] })), KEY);
    await mark(page);
    await takenOver(page);
    await expect(notice(page)).toContainText('A new version is ready.');
    expect(await marked(page)).toBe(true);
  });

  test('another tab that has been started is not reloaded from under you: the new tab asks', async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage();
    await open(a);
    await open(b);
    await a.mouse.click(4, 4);
    // the started tab says so through a lock the other tabs can see
    await expect.poll(() => a.evaluate(async () => (await navigator.locks.query()).held!.map((l) => l.name))).toContain('px3d.busy');
    await newVersion(b);
    await expect(notice(b)).toContainText('A new version is ready.');
    expect((await state(b)).applied).toBe(0);
    expect(await log(b)).toBeNull();
  });

  test('two tabs, neither started: the new version is taken', async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage();
    await open(a);
    await open(b);
    await newVersion(b);
    await expect.poll(async () => (await state(b)).applied).toBe(1);
    await expect(notice(b)).toHaveCount(0);
  });

  test('after three reloads of its own in a minute it stops and asks', async ({ page }) => {
    await open(page);
    await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ from: null, reloads: [Date.now() - 3000, Date.now() - 2000, Date.now() - 1000] })), KEY);
    await newVersion(page);
    await expect(notice(page)).toContainText('A new version is ready.');
    expect((await state(page)).applied).toBe(0);
  });

  test('reloads of its own from more than a minute ago no longer count', async ({ page }) => {
    await open(page);
    await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ from: null, reloads: [1, 2, Date.now() - 61_000] })), KEY);
    await newVersion(page);
    await expect.poll(async () => (await state(page)).applied).toBe(1);
    expect((await log(page))!.reloads).toHaveLength(1);
  });

  test('where the browser will not keep the count, it asks: it could not tell a loop', async ({ page }) => {
    await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('storage is blocked'); }; });
    await open(page);
    await newVersion(page);
    await expect(notice(page)).toContainText('A new version is ready.');
    expect((await state(page)).applied).toBe(0);
  });

  test('where the browser cannot say what other tabs are doing, it asks', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined }); });
    await open(page);
    await newVersion(page);
    await expect(notice(page)).toContainText('A new version is ready.');
    expect((await state(page)).applied).toBe(0);
    // and a start in such a browser is no error
    await page.mouse.click(4, 4);
    expect((await state(page)).started).toBe(true);
  });

  test('if no reload has come a while after taking it, the page reloads plainly', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await newVersion(page);
    await expect.poll(async () => (await state(page)).applied).toBe(1);
    await mark(page);
    await page.clock.fastForward(3000);
    expect(await marked(page)).toBe(true);
    await page.clock.fastForward(1500);
    await reloaded(page);
    // counted once, when it was taken
    expect((await log(page))!.reloads).toHaveLength(1);
  });

  test('if no reload has come and you have started meanwhile, the notice shows instead', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await newVersion(page);
    await expect.poll(async () => (await state(page)).applied).toBe(1);
    await mark(page);
    await page.mouse.click(4, 4);
    await page.clock.fastForward(5000);
    await expect(notice(page)).toContainText('A new version is ready.');
    expect(await marked(page)).toBe(true);
  });

  test('after it has updated, the page says which version it is now, once', async ({ page }) => {
    await open(page);
    await expect(toastOf(page)).toHaveText('');
    await page.evaluate((k) => sessionStorage.setItem(k, JSON.stringify({ from: '0.0.1', reloads: [Date.now()] })), KEY);
    await page.reload();
    await expect(toastOf(page)).toHaveText(`Updated to version ${pkg.version}.`);
    await expect(toastOf(page)).toHaveClass(/\bshow\b/);
    // the mark is gone, the count stays
    const l = (await log(page))!;
    expect(l.from).toBeNull();
    expect(l.reloads).toHaveLength(1);
    await page.reload();
    await hook(page);
    await expect(toastOf(page)).toHaveText('');
  });

  test('a reload that brought no new version says nothing', async ({ page }) => {
    await open(page);
    await page.evaluate(([k, v]) => sessionStorage.setItem(k!, JSON.stringify({ from: v, reloads: [Date.now()] })), [KEY, pkg.version]);
    await page.reload();
    await hook(page);
    await expect(toastOf(page)).toHaveText('');
    expect((await log(page))!.from).toBeNull();
  });
});
