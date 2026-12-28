import { describe, expect, it } from 'vitest';
import { nearestVertex, snapReach, span, spanText, type Vec3 } from '../src/viewport/measure';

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

describe('snapReach', () => {
  it('is how many mm the pixels cover at that depth', () => {
    // a 90° view 100 mm away is 200 mm tall: 1000 px show 200 mm, so 10 px show 2 mm
    expect(snapReach(100, 90, 1000, 10)).toBeCloseTo(2, 10);
    expect(snapReach(50, 90, 1000, 10)).toBeCloseTo(1, 10);
  });
});

describe('nearestVertex', () => {
  const pos = [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 5];

  it('picks the nearest corner within reach', () => {
    expect(nearestVertex(pos, matrix(), [9, 1, 0], 3)).toEqual({ point: [10, 0, 0], dist: Math.SQRT2 });
    expect(nearestVertex(pos, matrix(), [1, 9, 5], 3)!.point).toEqual([0, 10, 5]);
  });

  it('finds none at or beyond reach', () => {
    expect(nearestVertex(pos, matrix(), [5, 5, 0], 3)).toBeNull();
    expect(nearestVertex(pos, matrix(), [8, 0, 0], 2)).toBeNull();
    expect(nearestVertex(pos, matrix(), [8, 0, 0], 2.001)!.point).toEqual([10, 0, 0]);
  });

  it('measures after the matrix has placed and scaled the corners', () => {
    // corners twice as far apart in x and moved up by 3: (10, 0, 0) is at (20, 0, 3)
    expect(nearestVertex(pos, matrix([0, 0, 3], [2, 1, 1]), [19, 0, 3], 2)).toEqual({ point: [20, 0, 3], dist: 1 });
    expect(nearestVertex(pos, matrix([0, 0, 3], [2, 1, 1]), [10, 0, 0], 2)).toBeNull();
  });

  it('skips the corners `keep` turns down', () => {
    const front = (_x: number, y: number) => y < 5;
    expect(nearestVertex(pos, matrix(), [9, 9, 0], 3)!.point).toEqual([10, 10, 0]);
    expect(nearestVertex(pos, matrix(), [9, 9, 0], 3, front)).toBeNull();
    expect(nearestVertex(pos, matrix(), [9, 9, 0], 20, front)!.point).toEqual([10, 0, 0]);
  });

  it('reads typed arrays, as three keeps them', () => {
    expect(nearestVertex(new Float32Array(pos), new Float32Array(matrix()), [0.5, 0, 0], 1)).toEqual({ point: [0, 0, 0], dist: 0.5 });
  });
});
