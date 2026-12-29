import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, decodeImage, DEFAULTS, detectScale, downsampleNearest, exportModel, filamentColors, pegFractions, standPegs, toGrid } from '../src/index';
import type { Grid, Model, Part, Settings } from '../src/index';
import { initManifold } from '../src/manifold';
import { assertManifold } from './util/assertManifold';

const settings = (patch: (s: Settings) => void = () => {}): Settings => {
  const s = structuredClone(DEFAULTS);
  s.stand.on = true;
  s.base.height = 4;
  patch(s);
  return s;
};
/** Rows of the picture, top first; '.' is empty, a digit a palette color. */
const art = (rows: string[], heights = [1, 2]): Grid => ({
  w: rows[0]!.length, h: rows.length, cells: Int16Array.from(rows.join(''), (c) => (c === '.' ? -1 : +c)),
  palette: heights.map((height, i) => ({ hex: ['#ff0000', '#00ff00'][i]!, height })) as Grid['palette'],
});
/** Two legs, the right one two pixels shorter: 2.5 mm a pixel at 40 mm wide. */
const legs = art([
  '0000000000000000', '0000000000000000', '0000000000000000', '0000000000000000',
  '0000........0000', '0000........0000', '0000........0000', '0000........0000', '0000............', '0000............']);
const solid = async (parts: Part[]) => {
  const { Manifold, Mesh } = await initManifold();
  return Manifold.union(parts.map((p) => new Manifold(new Mesh({ numProp: 3, ...p.mesh }))));
};
const model = (m: Model) => m.parts.filter((p) => p.object !== 'stand');
const stand = (m: Model) => m.parts.filter((p) => p.object === 'stand');
/** The model as it stands: two halves glued, the back turned over onto the front's glue face at z = 0. */
async function glued(m: Model) {
  const back = m.parts.filter((p) => p.object === 'back');
  if (!back.length) return solid(model(m));
  const f = await solid(m.parts.filter((p) => p.object === 'front')), b = await solid(back);
  return f.add(b.rotate([0, 180, 0]).translate([f.boundingBox().max[0]! + b.boundingBox().min[0]!, 0, 0]));
}
/** The model put on its stand, unrotated prints: overlap volume, and how far a nudge down goes before it hits. */
async function assembled(m: Model, s: Settings) {
  const a = (await glued(m)).rotate([90, 0, 0]), b = await solid(stand(m));
  const ab = a.boundingBox(), bb = b.boundingBox(), pegs = standPegsOf.get(m)!;
  // the stand keeps the art's X, moved beside it: undo that by the pegs (highest thing on the stand)
  const mid = (Math.min(...pegs.map((p) => p.back)) + Math.max(...pegs.map((p) => p.front))) / 2;
  // a double-sided model was lifted onto the bed by the height of its underside
  const under = s.sides.mode === 'halves' ? 0 : Math.min(...pegs.map((p) => p.back));
  const put = a.translate([shiftOf.get(m)!, mid - under + (bb.min[1]! + bb.max[1]!) / 2, s.stand.thickness - ab.min[2]!]);
  return { overlap: put.intersect(b).volume(), pressed: put.translate([0, 0, -0.3]).intersect(b).volume(), b, put };
}
const standPegsOf = new Map<Model, ReturnType<typeof standPegs>>(), shiftOf = new Map<Model, number>();
async function build(g: Grid, s: Settings) {
  const m = await buildModel(g, s), pegs = standPegs(g, s);
  standPegsOf.set(m, pegs);
  if (stand(m).length) {
    // the slab reaches 6 mm past the outer pegs or 12 mm past the center of mass; find the shift from its left end
    const b = (await solid(stand(m))).boundingBox(), n = [...g.cells].filter((v) => v >= 0).length;
    const xs = [...g.cells].flatMap((v, k) => (v >= 0 ? [k % g.w] : [])), x0 = Math.min(...xs);
    const px = s.pixelMm?.x ?? s.size.width / (Math.max(...xs) - x0 + 1), cx = (xs.reduce((a, x) => a + x + 0.5 - x0, 0) / n) * px;
    shiftOf.set(m, b.min[0]! - Math.min(cx - 12, ...pegs.filter((p) => p.ok).map((p) => p.x - p.w / 2 - 6)));
  }
  return m;
}

