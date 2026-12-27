import { describe, expect, it } from 'vitest';
import { DEFAULTS, type Edit, type Settings } from '@pixel3d/core';
import { blankSource, compactEdits, computeGrid } from '../src/pipeline';

const RANDOM: Settings = { ...DEFAULTS, heights: { ...DEFAULTS.heights, mode: 'random' } };
const BRIGHT: Settings = { ...DEFAULTS, heights: { ...DEFAULTS.heights, mode: 'brightness' } };

/** What a drawn `w` × `h` canvas shows after `edits`: its cells and its colors, in order, with their heights. */
function drawn(w: number, h: number, edits: Edit[], s: Settings = DEFAULTS) {
  const r = computeGrid(blankSource(w, h), s, edits);
  if ('error' in r) throw new Error(r.error);
  return { cells: [...r.grid.cells], palette: r.grid.palette.map((p) => `${p.hex} ${p.height}`) };
}
const paint = (x: number, y: number, hex: string | null): Edit => ({ kind: 'paint', x, y, hex });
const R = '#ff0000', G = '#00ff00', B = '#0000ff';

describe('compactEdits', () => {
  it('paints each filled pixel once: erased and painted-over pixels are gone', () => {
    const edits = [paint(0, 0, R), paint(0, 0, B), paint(1, 0, R), paint(1, 0, null), paint(2, 2, G)];
    expect(compactEdits(4, 4, edits)).toEqual([paint(0, 0, B), paint(2, 2, G)]);
  });

  it('redraws the same picture after recolors, deletes and heights set by hand', () => {
    const edits: Edit[] = [
      paint(0, 0, R), paint(1, 0, G), paint(2, 0, B), paint(3, 0, '#101010'),
      { kind: 'height', hex: R, h: 3 },
      { kind: 'recolor', from: R, to: '#ffaa00' }, // the height set for red follows it
      { kind: 'height', hex: G, h: 7 },
      { kind: 'delete', hex: G }, // its pixel joins the nearest color, and its height is forgotten
      { kind: 'add', hex: '#123456' }, // a color no pixel uses
      { kind: 'recolor', from: B, to: '#101010' }, // a merge
      paint(1, 1, G), paint(1, 1, null),
      { kind: 'height', hex: '#101010', h: 2 }, { kind: 'height', hex: '#101010', h: 2.5 },
    ];
    const compact = compactEdits(4, 4, edits);
    for (const s of [DEFAULTS, RANDOM, BRIGHT]) expect(drawn(4, 4, compact, s)).toEqual(drawn(4, 4, edits, s));
    // every filled pixel once, then one height for each color that has one
    expect(compact.filter((e) => e.kind === 'paint')).toHaveLength(4);
    expect(compact.filter((e) => e.kind === 'height')).toEqual([{ kind: 'height', hex: '#ffaa00', h: 3 }, { kind: 'height', hex: '#101010', h: 2.5 }]);
  });

  it('keeps a height set by hand for a color that is gone, for when it is painted again', () => {
    const edits: Edit[] = [paint(0, 0, R), { kind: 'height', hex: R, h: 5 }, paint(0, 0, null), paint(1, 1, B)];
    const again = paint(2, 2, R);
    const height = (list: Edit[]) => drawn(4, 4, [...list, again]).palette.find((p) => p.startsWith(R));
    expect(height(edits)).toBe(`${R} 5`);
    expect(height(compactEdits(4, 4, edits))).toBe(`${R} 5`);
  });

  it('is no longer than the filled pixels, however many strokes drew them', () => {
    const all = (hex: string | null) => Array.from({ length: 64 }, (_, k) => paint(k % 8, Math.floor(k / 8), hex));
    const edits: Edit[] = [];
    for (let round = 0; round < 50; round++) edits.push(...all(round % 2 ? R : B), ...all(null));
    edits.push(paint(1, 1, G), paint(2, 1, G), paint(5, 6, R));
    expect(edits).toHaveLength(6403);
    const compact = compactEdits(8, 8, edits);
    expect(compact).toHaveLength(3);
    expect(drawn(8, 8, compact)).toEqual(drawn(8, 8, edits));
  });

  it('an empty drawing compacts to nothing', () => {
    expect(compactEdits(8, 8, [paint(1, 1, R), paint(1, 1, null)])).toEqual([]);
  });

  it('redraws the same picture for random edits of every kind, in every height mode', () => {
    // a small fixed-seed generator, so a failure repeats
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const colors = [R, G, B, '#ffff00', '#00ffff', '#808080'];
    const color = () => colors[rnd(colors.length)]!;
    for (let run = 0; run < 200; run++) {
      const edits: Edit[] = [];
      for (let n = 0, len = 5 + rnd(60); n < len; n++) {
        const k = rnd(20);
        if (k < 11) edits.push(paint(rnd(5), rnd(5), color()));
        else if (k < 14) edits.push(paint(rnd(5), rnd(5), null));
        else if (k < 16) edits.push({ kind: 'recolor', from: color(), to: color() });
        else if (k < 17) edits.push({ kind: 'delete', hex: color() });
        else if (k < 19) edits.push({ kind: 'height', hex: color(), h: 1 + rnd(8) / 2 });
        else edits.push({ kind: 'add', hex: color() });
      }
      const compact = compactEdits(5, 5, edits);
      for (const s of [DEFAULTS, RANDOM, BRIGHT]) expect(drawn(5, 5, compact, s), `run ${run}`).toEqual(drawn(5, 5, edits, s));
      const filled = drawn(5, 5, edits).cells.filter((v) => v >= 0).length;
      expect(compact.filter((e) => e.kind === 'paint')).toHaveLength(filled);
    }
  });
});
