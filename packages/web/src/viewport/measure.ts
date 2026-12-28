import { MM_PER_IN, fmt, toUnit, type Unit } from '../units';

/** The Measure tool's arithmetic (no three.js): the distance between two points, its text, and corner snapping. */
export type Vec3 = [number, number, number];

/** A click this near a model corner on screen lands on the corner, px. */
export const SNAP_PX = 12;
/** A press that moves further than this is a drag (it turns the view), px. */
export const TAP_PX = 4;

/** The straight distance between two points, mm, and how far apart they are along each axis. */
export interface Span { mm: number; x: number; y: number; z: number }

export function span(a: Vec3, b: Vec3): Span {
  const x = Math.abs(b[0] - a[0]), y = Math.abs(b[1] - a[1]), z = Math.abs(b[2] - a[2]);
  return { mm: Math.hypot(x, y, z), x, y, z };
}

/**
 * The readout: the distance in both units, the chosen one first, then the split in the chosen unit. Width, height and
 * thickness are the model's own x, y and z (the picture's width and height, and through it).
 */
export function spanText(s: Span, unit: Unit): { main: string; split: string } {
  const mm = `${fmt(s.mm, 'mm')} mm`, inch = `${fmt(s.mm / MM_PER_IN, 'in')} in`;
  const part = (v: number) => fmt(toUnit(v, unit), unit);
  return {
    main: unit === 'in' ? `${inch} · ${mm}` : `${mm} · ${inch}`,
    split: `width ${part(s.x)} · height ${part(s.y)} · thickness ${part(s.z)} ${unit}`,
  };
}

/** How many mm `px` pixels cover, `depth` mm in front of a camera with a vertical view of `fovDeg` on `viewHeightPx`. */
export function snapReach(depth: number, fovDeg: number, viewHeightPx: number, px: number): number {
  return (px * 2 * depth * Math.tan((fovDeg * Math.PI) / 360)) / viewHeightPx;
}

/**
 * The corner nearest to `p`, strictly nearer than `reach`. `pos` holds the corners as x, y, z triples and `m` (a 4×4,
 * column-major, as three keeps a matrix) places them in `p`'s space. `keep` turns corners down (Cut view's hidden half).
 */
export function nearestVertex(
  pos: ArrayLike<number>, m: ArrayLike<number>, p: Vec3, reach: number, keep?: (x: number, y: number, z: number) => boolean,
): { point: Vec3; dist: number } | null {
  let best = reach * reach, point: Vec3 | null = null;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const vx = pos[i]!, vy = pos[i + 1]!, vz = pos[i + 2]!;
    const x = m[0]! * vx + m[4]! * vy + m[8]! * vz + m[12]!;
    const y = m[1]! * vx + m[5]! * vy + m[9]! * vz + m[13]!;
    const z = m[2]! * vx + m[6]! * vy + m[10]! * vz + m[14]!;
    const d = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
    if (d < best && (!keep || keep(x, y, z))) { best = d; point = [x, y, z]; }
  }
  return point ? { point, dist: Math.sqrt(best) } : null;
}