describe('stand', () => {
  it('is off by default and changes nothing', async () => {
    expect(DEFAULTS.stand.on).toBe(false);
    expect((await buildModel(legs, structuredClone(DEFAULTS))).parts.some((p) => p.object === 'stand')).toBe(false);
  });

  it('puts one hole in each foot, and the higher foot gets the taller peg', async () => {
    const s = settings(), [a, b, ...rest] = standPegs(legs, s);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ ok: true, edge: 0, w: 5, depth: 6 });
    expect(b).toMatchObject({ ok: true, edge: 5, w: 5, depth: 6 });
    expect(a!.x).toBeLessThan(10);
    expect(b!.x).toBeGreaterThan(30);
    const m = await build(legs, s);
    for (const p of m.parts) await assertManifold(p);
    const box = (await solid(stand(m))).boundingBox();
    // slab 3, foot at 5, peg 6 - 0.5
    expect(box.min[2]).toBeCloseTo(0, 5);
    expect(box.max[2]).toBeCloseTo(3 + 5 + 5.5, 4);
    expect(m.size).toMatchObject({ x: expect.closeTo(40, 4), y: expect.closeTo(25, 4) });
    expect(m.warnings).toEqual([]);
    expect(m.pieces).toBe(1);
  });

  const potion = async () => {
    const img = await decodeImage(new Uint8Array(readFileSync(new URL('./fixtures/potion.png', import.meta.url))));
    return toGrid(downsampleNearest(img, detectScale(img)), 16);
  };
  const cases: [string, (s: Settings) => void][] = [
    ['plain', () => {}],
    ['smooth with an outline ring', (s) => { s.smooth = true; s.outline.on = true; }],
    ['double sided', (s) => { s.sides.mode = 'solid'; }],
    ['two halves', (s) => { s.sides.mode = 'halves'; s.base.height = 2; }],
    ['two halves, smooth, ring, flat back', (s) => { s.sides.mode = 'halves'; s.sides.heightsOn = 'top'; s.smooth = true; s.outline.on = true; }],
    ['two halves, no base', (s) => { s.sides.mode = 'halves'; s.base.enabled = false; }],
    ['shell', (s) => { s.inside.mode = 'shell'; }],
    ['no base, tall pixels', (s) => { s.base.enabled = false; }],
    ['a loop at the bottom', (s) => { s.keychain.type = 'loop'; s.keychain.loop.angle = 180; }],
    ['four holes', (s) => { s.stand.at = [0.1, 0.35, 0.6, 0.9]; }],
  ];
  for (const [name, patch] of cases) for (const which of ['legs', 'potion'] as const) {
    it(`fits: ${which}, ${name}`, async () => {
      const g = which === 'legs' ? structuredClone(legs) : await potion();
      if (name.endsWith('no base') || name.startsWith('no base')) g.palette.forEach((p) => { p.height = 5; });
      const s = settings(patch), m = await build(g, s);
      expect(stand(m)).toHaveLength(1);
      for (const p of m.parts) await assertManifold(p);
      const { overlap, pressed, b } = await assembled(m, s);
      expect(overlap).toBeLessThan(1e-3);
      // it does rest on the stand: a little lower and it would run into it
      expect(pressed).toBeGreaterThan(0.1);
      expect(b.decompose()).toHaveLength(1);
      // beside the model, not touching
      const a = (await solid(model(m))).boundingBox(), t = b.boundingBox();
      expect(Math.max(t.min[0]! - a.max[0]!, a.min[1]! - t.max[1]!)).toBeCloseTo(8, 3);
    });
  }

  it('keeps 0.8 mm in front of and behind every slot', () => {
    for (const mode of ['single', 'solid', 'halves'] as const) for (const base of [2, 4, 8]) {
      const s = settings((x) => { x.sides.mode = mode; x.base.height = base; });
      for (const p of standPegs(legs, s)) {
        expect(p.front - p.z1).toBeGreaterThanOrEqual(0.8 - 1e-9);
        expect(p.z0 - p.back).toBeGreaterThanOrEqual(0.8 - 1e-9);
      }
    }
  });

  it('a hole over a gap goes to the nearest foot, and one off to the side moves inside the art', () => {
    const s = settings((x) => { x.stand.at = [0, 0.4]; }), [a, b] = standPegs(legs, s);
    expect(a!.x).toBeCloseTo(2.5 + 0.15 + 0.8, 6);
    // the middle has an edge of its own: the belly, 15 mm up
    expect(b).toMatchObject({ ok: true, edge: 15 });
    expect(pegFractions([a!], legs, s)[0]).toBeCloseTo(3.45 / 40, 6);
  });

  it('warns about pegs that could snap, a model too thin, and a hole with no room', async () => {
    const thin = await buildModel(legs, settings((s) => { s.base.height = 2; }));
    expect(stand(thin)).toHaveLength(1);
    expect(thin.warnings.join()).toContain('1.1 mm thick and could snap');
    const none = await buildModel(legs, settings((s) => { s.base.enabled = false; }));
    expect(stand(none)).toHaveLength(0);
    expect(none.warnings.join()).toContain('too thin for stand pegs');
    const spike = art(['0000000000', '0000000000', '0000000000', '0.........', '0.........', '0.........', '0.........']);
    const s = settings((x) => { x.stand.at = [0.05, 0.7]; x.pixelMm = { x: 2, y: 2 }; });
    expect(standPegs(spike, s).map((p) => p.ok)).toEqual([false, true]);
    expect((await buildModel(spike, s)).warnings.join()).toContain('Stand hole 1 has no room there');
  });

  it('a slot reaching above the lowest color does not split the count', async () => {
    // the tall color's roof over the slot is held by the same color beside it
    const g = art(['000111', '000111', '000111', '000110', '000000'], [3.4, 1]);
    const m = await buildModel(g, settings((s) => { s.base.height = 3; }));
    expect((await solid(model(m))).decompose()).toHaveLength(1);
    expect(m.pieces).toBe(1);
  });

  it('two halves: a groove in each glue face, open on the bed, and one stand', async () => {
    const s = settings((x) => { x.sides.mode = 'halves'; x.base.height = 2; x.export.format = 'stl'; }), m = await buildModel(legs, s);
    // 2 mm each: 0.8 left behind a 1.2 groove, so a 2.1 mm peg
    for (const p of standPegs(legs, s)) expect([p.back, p.z0, p.z1, p.front].map((v) => +v.toFixed(6))).toEqual([-2, -1.2, 1.2, 2]);
    expect(m.warnings).toEqual([]);
    expect(m.pieces).toBe(1);
    expect((await exportModel(m, s, 'a')).map((f) => f.name)).toEqual(['a_front.stl', 'a_back.stl', 'a_stand.stl']);
    const off = await buildModel(legs, { ...s, stand: { ...s.stand, on: false } });
    for (const object of ['front', 'back']) {
      const only = (x: Model) => solid(x.parts.filter((p) => p.object === object));
      const cut = (await only(off)).subtract(await only(m));
      // two grooves, 5.3 wide, 6 up, 1.2 deep, from the bed
      expect(cut.volume()).toBeCloseTo(2 * 5.3 * 6 * 1.2, 2);
      expect(cut.boundingBox().min[2]).toBeCloseTo(0, 5);
      expect(cut.boundingBox().max[2]).toBeCloseTo(1.2, 5);
    }
  });

  it('is not made for a clicker', async () => {
    expect(standPegs(legs, settings((s) => { s.make = 'clicker'; }))).toEqual([]);
  });

  it('stays flat when the model is turned, and leaves the model where it was', async () => {
    const s = settings((x) => { x.rotation = [1, 0, 0]; }), m = await buildModel(legs, s), off = await buildModel(legs, { ...s, stand: { ...s.stand, on: false } });
    const b = (await solid(stand(m))).boundingBox();
    expect(b.max[2]).toBeCloseTo(13.5, 4);
    expect(m.bounds).toEqual(off.bounds);
    expect(m.size).toEqual(off.size);
  });

  it('exports as a second file, on a filament of its own', async () => {
    const s = settings((x) => { x.stand.color = '#123456'; x.export.format = 'stl'; }), m = await buildModel(legs, s);
    expect((await exportModel(m, s, 'a')).map((f) => f.name)).toEqual(['a.stl', 'a_stand.stl']);
    expect(filamentColors(legs, s)).toEqual([...new Set(m.parts.map((p) => p.hex))]);
    expect(filamentColors(legs, s)).toContain('#123456');
  });
});
