// The painter's draw order: faces sorted on their mean depth, then every pair that overlaps on the page and
// is sorted the wrong way round put right. A face of a steep surface can lie wholly in front of a neighbor
// whose mean depth is nearer, so the sort alone paints the far one over it (Newell, Newell and Sancha's
// test, here as a sample at the overlap). Pure; depth is larger toward the viewer, drawn last.

import type { Placed } from "./graphics-3d-frame.ts";

/** A face's triangles on the page, each with its depth at the corners. */
export interface Facet {
  readonly triangles: readonly Triangle[];
}

interface Thing {
  readonly depth: number;
  readonly facet?: Facet;
}

/**
 * How many overlapping pairs are tested before the order is left as the mean-depth sort: the work is the
 * pairs of faces sharing a bit of the page, near linear in the faces for a surface (a few per face) and
 * quadratic for a heap of faces all over each other, which this caps.
 */
export const MAX_ORDER_PAIRS = 400_000;

/** Overlaps smaller than this (viewBox units squared) are neighbors touching along an edge, not one over the other. */
const MIN_OVERLAP_AREA = 1e-3;

/** A depth difference smaller than this (the unit cube's depth) is a tie: coplanar or touching faces keep their sorted order. */
const DEPTH_TIE = 1e-6;

type Triangle = readonly [Placed, Placed, Placed];

const cross = (a: Placed, b: Placed, c: Placed): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** `triangle` counter-clockwise (in the sign `cross` reads), or undefined when it has no area. */
const upright = (t: Triangle): Triangle | undefined => {
  const d = cross(t[0], t[1], t[2]);
  return Math.abs(d) < 1e-9 ? undefined : d > 0 ? t : [t[0], t[2], t[1]];
};

/** `subject` cut to the half plane left of `a -> b`, depth carried along. */
function cut(subject: readonly Placed[], a: Placed, b: Placed): Placed[] {
  const side = (p: Placed): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const out: Placed[] = [];
  subject.forEach((p, i) => {
    const q = subject[(i + 1) % subject.length]!;
    const [sp, sq] = [side(p), side(q)];
    if (sp >= 0) out.push(p);
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])]);
    }
  });
  return out;
}

/** The depth of the plane of `t` over the page point `(x, y)`. */
function planeDepth(t: Triangle, x: number, y: number): number {
  const [a, b, c] = t;
  const d = cross(a, b, c);
  const u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d;
  const v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d;
  return a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
}

/**
 * -1 when `a` lies behind `b` where they overlap, 1 when in front, 0 when they do not overlap or tie. A quad is two
 * triangles that can disagree (it is not flat); the overlap that is larger decides.
 */
function behind(a: Facet, b: Facet): -1 | 0 | 1 {
  let score = 0;
  for (const ta of a.triangles)
    for (const tb of b.triangles) {
      let overlap: Placed[] = [...ta];
      for (let k = 0; k < 3 && overlap.length > 0; k++) overlap = cut(overlap, tb[k]!, tb[(k + 1) % 3]!);
      if (overlap.length < 3) continue;
      const area =
        Math.abs(overlap.reduce((s, p, i) => s + cross([0, 0, 0], p, overlap[(i + 1) % overlap.length]!), 0)) / 2;
      if (area < MIN_OVERLAP_AREA) continue;
      const [x, y] = [
        overlap.reduce((s, p) => s + p[0], 0) / overlap.length,
        overlap.reduce((s, p) => s + p[1], 0) / overlap.length,
      ];
      const gap = planeDepth(ta, x, y) - planeDepth(tb, x, y);
      if (Math.abs(gap) > DEPTH_TIE) score += Math.sign(gap) * area;
    }
  return score === 0 ? 0 : score < 0 ? -1 : 1;
}

