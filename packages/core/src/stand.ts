import type { Grid } from './grid';
import type { Settings } from './settings';
import type { ManifoldToplevel } from './manifold';
import { opaqueBox, pixelSize } from './mesh';
import { lowestUsed } from './shapes';

type Wasm = ManifoldToplevel;
type Manifold = InstanceType<Wasm['Manifold']>;
type CrossSection = InstanceType<Wasm['CrossSection']>;
type Keep = <T extends { delete(): void }>(o: T) => T;

/** Peg slot numbers, mm (spec 2026-12-29-stand-design.md). */
export const STAND = {
  /** Widest peg, and the narrowest worth making. */
  width: 5, minWidth: 2,
  /** Deepest slot, and the shallowest that holds. */
  deep: 6, minDeep: 2,
  /** Model left in front of, behind and beside a slot. */
  wall: 0.8,
  /** Model left above a slot. */
  roof: 1.2,
  /** Thickest and thinnest peg. */
  thick: 4, minThick: 0.8,
  /** A model at least this thick gets pegs that don't snap easily. */
  sturdy: 4,
  /** A peg stops this far short of the end of its slot, so the art rests on the stand and not on the peg. */
  tip: 0.5,
  /** How much wider than its peg a post is, and its clearance to the art. */
  post: 3, clear: 0.2,
  /** Gap between the model and the stand as printed. */
  apart: 8,
};
/** Past any model, either way. */
const REACH = 1000;
/** A neighbouring pixel column may hang this far below a slot's own edge and still be cut by it. */
const LOWER = 3;

/**
 * One hole and its peg, in the model frame (mm; X right, Y up the image, Z out of it). Two halves: the glued model, its
 * glue plane at z = 0; the slot is centered there, so each half carries half of it as a groove in its glue face.
 */
export interface Peg {
  /** False when there is no room for a hole here: none is cut, and it has no peg. */
  ok: boolean;
  /** Why not: the model is too thin, or the art too small around it. */
  why: 'thin' | 'room' | null;
  /** The slot's middle, and the art's bottom edge there. */
  x: number; edge: number;
  /** The peg's width; the slot is `fit` wider on each side. */
  w: number;
  /** How far the slot goes up into the art. */
  depth: number;
  /** The slot's extent through the thickness. */
  z0: number; z1: number;
  /** The model's extent through the thickness there. */
  back: number; front: number;
}

/** A stand holds an upright picture: not a clicker. */
export const standOn = (s: Settings) => s.stand.on && s.make === 'model';

