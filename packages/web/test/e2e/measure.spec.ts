import { test as base, expect, type Page } from '@playwright/test';
import UPNG from 'upng-js';

// v0.2.68 (user request 2026-12-27): the Measure tool, two clicks on the model in the PC preview.

/** Every test fails on an uncaught page error or a console error. */
const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    await use(page);
    expect(errors).toEqual([]);
  },
});

type Vec3 = [number, number, number];
type Box = { min: Vec3; max: Vec3 };
interface Measure { on: boolean; points: Vec3[]; hover: Vec3 | null; mm: number | null; picks: number }
interface View {
  shown: 'none' | 'preview' | 'model'; size: { x: number; y: number; z: number } | null; bounds: Box | null;
  buildError: string | null; camera: Vec3; measure: Measure; models: number;
}
type Hook = { snapshot(): { undo: number }; viewport(): View; screenAt(p: Vec3): { x: number; y: number }; failNextBuild(): void };
const view = (page: Page) => page.evaluate(() => (window as unknown as { __pixel3d: Hook }).__pixel3d.viewport());
const measure = async (page: Page) => (await view(page)).measure;
const undoSteps = (page: Page) => page.evaluate(() => (window as unknown as { __pixel3d: Hook }).__pixel3d.snapshot().undo);
/** Where a point of the 3D view (world space, mm) is on the page. */
const screenAt = (page: Page, p: Vec3) => page.evaluate((q) => (window as unknown as { __pixel3d: Hook }).__pixel3d.screenAt(q), p);
const seg = (page: Page, key: string, v: string) => page.locator(`.seg[data-key=${key}] button[data-v="${v}"]`);

/** 4 × 3 opaque pixels, no two neighbours alike and the corners unlike: no upscale to detect, no background to remove. */
function tiles() {
  const R = [208, 48, 48], G = [48, 160, 80], B = [48, 80, 208];
  const rows = [[R, B, R, G], [G, R, B, R], [B, G, R, B]];
  const px = new Uint8Array(4 * 3 * 4);
  rows.forEach((row, y) => row.forEach((c, x) => px.set([...c, 255], (y * 4 + x) * 4)));
  return Buffer.from(UPNG.encode([px.buffer as ArrayBuffer], 4, 3, 0));
}

/**
 * The tiles as a model: 40 × 30 mm of 10 mm pixels, 1 mm high on a 2 mm base, centered on the plate. Every corner of
 * that box is a corner of the model, and so is every pixel corner on top.
 */
async function open(page: Page) {
  await page.goto('/?test');
  await page.locator('#fileIn').setInputFiles({ name: 'tiles.png', mimeType: 'image/png', buffer: tiles() });
  await expect.poll(async () => (await view(page)).shown).toBe('model');
  const v = await view(page);
  close([v.size!.x, v.size!.y, v.size!.z], [40, 30, 3]);
  close(v.bounds!.min, [-20, -15, 0]);
}

/** The top front corners (left, right), the bottom corner under the right one, and the top back right corner. */
const A: Vec3 = [-20, -15, 3], B: Vec3 = [20, -15, 3], UNDER_B: Vec3 = [20, -15, 0], BACK: Vec3 = [20, 15, 3];
/** A spot on the top face half a millimetre in from a top corner: within reach of it. */
const near = (c: Vec3): Vec3 => [c[0] - Math.sign(c[0]) * 0.5, c[1] - Math.sign(c[1]) * 0.5, c[2]];

function close(got: readonly number[], want: readonly number[], tol = 1e-3) {
  expect(got).toHaveLength(want.length);
  got.forEach((v, i) => expect(Math.abs(v - want[i]!), `${JSON.stringify(got)} is not ${JSON.stringify(want)}`).toBeLessThan(tol));
}

async function clickAt(page: Page, p: Vec3) {
  const s = await screenAt(page, p);
  await page.mouse.click(s.x, s.y);
}

/** Page position of the middle of the 3D view. */
async function viewCenter(page: Page) {
  const b = (await page.locator('#view').boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/**
 * Wait until the view has all but stopped: orbiting eases out, ever slower, for seconds. Under a twentieth of a mm
 * between looks moves a dot by less than a pixel in the time a test takes to read it.
 */
async function settled(page: Page) {
  let last: Vec3 | null = null;
  await expect.poll(async () => {
    const now = (await view(page)).camera, moved = last ? Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2]) : Infinity;
    last = now;
    return moved;
  }, { timeout: 20_000 }).toBeLessThan(0.05);
}