/** `items` back to front: by depth, with each face that overlaps another on the page after the faces it lies behind. */
export function paintOrder<T extends Thing>(items: readonly T[]): T[] {
  const sorted = items.toSorted((p, q) => p.depth - q.depth);
  const faces: { k: number; box: [number, number, number, number]; lo: number; hi: number; shape: Facet }[] = [];
  sorted.forEach((item, k) => {
    if (item.facet === undefined) return;
    const shape: Facet = {
      triangles: item.facet.triangles.map(upright).filter((t) => t !== undefined),
    };
    const points = shape.triangles.flat();
    if (points.length === 0) return;
    const [xs, ys, zs] = [0, 1, 2].map((c) => points.map((p) => p[c]!));
    faces.push({
      k,
      box: [Math.min(...xs!), Math.max(...xs!), Math.min(...ys!), Math.max(...ys!)],
      lo: Math.min(...zs!),
      hi: Math.max(...zs!),
      shape,
    });
  });
  if (faces.length < 2) return sorted;

  // Faces meet in a grid of page cells, so only the faces sharing a cell are compared.
  const reach = faces.reduce((s, f) => s + Math.max(f.box[1] - f.box[0], f.box[3] - f.box[2]), 0) / faces.length || 1;
  const cells = new Map<string, number[]>();
  const span = (f: (typeof faces)[number]) => ({
    x: [Math.floor(f.box[0] / reach), Math.floor(f.box[1] / reach)] as const,
    y: [Math.floor(f.box[2] / reach), Math.floor(f.box[3] / reach)] as const,
  });
  const after: number[][] = sorted.map(() => []);
  const waiting = new Array<number>(sorted.length).fill(0);
  const stamp = new Array<number>(faces.length).fill(-1);
  let tests = 0;
  for (let i = 0; i < faces.length; i++) {
    const s = span(faces[i]!);
    for (let x = s.x[0]; x <= s.x[1]; x++)
      for (let y = s.y[0]; y <= s.y[1]; y++) {
        const key = `${x},${y}`;
        const here = cells.get(key) ?? [];
        for (const j of here) {
          if (stamp[j] === i) continue;
          stamp[j] = i;
          // `j` sorts before `i`.
          const [a, b] = [faces[j]!, faces[i]!];
          if (a.box[1] < b.box[0] || b.box[1] < a.box[0] || a.box[3] < b.box[2] || b.box[3] < a.box[2]) continue;
          if (a.hi <= b.lo) continue;
          if (++tests > MAX_ORDER_PAIRS) return sorted;
          const verdict = behind(a.shape, b.shape);
          // `j` in front of `i` where sorted first: `i` goes first.
          if (verdict === 1) {
            after[b.k]!.push(a.k);
            waiting[a.k]!++;
          }
        }
        here.push(i);
        cells.set(key, here);
      }
  }
  if (waiting.every((w) => w === 0)) return sorted;

  // Kahn's order, the lowest sorted index first among those free, so a face moves only as far as it must; a cycle
  // (faces that pass through each other) releases its lowest-sorted face.
  const out: T[] = [];
  const placed = new Array<boolean>(sorted.length).fill(false);
  const free: number[] = [];
  const push = (k: number): void => {
    free.push(k);
    for (let c = free.length - 1; c > 0;) {
      const p = (c - 1) >> 1;
      if (free[p]! <= free[c]!) break;
      [free[p], free[c]] = [free[c]!, free[p]!];
      c = p;
    }
  };
  const pop = (): number => {
    const top = free[0]!;
    const last = free.pop()!;
    if (free.length > 0) {
      free[0] = last;
      for (let c = 0; ;) {
        const [l, r] = [2 * c + 1, 2 * c + 2];
        let m = c;
        if (l < free.length && free[l]! < free[m]!) m = l;
        if (r < free.length && free[r]! < free[m]!) m = r;
        if (m === c) break;
        [free[m], free[c]] = [free[c]!, free[m]!];
        c = m;
      }
    }
    return top;
  };
  waiting.forEach((w, k) => {
    if (w === 0) push(k);
  });
  let lowest = 0;
  while (out.length < sorted.length) {
    let k: number;
    if (free.length > 0) k = pop();
    else {
      while (placed[lowest]) lowest++;
      k = lowest;
    }
    if (placed[k]) continue;
    placed[k] = true;
    out.push(sorted[k]!);
    for (const n of after[k]!) if (!placed[n] && --waiting[n]! === 0) push(n);
  }
  return out;
}