/** The holes for these settings, in the order of `stand.at`, or the automatic ones (left to right) when it is empty. */
export function standPegs(g: Grid, s: Settings): Peg[] {
  const box = standOn(s) ? opaqueBox(g) : null;
  if (!box) return [];
  const px = pixelSize(s, box);
  /** Palette index at column c, row r up from the bottom of the box; -1 outside it. */
  const at = (c: number, r: number) => (c < 0 || r < 0 || c >= box.w || r >= box.h ? -1 : g.cells[(g.h - 1 - box.y0 - r) * g.w + box.x0 + c]!);
  const bottom = Array.from({ length: box.w }, (_, c) => { for (let r = 0; r < box.h; r++) if (at(c, r) >= 0) return r; return -1; });
  const used = bottom.flatMap((r, c) => (r < 0 ? [] : [c]));
  const bt = s.base.enabled ? s.base.height : 0, ring = s.outline.on ? lowestUsed(g) : Infinity;
  const { wall, roof } = STAND, fit = s.stand.fit, far = Math.ceil((STAND.width + 2) / px.x) + 1;

  const peg = (x: number): Peg => {
    const want = Math.floor(x / px.x);
    const c = used.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
    x = Math.min((c + 1) * px.x, Math.max(c * px.x, x));
    const r = bottom[c]!, edge = r * px.y;
    // go up row by row: the slot may be as wide as the art is in every row it passes, so deeper can mean narrower
    let lo = c - far, hi = c + far, best = { score: -1, w: 0, depth: 0, x, rows: 1 };
    for (let n = 1; at(c, r + n - 1) >= 0; n++) {
      const inArt = (k: number) => at(k, r + n - 1) >= 0 && bottom[k]! * px.y >= edge - LOWER;
      let a = c, b = c;
      while (a > lo && inArt(a - 1)) a--;
      while (b < hi && inArt(b + 1)) b++;
      lo = a; hi = b;
      const depth = Math.min(STAND.deep, n * px.y - roof), w = Math.min(STAND.width, (hi - lo + 1) * px.x - 2 * wall - 2 * fit);
      const score = Math.min(depth / STAND.minDeep, w / STAND.minWidth) < 1 ? 0 : (depth / STAND.deep) * (w / STAND.width);
      if (score > best.score) {
        const half = w / 2 + fit + wall;
        best = { score, w, depth, x: Math.min((hi + 1) * px.x - half, Math.max(lo * px.x + half, x)), rows: n };
      }
      if (n * px.y >= STAND.deep + roof) break;
    }
    // the thinnest the model gets where the slot runs
    let low = ring;
    const reach = Math.max(best.w, 0) / 2 + fit;
    for (let k = Math.max(0, Math.floor((best.x - reach) / px.x)); k <= Math.min(box.w - 1, Math.floor((best.x + reach) / px.x)); k++)
      for (let j = 0; j < r + best.rows; j++) { const v = at(k, j); if (v >= 0) low = Math.min(low, g.palette[v]!.height); }
    const under = s.sides.heightsOn === 'both' ? low : s.heights.h, halves = s.sides.mode === 'halves';
    const front = halves ? bt / 2 + low : bt + low, back = halves ? -(bt / 2 + under) : s.sides.mode === 'solid' ? -under : 0;
    // halves: as much on either side of the glue plane, as far as the thinner half allows
    const room = halves ? 2 * Math.min(front, -back) : front - back, mid = halves ? 0 : (front + back) / 2;
    const slot = Math.min(room - 2 * wall, STAND.thick + 2 * fit);
    const why = slot - 2 * fit < STAND.minThick - 1e-9 ? 'thin' : best.score <= 0 ? 'room' : null;
    return { ok: !why, why, x: why === 'room' ? x : best.x, edge, w: best.w, depth: best.depth, z0: mid - slot / 2, z1: mid + slot / 2, back, front };
  };
  if (s.stand.at.length) return s.stand.at.map((f) => peg(f * box.w * px.x));

  // automatic: one hole each side of the center of mass, a quarter of the width out, on low and roomy parts of the edge
  const cx = centerX(g, s), W = box.w * px.x;
  const all = used.map((c) => peg((c + 0.5) * px.x));
  const good = all.filter((p) => p.ok).length ? all.filter((p) => p.ok) : all;
  const cost = (p: Peg, to: number) => Math.abs(p.x - to) + p.edge + 2 * (STAND.width - p.w) + 2 * (STAND.deep - p.depth);
  const pick = (from: Peg[], to: number) => from.reduce<Peg | null>((a, b) => (!a || cost(b, to) < cost(a, to) - 1e-9 ? b : a), null);
  const clearOf = (a: Peg) => (p: Peg) => Math.abs(p.x - a.x) >= (p.w + a.w) / 2 + 2 * fit + 2 * wall;
  const left = pick(good.filter((p) => p.x <= cx), cx - W / 4), first = left ?? pick(good, cx)!;
  const second = pick(good.filter((p) => (left ? p.x > cx : true)).filter(clearOf(first)), left ? cx + W / 4 : first.x + W / 2)
    ?? pick(good.filter(clearOf(first)), cx);
  return [first, ...(second ? [second] : [])].sort((a, b) => a.x - b.x);
}

/** Where holes would be stored in `stand.at` to keep these. */
export function pegFractions(pegs: Peg[], g: Grid, s: Settings): number[] {
  const box = opaqueBox(g);
  if (!box) return [];
  const w = box.w * pixelSize(s, box).x;
  return pegs.map((p) => Math.round(Math.min(1, Math.max(0, p.x / w)) * 1e6) / 1e6);
}

/** What to tell the user about these holes. */
export function standWarnings(pegs: Peg[], s: Settings): string[] {
  const out: string[] = [];
  if (pegs.some((p) => p.why === 'thin')) {
    const need = STAND.minThick + 2 * STAND.wall + 2 * s.stand.fit;
    out.push(`The model is too thin for stand pegs: it needs ${need.toFixed(1)} mm, and ${STAND.sturdy} mm is better. Make the base thicker.`);
  }
  pegs.forEach((p, i) => { if (p.why === 'room') out.push(`Stand hole ${i + 1} has no room there. Move it to a wider part of the bottom edge.`); });
  const thin = Math.min(...pegs.filter((p) => p.ok && p.front - p.back < STAND.sturdy - 1e-9).map((p) => p.z1 - p.z0 - 2 * s.stand.fit));
  if (Number.isFinite(thin)) out.push(`The stand's pegs are only ${thin.toFixed(1)} mm thick and could snap. Make the base thicker: the model should be ${STAND.sturdy} mm or more.`);
  return out;
}

/** The art's center of mass across, mm from its left edge. */
function centerX(g: Grid, s: Settings): number {
  const box = opaqueBox(g)!;
  let sum = 0, n = 0;
  g.cells.forEach((v, k) => { if (v >= 0) { sum += (k % g.w) + 0.5 - box.x0; n++; } });
  return (sum / n) * pixelSize(s, box).x;
}

