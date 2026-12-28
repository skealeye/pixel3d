import { MM_PER_IN, fmt, toUnit, type Unit } from '../units';

/** The Measure tool's arithmetic (no three.js): the distance between two points, its text, and corner snapping. */
export type Vec3 = [number, number, number];

/** A click this near a model corner on screen lands on the corner, px. */
export const SNAP_PX = 12;
/** How many of the corners nearest the cursor are checked for being in view before the click is left where it hit. */
export const SNAP_TRIES = 6;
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

/** A corner of the model near the cursor: where it is (world space), how far from the cursor it is drawn, px, and how deep it lies in the view, mm. */
export interface Near { point: Vec3; px: number; depth: number }

/**
 * Adds to `out` the corners drawn strictly within `reach` px of the spot `at` in a view of `w` × `h` px. `pos` holds
 * the corners as x, y, z triples, `world` places them in world space and `clip` is the camera's projection × view
 * (both 4×4, column-major, as three keeps a matrix). Corners behind the camera are left out, and so are those `keep`
 * turns down (Cut view's hidden half).
 *
 * The distance is the one on screen, as the eye judges "near": a distance in space would reach further along a face
 * seen at a slant, and would find corners hidden a little way under the surface.
 */
export function cornersNear(
  pos: ArrayLike<number>, world: ArrayLike<number>, clip: ArrayLike<number>, w: number, h: number,
  at: readonly [number, number], reach: number, keep: ((x: number, y: number, z: number) => boolean) | undefined, out: Near[],
): void {
  const m = world, c = clip;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const vx = pos[i]!, vy = pos[i + 1]!, vz = pos[i + 2]!;
    const x = m[0]! * vx + m[4]! * vy + m[8]! * vz + m[12]!;
    const y = m[1]! * vx + m[5]! * vy + m[9]! * vz + m[13]!;
    const z = m[2]! * vx + m[6]! * vy + m[10]! * vz + m[14]!;
    const depth = c[3]! * x + c[7]! * y + c[11]! * z + c[15]!;
    if (!(depth > 0)) continue;
    const sx = ((c[0]! * x + c[4]! * y + c[8]! * z + c[12]!) / depth + 1) / 2 * w;
    const sy = (1 - (c[1]! * x + c[5]! * y + c[9]! * z + c[13]!) / depth) / 2 * h;
    const px = Math.hypot(sx - at[0], sy - at[1]);
    if (px < reach && (!keep || keep(x, y, z))) out.push({ point: [x, y, z], px, depth });
  }
}

/**
 * The order to try the corners in: the one drawn nearest the cursor first; of corners drawn on the same spot (within
 * half a pixel: a vertical edge seen from above), the one nearer the camera first. A corner that parts share is kept
 * once, and at most `limit` come back.
 */
export function pickOrder(found: readonly Near[], limit: number): Near[] {
  const list = [...found].sort((a, b) => a.px - b.px), out: Near[] = [];
  for (let i = 0; i < list.length && out.length < limit;) {
    let j = i + 1;
    while (j < list.length && list[j]!.px - list[i]!.px <= 0.5) j++;
    for (const n of list.slice(i, j).sort((a, b) => a.depth - b.depth)) {
      const twin = out.some((o) => Math.abs(o.point[0] - n.point[0]) < 1e-4 && Math.abs(o.point[1] - n.point[1]) < 1e-4 && Math.abs(o.point[2] - n.point[2]) < 1e-4);
      if (!twin && out.length < limit) out.push(n);
    }
    i = j;
  }
  return out;
}

/**
 * Keeps slow work from filling the page's time: after each run it rests four times as long as the run took. (The dot
 * under the cursor is a pick through every triangle of the model, a few ms for most pictures and far more for the
 * largest.) Times are ms, as `performance.now()` gives them.
 */
export class Pace {
  private until = 0;
  ready(now: number): boolean { return now >= this.until; }
  /** How long until it may run again, ms. */
  wait(now: number): number { return Math.max(0, this.until - now); }
  ran(start: number, end: number) { this.until = end + 4 * (end - start); }
}
