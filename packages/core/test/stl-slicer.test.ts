import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyHeightMode, buildModel, decodeImage, DEFAULTS, detectScale, downsampleNearest, toGrid, toSTL } from '../src/index';
import type { Grid, Part, Settings } from '../src/index';

// An STL has no vertex indices: a slicer joins triangle corners by position. These tests read the exported bytes
// that way. manifold-3d cannot stand in for it: it accepts an edge with four triangles and quietly re-splits it.

const settings = (patch: (s: Settings) => void): Settings => {
  const s = structuredClone(DEFAULTS);
  patch(s);
  return s;
};
/** Pixel art from rows of palette digits ('.' is empty), with each palette entry's height in mm. */
const art = (rows: string[], heights: number[]): Grid => {
  const h = rows.length, w = rows[0]!.length, cells = new Int16Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => { cells[y * w + x] = c === '.' ? -1 : Number(c); }));
  return { w, h, cells, palette: heights.map((height, i) => ({ hex: ['#ff0000', '#0000ff', '#00ff00'][i]!, height })) };
};

/** A binary STL's triangles with their corners joined by exact position: vertex ids, three a triangle, and the positions. */
function welded(bytes: Uint8Array): { tri: number[]; at: number[][] } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = dv.getUint32(80, true);
  expect(bytes.byteLength).toBe(84 + 50 * n);
  const ids = new Map<string, number>(), tri: number[] = [], at: number[][] = [];
  for (let t = 0; t < n; t++) for (let c = 0; c < 3; c++) {
    const p = [0, 1, 2].map((a) => dv.getFloat32(84 + 50 * t + 12 + 12 * c + 4 * a, true) + 0); // + 0: -0 is 0
    const key = p.join(',');
    let id = ids.get(key);
    if (id === undefined) { id = at.length; ids.set(key, id); at.push(p); }
    tri.push(id);
  }
  return { tri, at };
}
/**
 * What a slicer objects to: edges that are not shared by exactly two triangles running opposite ways (open edges,
 * edges with four triangles, flipped triangles), counted per direction, plus triangles with two corners at one position.
 */
function slicerFaults(bytes: Uint8Array): number {
  const { tri } = welded(bytes), count = new Map<string, number>();
  let faults = 0;
  for (let i = 0; i < tri.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = tri[i + j]!, b = tri[i + (j + 1) % 3]!;
    if (a === b) faults++;
    count.set(`${a}>${b}`, (count.get(`${a}>${b}`) ?? 0) + 1);
  }
  for (const [k, n] of count) {
    const [a, b] = k.split('>');
    if (n !== 1 || count.get(`${b}>${a}`) !== 1) faults++;
  }
  return faults;
}
/** Volume inside a closed triangle mesh, mm³, straight from its triangles (no manifold-3d in between). */
function volumeOf(tri: ArrayLike<number>, at: (v: number) => number[]): number {
  let six = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [at(tri[i]!), at(tri[i + 1]!), at(tri[i + 2]!)] as [number[], number[], number[]];
    six += a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!);
  }
  return six / 6;
}
const partVolume = (p: Part) => volumeOf(p.mesh.triVerts, (v) => [...p.mesh.vertProperties.subarray(3 * v, 3 * v + 3)]);

/** Every STL of the model: nothing a slicer objects to, and as much material as its parts hold. */
async function expectSlicerClean(g: Grid, s: Settings, label: string) {
  const m = await buildModel(g, s);
  const files = await toSTL(m, { mono: false, name: 'x' });
  expect(files.length, label).toBeGreaterThan(0);
  for (const f of files) {
    const object = /_(\w+)\.stl$/.exec(f.name)?.[1] ?? 'main';
    const want = m.parts.filter((p) => p.object === object).reduce((v, p) => v + partVolume(p), 0);
    expect(slicerFaults(f.bytes), `${label} ${f.name}: edges a slicer objects to`).toBe(0);
    const w = welded(f.bytes);
    expect(Math.abs(volumeOf(w.tri, (v) => w.at[v]!) / want - 1), `${label} ${f.name}: volume`).toBeLessThan(0.002);
  }
}

describe('toSTL, read as a slicer reads it', () => {
  const pictures: [string, Grid][] = [
    ['two pixels touching at a corner', art(['0.', '.0'], [1])],
    ['two colors touching at a corner', art(['0.', '.1'], [1, 1])],
    ['two tall pixels diagonal over two low ones', art(['01', '10'], [3, 1])],
    ['a diagonal line', art(['0...', '.0..', '..0.', '...0'], [1])],
    ['a checkerboard of three heights', art(['0120', '1201', '2012', '0120'], [1, 2, 3])],
    ['a two-color checkerboard', art(['010101', '101010', '010101', '101010', '010101', '101010'], [1, 2])],
    ['three colors on diagonals', art(['012', '120', '201'], [1, 2, 3])],
    ['corner contacts inside a ring, across colors, pinching a hole', art(['0000.1', '0..0.1', '0.1001', '0000.1', '....1.'], [1, 2])],
  ];
  for (const [label, g] of pictures) {
    for (const mode of ['single', 'solid', 'halves'] as const) {
      for (const base of [true, false]) {
        it(`${label}: ${mode}, base ${base ? 'on' : 'off'}`, async () => {
          await expectSlicerClean(g, settings((s) => { s.sides.mode = mode; s.base.enabled = base; }), label);
        });
      }
    }
    it(`${label}: outline ring, turned on its side`, async () => {
      await expectSlicerClean(g, settings((s) => { s.outline.on = true; s.rotation = [1, 0, 0]; }), label);
    });
    for (const backing of ['base', 'art'] as const) {
      it(`${label}: clicker, ${backing} backing`, async () => {
        await expectSlicerClean(g, settings((s) => { s.make = 'clicker'; s.clicker.backing = backing; }), label);
      });
    }
  }

  it('potion with heights by brightness', async () => {
    const img = await decodeImage(new Uint8Array(readFileSync(new URL('./fixtures/potion.png', import.meta.url))));
    const g = applyHeightMode(toGrid(downsampleNearest(img, detectScale(img)), 16), { mode: 'brightness', min: 1, max: 4, darkHigh: true });
    await expectSlicerClean(g, DEFAULTS, 'potion');
  });
});
