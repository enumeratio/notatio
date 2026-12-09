// `MeshFunctions` and `MeshShading` (the wiki's Speculative-Plotting, §10.2): a mesh line is a level set of a
// function of the point, found by marching the faces, and a band is what lies between two levels. A face's
// function is linear along an edge, and a face is read as the triangles of a fan from its first corner, so a
// line and a band's edge are the same segments and a quad's saddle has one reading.

import { DEFAULT_MESH, type MeshSetting } from "./mesh-lines.ts";
import type { Vertex3 } from "./mesh.ts";

/** How many levels each of `functions` gets: `n` each, `(a, b, …)` one count each, cycled; `Automatic`, `All` and `Full` the default. */
export function levelCountsOf(setting: MeshSetting, functions: number): number[] {
  const counts = (n: number | readonly number[]): number[] =>
    Array.from({ length: functions }, (_, k) => (typeof n === "number" ? n : n[k % n.length]!));
  if (setting === "None") return counts(0);
  if (typeof setting === "number" || typeof setting === "object") return counts(setting);
  return counts(DEFAULT_MESH);
}

/** `count` levels evenly spaced strictly inside the range of `values`. */
export function levelsOf(values: readonly number[], count: number): number[] {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0 || count <= 0) return [];
  const [lo, hi] = [Math.min(...finite), Math.max(...finite)];
  return hi > lo ? Array.from({ length: count }, (_, k) => lo + ((k + 1) / (count + 1)) * (hi - lo)) : [];
}

/** The distinct values of `values` strictly inside their range, ascending: the lines of `Mesh -> All` of a parameter. */
export function interiorValues(values: readonly number[]): number[] {
  const finite = [...new Set(values.filter(Number.isFinite))].toSorted((a, b) => a - b);
  return finite.slice(1, -1);
}

/** The band a value falls in: the number of levels below it. */
export const bandOf = (levels: readonly number[], v: number): number => levels.filter((l) => l < v).length;

/** A face of a mesh with a value at each corner; `ids` name the corners so an edge is the same one from either face. */
export interface LevelFace {
  readonly ids: readonly number[];
  readonly points: readonly Vertex3[];
  readonly values: readonly number[];
}

/** A point of a level line: on the edge between corners `a` and `b`, at `f` of the way from `a`. */
export interface LevelPoint {
  readonly p: Vertex3;
  readonly a: number;
  readonly b: number;
  readonly f: number;
}

/** The runs of the points where the faces' values cross `level`, each joined where two faces share an edge. */
export function levelRuns(faces: Iterable<LevelFace>, level: number): LevelPoint[][] {
  const side = (v: number): boolean => v >= level;
  const segments: [LevelPoint, LevelPoint][] = [];
  const edgeKey = (p: LevelPoint): string => (p.a < p.b ? `${p.a},${p.b}` : `${p.b},${p.a}`);
  for (const face of faces) {
    const { ids, points, values } = face;
    if (values.some((v) => !Number.isFinite(v))) continue;
    const at = (a: number, b: number): LevelPoint => {
      const f = (level - values[a]!) / (values[b]! - values[a]!);
      const [p, q] = [points[a]!, points[b]!];
      return {
        p: [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f],
        a: ids[a]!,
        b: ids[b]!,
        f,
      };
    };
    for (let k = 1; k + 1 < ids.length; k++) {
      const corners = [0, k, k + 1];
      const crossings: LevelPoint[] = [];
      for (let e = 0; e < 3; e++) {
        const [a, b] = [corners[e]!, corners[(e + 1) % 3]!];
        if (side(values[a]!) !== side(values[b]!)) crossings.push(at(a, b));
      }
      if (crossings.length === 2) segments.push([crossings[0]!, crossings[1]!]);
    }
  }
  // Chain the segments that meet at an edge, each end looking for the next.
  const ends = new Map<string, number[]>();
  segments.forEach((s, n) => {
    for (const end of s) ends.set(edgeKey(end), [...(ends.get(edgeKey(end)) ?? []), n]);
  });
  const used = new Set<number>();
  const extend = (run: LevelPoint[], tail: boolean): void => {
    for (;;) {
      const end = tail ? run[run.length - 1]! : run[0]!;
      const next = (ends.get(edgeKey(end)) ?? []).find((n) => !used.has(n));
      if (next === undefined) return;
      used.add(next);
      const [x, y] = segments[next]!;
      const far = edgeKey(x) === edgeKey(end) ? y : x;
      if (tail) run.push(far);
      else run.unshift(far);
    }
  };
  const runs: LevelPoint[][] = [];
  segments.forEach((s, n) => {
    if (used.has(n)) return;
    used.add(n);
    const run = [s[0], s[1]];
    extend(run, true);
    extend(run, false);
    runs.push(run);
  });
  return runs;
}