/** The slots' footprints seen from the front, mm: what an Inside cavity keeps its wall from. */
export function slotShapes(wasm: Wasm, g: Grid, s: Settings): CrossSection[] {
  return standPegs(g, s).filter((p) => p.ok).map((p) => {
    const w = p.w + 2 * s.stand.fit, sq = wasm.CrossSection.square([w, REACH]);
    try { return sq.translate([p.x - w / 2, p.edge + p.depth - REACH]); } finally { sq.delete(); }
  });
}

/** The slots as solids to cut from the model (unrotated), or from each half. They run out through the bottom edge. */
export function slotCutters(wasm: Wasm, g: Grid, s: Settings): Manifold[] {
  return standPegs(g, s).filter((p) => p.ok).map((p) => box(wasm, p.x, p.w + 2 * s.stand.fit, p.edge + p.depth - REACH, p.edge + p.depth, p.z0, p.z1));
}

/** A box `w` wide about `x`. */
function box(wasm: Wasm, x: number, w: number, y0: number, y1: number, z0: number, z1: number): Manifold {
  const c = wasm.Manifold.cube([w, y1 - y0, z1 - z0]);
  try { return c.translate([x - w / 2, y0, z0]); } finally { c.delete(); }
}

/**
 * The stand as printed: slab on the bed at z = 0, pegs up, the art's X kept, the art's front toward -Y; null when no
 * hole has room. Move the unrotated model by rotating +90° about X and lifting its lowest point (`minY`) to the slab's
 * top to put it in place. `outline` is everything the model covers seen from the front, mm.
 */
export function buildStand(wasm: Wasm, g: Grid, s: Settings, outline: CrossSection, minY: number, keep: Keep): Manifold | null {
  const pegs = standPegs(g, s).filter((p) => p.ok);
  if (!pegs.length) return null;
  const { thickness: th, depth, fit } = s.stand, SINK = 0.5;
  const back = Math.min(...pegs.map((p) => p.back)), front = Math.max(...pegs.map((p) => p.front));
  const near = keep(keep(keep(outline.offset(STAND.clear, 'Miter', 2)).extrude(2 * REACH)).translate([0, 0, -REACH]));
  const up = pegs.flatMap((p) => {
    const post = keep(box(wasm, p.x, p.w + STAND.post, minY - SINK, Math.max(p.edge, minY), p.back, p.front));
    // the slab's top is level with the art's lowest point, so the part sunk into the slab is kept whole
    const root = keep(box(wasm, p.x, p.w, minY - SINK, p.edge + p.depth - STAND.tip, p.z0 + fit, p.z1 - fit));
    return [keep(post.subtract(near)), root];
  });
  const mid = (back + front) / 2;
  const risers = keep(keep(keep(wasm.Manifold.union(up)).rotate([90, 0, 0])).translate([0, mid, th - minY]));
  // wide enough for the pegs and the center of mass, with a foot beyond each
  const cx = centerX(g, s), x0 = Math.min(cx - 12, ...pegs.map((p) => p.x - p.w / 2 - 6)), x1 = Math.max(cx + 12, ...pegs.map((p) => p.x + p.w / 2 + 6));
  const d = Math.max(depth, front - back + 6), r = 3;
  const flat = keep(keep(wasm.CrossSection.square([x1 - x0 - 2 * r, d - 2 * r], true)).offset(r, 'Round', 2, 32));
  const slab = keep(keep(flat.extrude(th)).translate([(x0 + x1) / 2, 0, 0]));
  // a post cut by art hanging beside it can leave a loose scrap: only what stands on the slab is printed
  const bits = keep(slab.add(risers)).decompose().map(keep);
  return bits.reduce((a, b) => (b.volume() > a.volume() ? b : a));
}

/** Where the stand goes beside a model, as printed: at its right, or in front when that keeps the print more compact. */
export function besideModel(model: { min: number[]; max: number[] }, stand: { min: number[]; max: number[] }): [number, number] {
  const m = [0, 1].map((a) => model.max[a]! - model.min[a]!), t = [0, 1].map((a) => stand.max[a]! - stand.min[a]!);
  const right = Math.max(m[0]! + STAND.apart + t[0]!, m[1]!, t[1]!), below = Math.max(m[1]! + STAND.apart + t[1]!, m[0]!, t[0]!);
  const mid = (a: number) => (model.min[a]! + model.max[a]! - stand.min[a]! - stand.max[a]!) / 2;
  return right <= below ? [model.max[0]! + STAND.apart - stand.min[0]!, mid(1)] : [mid(0), model.min[1]! - STAND.apart - stand.max[1]!];
}
