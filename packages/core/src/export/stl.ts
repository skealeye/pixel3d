import type { Model, Part } from '../mesh';
import { initManifold } from '../manifold';

export type Mesh = Part['mesh'];

/** The model's printed objects in part order, each with its file/object name: `name`, or `name_front` etc. */
export function objectsOf(model: Model, name: string): { name: string; parts: Part[] }[] {
  const out: { name: string; object: Part['object']; parts: Part[] }[] = [];
  for (const p of model.parts) {
    let o = out.find((x) => x.object === p.object);
    if (!o) out.push((o = { name: p.object === 'main' ? name : `${name}_${p.object}`, object: p.object, parts: [] }));
    o.parts.push(p);
  }
  return out.map(({ name, parts }) => ({ name, parts }));
}

/** How far `apart` moves a vertex, mm: some 30 float steps at 300 mm, and a fiftieth of the thinnest line a printer lays. */
export const APART = 0.001;

/** Directions for vertices that still share a position after a round of `apart`, by their place among those that share it. */
const SPARE = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];

/**
 * The mesh with no two vertices at one position. Where solids touch only along a line or at a point (pixels that meet
 * at a corner), Manifold keeps their surfaces separate, each with its own vertices at the shared positions. A slicer
 * joins vertices by position, finds four triangles on one edge and reports non-manifold edges. So every vertex that
 * shares its position moves `APART` into the corner its own triangles make (the mean direction of their edges from
 * it; when they lie in one plane, against their normal), which leaves a hairline between the surfaces. The triangles
 * stay as they are, so a mesh that is manifold by vertex index, as Manifold's are, is then manifold by position too.
 */
export function apart(mesh: Mesh): Mesh {
  const v = Float32Array.from(mesh.vertProperties), t = mesh.triVerts, n = v.length / 3;
  const order = new Uint32Array(n).map((_, i) => i);
  const byPosition = (a: number, b: number) => v[3 * a]! - v[3 * b]! || v[3 * a + 1]! - v[3 * b + 1]! || v[3 * a + 2]! - v[3 * b + 2]!;
  for (let round = 0; round < 4; round++) {
    // place[i]: 0 for a vertex alone at its position, else its place (from 1) among those that share it
    order.sort(byPosition);
    const place = new Uint32Array(n);
    let shared = false;
    for (let i = 1; i < n; i++) {
      const a = order[i - 1]!, b = order[i]!;
      if (byPosition(a, b) !== 0) continue;
      place[b] = (place[a] ||= 1) + 1;
      shared = true;
    }
    if (!shared) break;
    // per shared vertex: the sum of the unit edges from it, the sum of its triangles' normals, and twice their area
    const edges = new Float64Array(3 * n), normal = new Float64Array(3 * n), area = new Float64Array(n);
    for (let i = 0; i < t.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const p = 3 * t[i + j]!, q = 3 * t[i + (j + 1) % 3]!, r = 3 * t[i + (j + 2) % 3]!;
        if (!place[p / 3]) continue;
        const ux = v[q]! - v[p]!, uy = v[q + 1]! - v[p + 1]!, uz = v[q + 2]! - v[p + 2]!, ul = Math.hypot(ux, uy, uz) || 1;
        const wx = v[r]! - v[p]!, wy = v[r + 1]! - v[p + 1]!, wz = v[r + 2]! - v[p + 2]!, wl = Math.hypot(wx, wy, wz) || 1;
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        edges[p]! += ux / ul + wx / wl; edges[p + 1]! += uy / ul + wy / wl; edges[p + 2]! += uz / ul + wz / wl;
        normal[p]! += nx; normal[p + 1]! += ny; normal[p + 2]! += nz;
        area[p / 3]! += Math.hypot(nx, ny, nz);
      }
    }
    for (let i = 0; i < n; i++) {
      if (!place[i]) continue;
      const p = 3 * i;
      const flat = Math.hypot(normal[p]!, normal[p + 1]!, normal[p + 2]!) > 0.99 * area[i]!;
      let d = flat ? [-normal[p]!, -normal[p + 1]!, -normal[p + 2]!] : [edges[p]!, edges[p + 1]!, edges[p + 2]!];
      let len = Math.hypot(...d);
      if (round > 0 || !(len > 0)) { d = SPARE[place[i]! % SPARE.length]!; len = 1; }
      for (let k = 0; k < 3; k++) v[p + k]! += APART * d[k]! / len;
    }
  }
  return { vertProperties: v, triVerts: t };
}

/**
 * All the parts as one watertight body: a manifold union, so shared faces between colors disappear, then `apart`,
 * so it is also watertight for a program that joins vertices by position.
 */
export async function unionParts(parts: Part[]): Promise<Mesh> {
  const { Manifold, Mesh } = await initManifold();
  const solids = parts.map((p) => new Manifold(new Mesh({ numProp: 3, vertProperties: p.mesh.vertProperties, triVerts: p.mesh.triVerts })));
  const u = Manifold.union(solids);
  try {
    const m = u.getMesh();
    return apart({ vertProperties: m.vertProperties, triVerts: m.triVerts });
  } finally {
    u.delete();
    for (const s of solids) s.delete();
  }
}

/** Binary STL of the given meshes, coordinates unchanged (mm). */
export function stlBytes(meshes: Mesh[]): Uint8Array {
  const n = meshes.reduce((k, m) => k + m.triVerts.length / 3, 0);
  const bytes = new Uint8Array(84 + 50 * n);
  bytes.set(new TextEncoder().encode('pixel3d binary STL, mm'));
  const dv = new DataView(bytes.buffer);
  dv.setUint32(80, n, true);
  let at = 84;
  for (const { vertProperties: v, triVerts: t } of meshes) {
    for (let i = 0; i < t.length; i += 3) {
      const a = 3 * t[i]!, b = 3 * t[i + 1]!, c = 3 * t[i + 2]!;
      const ux = v[b]! - v[a]!, uy = v[b + 1]! - v[a + 1]!, uz = v[b + 2]! - v[a + 2]!;
      const wx = v[c]! - v[a]!, wy = v[c + 1]! - v[a + 1]!, wz = v[c + 2]! - v[a + 2]!;
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      for (const f of [nx, ny, nz, v[a]!, v[a + 1]!, v[a + 2]!, v[b]!, v[b + 1]!, v[b + 2]!, v[c]!, v[c + 1]!, v[c + 2]!]) {
        dv.setFloat32(at, f, true);
        at += 4;
      }
      at += 2; // attribute byte count, 0
    }
  }
  return bytes;
}

/**
 * Single-color binary STL, one file per printed object (`name.stl`, or `name_front.stl` / `name_back.stl`,
 * `name_cap.stl` / `name_body.stl`). Each file is one watertight body: the manifold union of that object's
 * parts, so a keychain ring with no base is joined to the outline. `mono` changes nothing here (STL has no color).
 */
export async function toSTL(model: Model, opts: { mono: boolean; name?: string }): Promise<{ name: string; bytes: Uint8Array }[]> {
  const out: { name: string; bytes: Uint8Array }[] = [];
  for (const o of objectsOf(model, opts.name ?? 'model')) {
    out.push({ name: `${o.name}.stl`, bytes: stlBytes([await unionParts(o.parts)]) });
  }
  return out;
}
