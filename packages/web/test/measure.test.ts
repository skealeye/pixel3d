import { describe, expect, it } from 'vitest';
import { Pace, cornersNear, pickOrder, span, spanText, type Near, type Vec3 } from '../src/viewport/measure';

/** Column-major 4×4: scale then translate. */
const matrix = (t: Vec3 = [0, 0, 0], s: Vec3 = [1, 1, 1]) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, t[0], t[1], t[2], 1];

describe('span', () => {
  it('gives the straight distance and how far apart the ends are each way', () => {
    expect(span([0, 0, 0], [3, 4, 12])).toEqual({ mm: 13, x: 3, y: 4, z: 12 });
  });

  it('is the same whichever end comes first', () => {
    expect(span([3, 4, 12], [0, 0, 0])).toEqual({ mm: 13, x: 3, y: 4, z: 12 });
    expect(span([-1, 5, 2], [2, 1, 2])).toEqual({ mm: 5, x: 3, y: 4, z: 0 });
  });
});

describe('spanText', () => {
  const s = span([0, 0, 0], [3, 4, 12]);

  it('in mm leads with mm, and splits the distance in mm', () => {
    expect(spanText(s, 'mm')).toEqual({ main: '13.0 mm · 0.51 in', split: 'width 3.0 · height 4.0 · thickness 12.0 mm' });
  });

  it('in inches leads with inches, and splits the distance in inches', () => {
    expect(spanText(s, 'in')).toEqual({ main: '0.51 in · 13.0 mm', split: 'width 0.12 · height 0.16 · thickness 0.47 in' });
  });

  it('shows no minus sign for a part that is a hair off zero', () => {
    expect(spanText(span([0, 0, 0], [40, 0.00000002, 0]), 'mm').split).toBe('width 40.0 · height 0.0 · thickness 0.0 mm');
  });
});

/** A camera looking down -z from the origin: a point `d` in front of it is drawn at x / d, y / d of the half view. */
const LENS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0];
/** Corners near a spot of a 200 × 200 px view. */
function near(pos: ArrayLike<number>, at: [number, number], reach: number, world: ArrayLike<number> = matrix(), keep?: (x: number, y: number, z: number) => boolean) {
  const out: Near[] = [];
  cornersNear(pos, world, LENS, 200, 200, at, reach, keep, out);
  return out;
}

describe('cornersNear', () => {
  // at depth 2: (0, 0) is drawn at the middle (100, 100), (0.2, 0) 10 px to the right, (0, 0.4) 20 px up
  const pos = [0, 0, -2, 0.2, 0, -2, 0, 0.4, -2];

  it('finds the corners drawn within reach of the spot, with how far off they are drawn and how deep they lie', () => {
    const got = near(pos, [104, 100], 8);
    expect(got.map((n) => n.point)).toEqual([[0, 0, -2], [0.2, 0, -2]]);
    expect(got[0]!.px).toBeCloseTo(4, 9);
    expect(got[1]!.px).toBeCloseTo(6, 9);
    expect(got[0]!.depth).toBeCloseTo(2, 9);
    // up on the page is a smaller y
    expect(near(pos, [100, 82], 5).map((n) => n.point)).toEqual([[0, 0.4, -2]]);
  });

  it('goes by the distance on screen, not in space: a far corner straight behind the spot counts, a near one drawn to the side does not', () => {
    // (0, 0, -50) is drawn at the middle too; (0.5, 0, -2) is 0.5 mm from the first corner but drawn 25 px off
    expect(near([0, 0, -50, 0.5, 0, -2], [100, 100], 8).map((n) => n.point)).toEqual([[0, 0, -50]]);
  });

  it('finds none at or beyond reach, and none behind the camera', () => {
    expect(near(pos, [110, 100], 10).map((n) => n.point)).toEqual([[0.2, 0, -2]]);
    expect(near([0, 0, 2], [100, 100], 50)).toEqual([]);
    expect(near([0, 0, 0], [100, 100], 50)).toEqual([]);
  });

  it('places the corners with the matrix first', () => {
    // twice as wide and 1 further away: (0.2, 0, -2) is at (0.4, 0, -3), drawn 13.3 px right of the middle
    const got = near(pos, [113, 100], 1, matrix([0, 0, -1], [2, 1, 1]));
    expect(got).toHaveLength(1);
    expect(got[0]!.point[0]).toBeCloseTo(0.4, 9);
    expect(got[0]!.point[2]).toBeCloseTo(-3, 9);
    expect(got[0]!.depth).toBeCloseTo(3, 9);
  });

  it('skips the corners `keep` turns down, and adds to what is already found', () => {
    const out: Near[] = [{ point: [9, 9, 9], px: 1, depth: 1 }];
    cornersNear(pos, matrix(), LENS, 200, 200, [104, 100], 8, (x) => x > 0.1, out);
    expect(out.map((n) => n.point)).toEqual([[9, 9, 9], [0.2, 0, -2]]);
  });

  it('reads typed arrays, as three keeps them', () => {
    expect(near(new Float32Array([0, 0, -2]), [100, 100], 1, new Float32Array(matrix()))).toEqual([{ point: [0, 0, -2], px: 0, depth: 2 }]);
  });
});

describe('pickOrder', () => {
  const n = (point: Vec3, px: number, depth: number): Near => ({ point, px, depth });

  it('puts the corner drawn nearest first', () => {
    expect(pickOrder([n([1, 0, 0], 9, 5), n([2, 0, 0], 2, 50), n([3, 0, 0], 5, 1)], 9).map((c) => c.point[0])).toEqual([2, 3, 1]);
  });

  it('of corners drawn on the same spot, the one nearer the camera comes first', () => {
    // straight down a vertical edge: the top corner and the bottom corner are drawn within half a pixel of each other
    expect(pickOrder([n([0, 0, 0], 3.2, 90), n([0, 0, 6], 3.4, 84), n([5, 0, 0], 1, 99)], 9).map((c) => c.point)).toEqual([[5, 0, 0], [0, 0, 6], [0, 0, 0]]);
  });

  it('keeps one of the corners that parts share, and no more than the limit', () => {
    const got = pickOrder([n([1, 2, 3], 4, 10), n([1, 2, 3.00001], 4, 10), n([7, 7, 7], 6, 10), n([8, 8, 8], 7, 10)], 2);
    expect(got.map((c) => c.point)).toEqual([[1, 2, 3], [7, 7, 7]]);
  });

  it('leaves the list it was given alone', () => {
    const list = [n([1, 0, 0], 9, 5), n([2, 0, 0], 2, 5)];
    pickOrder(list, 5);
    expect(list.map((c) => c.px)).toEqual([9, 2]);
  });
});

describe('Pace', () => {
  it('rests four times as long as the work took, so slow work never fills the page\'s time', () => {
    const p = new Pace();
    expect(p.ready(0)).toBe(true);
    // 30 ms of work that ended at 130
    p.ran(100, 130);
    expect(p.ready(131)).toBe(false);
    expect(p.wait(131)).toBe(119);
    expect(p.ready(249)).toBe(false);
    expect(p.ready(250)).toBe(true);
    expect(p.wait(250)).toBe(0);
  });

  it('quick work needs no rest worth the name', () => {
    const p = new Pace();
    p.ran(100, 100.5);
    expect(p.ready(102.5)).toBe(true);
    expect(p.wait(101)).toBeCloseTo(1.5, 9);
  });
});