/** A corner of a face with its values: a point, and the attributes (mesh functions, margins) that vary linearly across it. */
export interface Corner {
  readonly p: Vertex3;
  readonly v: readonly number[];
}

const between = (a: Corner, b: Corner, f: number): Corner => ({
  p: [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f, a.p[2] + (b.p[2] - a.p[2]) * f],
  v: a.v.map((x, k) => x + (b.v[k]! - x) * f),
});

/** `ring` kept where attribute `slot` is within `[lo, hi]` (Sutherland-Hodgman); empty when under three corners remain. */
function clipSlot(ring: readonly Corner[], slot: number, lo: number, hi: number): Corner[] {
  let kept = [...ring];
  for (const [wall, keep] of [
    [lo, (v: number) => v >= lo],
    [hi, (v: number) => v <= hi],
  ] as const) {
    if (!Number.isFinite(wall)) continue;
    const next: Corner[] = [];
    kept.forEach((p, n) => {
      const q = kept[(n + 1) % kept.length]!;
      const [pin, qin] = [keep(p.v[slot]!), keep(q.v[slot]!)];
      if (pin) next.push(p);
      if (pin !== qin) next.push(between(p, q, (wall - p.v[slot]!) / (q.v[slot]! - p.v[slot]!)));
    });
    kept = next;
  }
  return kept.length >= 3 ? kept : [];
}

/** The levels of one function, and which of a corner's values it is. */
export interface Banding {
  readonly slot: number;
  readonly levels: readonly number[];
}

/** A part of a face within one band of each function; `band[k]` is the band of the `k`-th. */
export interface BandPiece {
  readonly corners: readonly Corner[];
  readonly band: readonly number[];
  /** The face itself, uncut. */
  readonly whole: boolean;
}

/**
 * `ring` split at the levels of `bandings`. A face no level crosses is one piece, whole; one a level crosses is
 * cut along the triangles of its fan, so each piece's edge is the level line `levelRuns` draws.
 */
export function bandPieces(ring: readonly Corner[], bandings: readonly Banding[]): BandPiece[] {
  // A corner with no value leaves the face to its own color.
  if (bandings.some(({ slot }) => ring.some((c) => !Number.isFinite(c.v[slot]!))))
    return [{ corners: ring, band: [], whole: true }];
  const spans = bandings.map(({ slot, levels }) => {
    const values = ring.map((c) => c.v[slot]!);
    return [bandOf(levels, Math.min(...values)), bandOf(levels, Math.max(...values))] as const;
  });
  if (spans.every(([lo, hi]) => lo === hi)) return [{ corners: ring, band: spans.map(([lo]) => lo), whole: true }];
  const triangles = ring.length > 3 ? ring.slice(2).map((c, k) => [ring[0]!, ring[k + 1]!, c]) : [ring];
  let pieces: { corners: Corner[]; band: number[] }[] = triangles.map((t) => ({ corners: [...t], band: [] }));
  bandings.forEach(({ slot, levels }) => {
    pieces = pieces.flatMap((piece) => {
      const values = piece.corners.map((c) => c.v[slot]!);
      const [lo, hi] = [bandOf(levels, Math.min(...values)), bandOf(levels, Math.max(...values))];
      const cut: typeof pieces = [];
      for (let k = lo; k <= hi; k++) {
        const kept = clipSlot(piece.corners, slot, levels[k - 1] ?? -Infinity, levels[k] ?? Infinity);
        if (kept.length > 0) cut.push({ corners: kept, band: [...piece.band, k] });
      }
      return cut;
    });
  });
  return pieces.map((piece) => ({ ...piece, whole: false }));
}

/** `MeshShading`: the colors of the bands, a list along the first function's bands or a matrix of its rows by the second's; `null` is a hole. */
export interface Shading {
  readonly matrix: boolean;
  readonly rows: readonly (readonly (string | null | undefined)[])[];
}

/** The color of the band `band` (cycled), `null` for a hole, `undefined` for no say: the face keeps its own color. */
export function shadeOf(shading: Shading, band: readonly number[]): string | null | undefined {
  const { rows } = shading;
  if (rows.length === 0 || band.length === 0) return undefined;
  if (!shading.matrix) return rows[0]![band[0]! % rows[0]!.length];
  const row = rows[band[0]! % rows.length]!;
  return row[(band[1] ?? 0) % row.length];
}