/** Turn the view with a drag across its middle. */
async function orbit(page: Page) {
  const c = await viewCenter(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 60, c.y + 12, { steps: 4 });
  await page.mouse.up();
  await settled(page);
}

/** Do something that rebuilds the model, and wait for the new one to be up. */
async function rebuilt(page: Page, act: () => Promise<unknown>) {
  const n = (await view(page)).models;
  await act();
  await expect.poll(async () => (await view(page)).models).toBeGreaterThan(n);
}

/** Put the cursor on a page spot and give back where the dot went (the pick runs a frame later). */
async function hoverAt(page: Page, x: number, y: number) {
  const n = (await measure(page)).picks;
  await page.mouse.move(x, y);
  await expect.poll(async () => (await measure(page)).picks).toBeGreaterThan(n);
  return (await measure(page)).hover;
}

/**
 * The tiles 6 mm thick and hollow, closed up: a 1.2 mm wall all round, so the cavity's corners lie 1.2 mm in from the
 * sides and 1.2 mm under the top, out of sight.
 */
async function hollow(page: Page) {
  await open(page);
  await rebuilt(page, async () => {
    await page.locator('#baseH').fill('5');
    await page.locator('#baseH').press('Enter');
  });
  await rebuilt(page, () => seg(page, 'bottom', 'shell').click());
  await expect(page.locator('#note')).not.toContainText('Too thin');
  expect((await view(page)).size!.z).toBeCloseTo(6, 3);
  // Shell opens Cut view the first time it is picked
  await expect(page.locator('#cutBtn')).toHaveClass(/\bon\b/);
  await page.locator('#cutBtn').click();
  await expect(page.locator('#cutBtn')).not.toHaveClass(/\bon\b/);
}
/** A corner of the cavity of `hollow`, under the top front left corner of the model. */
const CAVITY: Vec3 = [-18.8, -13.8, 4.8];

/** Where the dots are drawn on the page. */
async function dots(page: Page) {
  const out: { x: number; y: number }[] = [];
  for (const d of await page.locator('#measure .mdot').all()) {
    const b = (await d.boundingBox())!;
    out.push({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  }
  return out;
}

/** The readout must not sit on either end of the line: the ends are what is being read. */
async function readoutClearOfDots(page: Page) {
  const l = (await page.locator('#measureLabel').boundingBox())!;
  for (const d of await dots(page)) {
    const inside = d.x > l.x - 5 && d.x < l.x + l.width + 5 && d.y > l.y - 5 && d.y < l.y + l.height + 5;
    expect(inside, `the readout ${JSON.stringify(l)} covers the dot at ${JSON.stringify(d)}`).toBe(false);
  }
}

const main = (page: Page) => page.locator('#measureLabel b');
const split = (page: Page) => page.locator('#measureLabel span');

test.describe('measure tool', () => {
  test('Measure is a toolbar button after Cut view, with M and Esc', async ({ page }) => {
    await page.goto('/?test');
    await expect(page.locator('.vtools .btn')).toHaveText(['Reset view', 'Grid', 'X-ray', 'Cut view', 'Measure']);
    // nothing to measure yet
    await expect(page.locator('#measureBtn')).toBeDisabled();
    await page.keyboard.press('m');
    expect((await measure(page)).on).toBe(false);

    await open(page);
    await expect(page.locator('#measureBtn')).toBeEnabled();
    await expect(page.locator('#mode')).toBeHidden();
    await page.locator('#measureBtn').click();
    await expect(page.locator('#measureBtn')).toHaveClass(/\bon\b/);
    await expect(page.locator('#mode')).toBeVisible();
    await expect(page.locator('#mode')).toHaveText('Click two points on the model to measure. A click near a corner snaps to it. Press Esc to stop.');
    // the hint keeps clear of the size readout and the grid's scale in the bottom corners
    const hint = (await page.locator('#mode').boundingBox())!;
    for (const id of ['#dims', '#gridScale']) {
      const o = (await page.locator(id).boundingBox())!;
      const apart = hint.x >= o.x + o.width || o.x >= hint.x + hint.width || hint.y >= o.y + o.height || o.y >= hint.y + hint.height;
      expect(apart, `the hint ${JSON.stringify(hint)} overlaps ${id} ${JSON.stringify(o)}`).toBe(true);
    }
    // and it is only words: a click on it goes through to the model under it
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.id, [hint.x + hint.width / 2, hint.y + hint.height / 2])).toBe('view');
    await page.keyboard.press('Escape');
    await expect(page.locator('#measureBtn')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#mode')).toBeHidden();

    await page.locator('#view').hover();
    await page.keyboard.press('m');
    await expect(page.locator('#measureBtn')).toHaveClass(/\bon\b/);
    await page.keyboard.press('M');
    await expect(page.locator('#measureBtn')).not.toHaveClass(/\bon\b/);
    // not while typing in a number box, and not with Ctrl held
    await page.locator('#baseH').focus();
    await page.keyboard.press('m');
    expect((await measure(page)).on).toBe(false);
    await page.locator('#baseH').fill('2');
    await page.locator('#baseH').press('Enter');
    await page.locator('#measureBtn').focus();
    await page.keyboard.press('Control+m');
    expect((await measure(page)).on).toBe(false);
  });

  test('two clicks near two corners measure between the corners', async ({ page }) => {
    await open(page);
    const undo = await undoSteps(page);
    await page.locator('#measureBtn').click();
    await clickAt(page, near(A));
    let m = await measure(page);
    expect(m.points).toHaveLength(1);
    close(m.points[0]!, A);
    expect(m.mm).toBeNull();
    await expect(page.locator('#measure .mdot')).toHaveCount(1);
    await expect(page.locator('#measure .mline')).toHaveCount(0);
    await expect(page.locator('#measureLabel')).toHaveCount(0);

    await clickAt(page, near(B));
    m = await measure(page);
    expect(m.points).toHaveLength(2);
    close(m.points[0]!, A);
    close(m.points[1]!, B);
    expect(m.mm).toBeCloseTo(40, 3);
    await expect(main(page)).toHaveText('40.0 mm · 1.57 in');
    await expect(split(page)).toHaveText('width 40.0 · height 0.0 · thickness 0.0 mm');
    await expect(page.locator('#measure .mdot')).toHaveCount(2);
    await expect(page.locator('#measure .mline')).toHaveCount(1);
    await readoutClearOfDots(page);
    // the dots sit on the two corners
    const d = await dots(page), a = await screenAt(page, A), b = await screenAt(page, B);
    close([d[0]!.x, d[0]!.y], [a.x, a.y], 1);
    close([d[1]!.x, d[1]!.y], [b.x, b.y], 1);
    // a view, not an edit
    expect(await undoSteps(page)).toBe(undo);
  });

  test('a click away from any corner stays where it hit; a third click starts again', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    // the middle of the corner pixel: 7 mm from its corners
    await clickAt(page, [-15, -10, 3]);
    let m = await measure(page);
    close(m.points[0]!, [-15, -10, 3], 0.15);
    expect(Math.abs(m.points[0]![2] - 3)).toBeLessThan(1e-3);
    await clickAt(page, near(B));
    m = await measure(page);
    expect(m.points).toHaveLength(2);
    expect(Math.abs(m.mm! - Math.hypot(35, 5))).toBeLessThan(0.2);
    await expect(main(page)).toHaveText(/^35\.[2-5] mm · 1\.39 in$/);

    await clickAt(page, near(A));
    m = await measure(page);
    expect(m.points).toHaveLength(1);
    close(m.points[0]!, A);
    await expect(page.locator('#measure .mdot')).toHaveCount(1);
    await expect(page.locator('#measure .mline')).toHaveCount(0);
    await expect(page.locator('#measureLabel')).toHaveCount(0);
    // a click beside the model changes nothing
    const v = (await page.locator('#view').boundingBox())!;
    await page.mouse.click(v.x + v.width - 40, v.y + v.height / 2);
    expect((await measure(page)).points).toHaveLength(1);
  });

  test('a top corner to the bottom corner under it reads the thickness', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    await clickAt(page, near(B));
    // on the front face, just above the bottom corner
    await clickAt(page, [19.6, -15, 0.3]);
    const m = await measure(page);
    close(m.points[0]!, B);
    close(m.points[1]!, UNDER_B);
    await expect(main(page)).toHaveText('3.0 mm · 0.12 in');
    await expect(split(page)).toHaveText('width 0.0 · height 0.0 · thickness 3.0 mm');
    // a short, steep line: the readout hangs below its lower end, not over it
    await readoutClearOfDots(page);
  });

  test('a dot under the cursor shows where a click would land', async ({ page }) => {
    await open(page);
    const s = await screenAt(page, near(A));
    await page.mouse.move(s.x, s.y);
    await page.waitForTimeout(100);
    expect((await measure(page)).hover).toBeNull();
    await expect(page.locator('#measure')).toHaveCount(0);

    await page.locator('#measureBtn').click();
    await page.mouse.move(s.x + 1, s.y);
    await expect.poll(async () => (await measure(page)).hover).not.toBeNull();
    close((await measure(page)).hover!, A);
    await expect(page.locator('#measure .mhover')).toHaveCount(1);
    // beside the model there is nowhere to land
    const v = (await page.locator('#view').boundingBox())!;
    await page.mouse.move(v.x + v.width - 40, v.y + v.height / 2);
    await expect.poll(async () => (await measure(page)).hover).toBeNull();
    await expect(page.locator('#measure .mhover')).toHaveCount(0);
  });

  test('near is near on screen: 9 px from a corner snaps to it from any side, also from just off the model', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    const a = await screenAt(page, A), b = await screenAt(page, B), d = await screenAt(page, [-20, 15, 3]);
    const unit = (x: number, y: number) => { const l = Math.hypot(x, y); return [x / l, y / l] as const; };
    // along the front edge, along the left edge, and between them: across the top face
    const along = unit(b.x - a.x, b.y - a.y), back = unit(d.x - a.x, d.y - a.y);
    for (const t of [0.1, 0.5, 0.9]) {
      const [x, y] = unit(along[0] * (1 - t) + back[0] * t, along[1] * (1 - t) + back[1] * t);
      const h = await hoverAt(page, a.x + 9 * x, a.y + 9 * y);
      expect(h, `no dot 9 px from the corner (direction ${t})`).not.toBeNull();
      close(h!, A);
    }
    // 6 px off the model, over the plate, away from the top face: the corner is still the nearest thing drawn there
    const [ox, oy] = unit(-(along[0] + back[0]), -(along[1] + back[1]));
    const off = { x: a.x + 6 * ox, y: a.y + 6 * oy };
    close((await hoverAt(page, off.x, off.y))!, A);
    await page.mouse.click(off.x, off.y);
    close((await measure(page)).points[0]!, A);
    // 13 px is out of reach: on the top face the dot stays under the cursor, at the height of the top
    const [ix, iy] = unit(along[0] + back[0], along[1] + back[1]);
    const h = (await hoverAt(page, a.x + 13 * ix, a.y + 13 * iy))!;
    expect(Math.hypot(h[0] - A[0], h[1] - A[1])).toBeGreaterThan(0.5);
    expect(Math.abs(h[2] - 3)).toBeLessThan(1e-3);
  });

  test('snapping keeps to corners that show: never one inside a hollow model', async ({ page }) => {
    await hollow(page);
    // pulled back, 12 px reach well past the 1.2 mm wall
    await page.locator('#view').hover();
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 400);
    await settled(page);
    await page.locator('#measureBtn').click();
    // over the top face, above and around the cavity's corner
    for (const x of [-19.2, -18.8, -18.4, -18]) for (const y of [-14.2, -13.8, -13.4, -13]) {
      const s = await screenAt(page, [x, y, 6]);
      const h = await hoverAt(page, s.x, s.y);
      expect(h, `no dot over the top face at ${x}, ${y}`).not.toBeNull();
      expect(Math.abs(h![2] - 6), `over the top face at ${x}, ${y} the dot went inside, to ${JSON.stringify(h)}`).toBeLessThan(1e-3);
    }
    // and a click there measures on the top
    const s = await screenAt(page, [-18.4, -13.4, 6]);
    await page.mouse.click(s.x, s.y);
    expect(Math.abs((await measure(page)).points[0]![2] - 6)).toBeLessThan(1e-3);
  });

  test('X-ray shows the inside, so a corner in there can be picked', async ({ page }) => {
    await hollow(page);
    await page.locator('#measureBtn').click();
    // solid: the corner of the cavity is out of sight, and the dot stays on the outside, on the wall in front of it
    let s = await screenAt(page, CAVITY);
    const out = (await hoverAt(page, s.x, s.y))!;
    expect(Math.hypot(out[0] - CAVITY[0], out[1] - CAVITY[1], out[2] - CAVITY[2])).toBeGreaterThan(1);
    close([out[1]], [-15]);
    await page.locator('#xrayBtn').click();
    await expect(page.locator('#xrayBtn')).toHaveClass(/\bon\b/);
    s = await screenAt(page, CAVITY);
    close((await hoverAt(page, s.x + 2, s.y + 1))!, CAVITY);
    await page.mouse.click(s.x + 2, s.y + 1);
    close((await measure(page)).points[0]!, CAVITY);
  });

  test('a measurement taken on the old model goes when the new one comes up', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    const a = await screenAt(page, near(A)), b = await screenAt(page, near(B));
    const n = (await view(page)).models;
    // a clicker has no fast preview: the flat model stays up, and can be clicked, until the clicker is built
    await seg(page, 'make', 'clicker').click();
    await page.mouse.click(a.x, a.y);
    await page.mouse.click(b.x, b.y);
    const v = await view(page);
    expect(v.models, 'the clicker was built before the clicks landed: nothing was checked').toBe(n);
    expect(v.measure.points).toHaveLength(2);
    await expect.poll(async () => (await view(page)).models).toBeGreaterThan(n);
    expect((await view(page)).measure.points).toEqual([]);
    await expect(page.locator('#measureLabel')).toHaveCount(0);
    await expect(page.locator('#measure .mdot')).toHaveCount(0);
    expect((await measure(page)).on).toBe(true);
  });

  test('a measurement taken on the fast preview stays when the model takes its place', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    // the top will be at 4.5 mm
    const a = await screenAt(page, near([-20, -15, 4.5])), b = await screenAt(page, near([20, -15, 4.5]));
    const n = (await view(page)).models;
    await page.locator('#baseH').fill('3.5');
    await page.locator('#baseH').press('Enter');
    await page.mouse.click(a.x, a.y);
    await page.mouse.click(b.x, b.y);
    const v = await view(page);
    expect(v.models, 'the model was built before the clicks landed: nothing was checked').toBe(n);
    expect(v.shown).toBe('preview');
    close(v.measure.points[0]!, [-20, -15, 4.5]);
    await expect.poll(async () => (await view(page)).models).toBeGreaterThan(n);
    const m = await measure(page);
    expect(m.points).toHaveLength(2);
    close(m.points[0]!, [-20, -15, 4.5]);
    close(m.points[1]!, [20, -15, 4.5]);
    await expect(main(page)).toHaveText('40.0 mm · 1.57 in');
  });

  test('a drag turns the view and places nothing; Esc during a press places nothing', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    const cam = (await view(page)).camera;
    await orbit(page);
    expect((await measure(page)).points).toEqual([]);
    expect((await view(page)).camera).not.toEqual(cam);

    const c = await viewCenter(page);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    let m = await measure(page);
    expect(m.on).toBe(false);
    expect(m.points).toEqual([]);
    // and with Measure off a click is just a click
    await page.mouse.click(c.x, c.y);
    m = await measure(page);
    expect(m.points).toEqual([]);
    await expect(page.locator('#measure')).toHaveCount(0);
  });

  test('in inches the readout leads with inches, and the measurement stays', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    await clickAt(page, near(A));
    await clickAt(page, near(B));
    await expect(main(page)).toHaveText('40.0 mm · 1.57 in');
    await seg(page, 'unit', 'in').click();
    await expect(main(page)).toHaveText('1.57 in · 40.0 mm');
    await expect(split(page)).toHaveText('width 1.57 · height 0.00 · thickness 0.00 in');
    expect((await measure(page)).points).toHaveLength(2);
  });

  test('the dots follow the model when the view turns; a new model clears the measurement', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    await clickAt(page, near(A));
    await clickAt(page, near(B));
    const before = await dots(page);
    await orbit(page);
    const after = await dots(page), a = await screenAt(page, A), b = await screenAt(page, B);
    expect(Math.hypot(after[0]!.x - before[0]!.x, after[0]!.y - before[0]!.y)).toBeGreaterThan(5);
    close([after[0]!.x, after[0]!.y], [a.x, a.y], 1);
    close([after[1]!.x, after[1]!.y], [b.x, b.y], 1);
    await expect(main(page)).toHaveText('40.0 mm · 1.57 in');
    expect((await measure(page)).points).toHaveLength(2);

    // a thicker base is a new model: the points would hang in the air
    await page.locator('#baseH').fill('3.5');
    await page.locator('#baseH').press('Enter');
    await expect.poll(async () => (await measure(page)).points.length).toBe(0);
    await expect(page.locator('#measureLabel')).toHaveCount(0);
    await expect(page.locator('#measure .mdot')).toHaveCount(0);
    // still measuring
    expect((await measure(page)).on).toBe(true);
  });

  test('Cut view: only the half that shows can be clicked', async ({ page }) => {
    await open(page);
    await page.locator('#cutBtn').click();
    await page.locator('#measureBtn').click();
    // the near half is cut away: where its front face and its top were, a click finds nothing
    await clickAt(page, [0, -15, 0.3]);
    expect((await measure(page)).points).toEqual([]);
    await clickAt(page, [0, -14.5, 3]);
    expect((await measure(page)).points).toEqual([]);
    const s = await screenAt(page, [0, -15, 0.3]);
    await page.mouse.move(s.x + 1, s.y);
    await page.waitForTimeout(100);
    expect((await measure(page)).hover).toBeNull();
    // the far half still measures
    await clickAt(page, near(BACK));
    close((await measure(page)).points[0]!, BACK);
  });

  test('the fast preview measures too (the build failed, so it is what shows)', async ({ page }) => {
    await open(page);
    await page.evaluate(() => (window as unknown as { __pixel3d: Hook }).__pixel3d.failNextBuild());
    await page.locator('#baseH').fill('3.5');
    await page.locator('#baseH').press('Enter');
    await expect.poll(async () => (await view(page)).buildError).not.toBeNull();
    const v = await view(page);
    expect(v.shown).toBe('preview');
    const top = v.bounds!.max[2];
    expect(top).toBeCloseTo(4.5, 3);
    await page.locator('#measureBtn').click();
    await clickAt(page, near([-20, -15, top]));
    await clickAt(page, near([20, -15, top]));
    const m = await measure(page);
    close(m.points[0]!, [-20, -15, top]);
    close(m.points[1]!, [20, -15, top]);
    await expect(main(page)).toHaveText('40.0 mm · 1.57 in');
  });

  test('a new print orientation keeps the measurement on the model', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    await clickAt(page, near(A));
    await clickAt(page, near(B));
    await page.locator('#edge').click();
    await expect(page.locator('#rotLabel')).not.toHaveText('Flat');
    await expect.poll(async () => (await view(page)).size!.z).toBeCloseTo(30, 3);
    const v = await view(page), m = v.measure;
    expect(m.points).toHaveLength(2);
    expect(m.mm).toBeCloseTo(40, 3);
    // each end is still on a corner of the model's box
    for (const p of m.points) p.forEach((c, i) => expect(Math.min(Math.abs(c - v.bounds!.min[i]!), Math.abs(c - v.bounds!.max[i]!))).toBeLessThan(1e-3));
    await expect(main(page)).toHaveText('40.0 mm · 1.57 in');
    // width is the picture's width, whichever way up it prints
    await expect(split(page)).toHaveText('width 40.0 · height 0.0 · thickness 0.0 mm');
  });

  test('placing a magnet and measuring take turns', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    await page.locator('#placeMag').click();
    await expect(page.locator('#measureBtn')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#mode')).toHaveText('Click the model to place a magnet. Hold Shift to snap to the pixel grid. Press Esc to cancel.');
    await page.locator('#measureBtn').click();
    await expect(page.locator('#placeMag')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#mode')).toHaveText(/^Click two points on the model to measure\./);
    // the click measures, it places no magnet
    await clickAt(page, near(A));
    expect((await measure(page)).points).toHaveLength(1);
    await expect(page.locator('#magCount')).toHaveText('0 placed');
  });

  test('a phone-sized window has no Measure', async ({ page }) => {
    await open(page);
    await page.locator('#measureBtn').click();
    await clickAt(page, near(A));
    await clickAt(page, near(B));
    await expect(page.locator('#measureLabel')).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await measure(page)).on).toBe(false);
    await expect(page.locator('#measure')).toHaveCount(0);
    await expect(page.locator('#measureLabel')).toHaveCount(0);
    await page.keyboard.press('m');
    expect((await measure(page)).on).toBe(false);
  });
});
