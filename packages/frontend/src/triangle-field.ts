// A surface over scattered points, as the faces, mesh lines and walls of its Delaunay triangles: what `ListPlot3D`
// of scattered triples draws. It yields the same parts a grid's height field does, so the two share their
// primitives. A face that leaves the `PlotRange` is clipped at the box, and `Filling` walls the edges that
// only one triangle stands on, the hull of the points.

import type { OptionValue } from "@notatio/boxes";
import { type Bounds, capsOf, clipPolygon, clipPolyline, cuts, inside } from "./range-cut.ts";
import {
  type Banding,
  bandPieces,
  type Corner,
  interiorValues,
  type LevelFace,
  levelCountsOf,
  levelRuns,
  levelsOf,
  type Shading,
  shadeOf,
} from "./mesh-levels.ts";
import type { MeshSetting } from "./mesh-lines.ts";
import type { HeightFieldParts } from "./height-field.ts";
import type { Triangle } from "./triangulation.ts";
import type { Vertex3 } from "./mesh.ts";
import { plotPalette, rampColor } from "./plot-color.ts";
import type { ColorOptions } from "./plot-color.ts";
import type { ColorAt } from "./point-function.ts";
import { minMax } from "./extent.ts";

/** What a triangulated surface is drawn from. */
export interface TriangleField {
  /** The vertices, each at a distinct `(x, y)`. */
  readonly points: readonly Vertex3[];
  readonly triangles: readonly Triangle[];
  /** The color of triangle `t`. */
  readonly faceColor: (t: number) => string;
  readonly mesh: MeshSetting;
  /** The `PlotRange` to cut to. */
  readonly bounds: Bounds;
  /** `MeshFunctions`: each function's value at a vertex; `Mesh` counts their levels. */
  readonly meshFunctions?: ((p: Vertex3) => readonly number[]) | undefined;
  /** `MeshShading`: the colors of the bands between the mesh lines. */
  readonly meshShading?: Shading | undefined;
  /** `ClippingStyle`: draw a flat cap where a face was cut at the `PlotRange`. */
  readonly caps?: boolean | undefined;
  /** `Filling`: the height of the plane the hull is walled down to. */
  readonly fillTo?: number | undefined;
}

export function triangleFieldParts(field: TriangleField): HeightFieldParts {
  const { points, triangles, bounds } = field;
  const cut = cuts(bounds);
  const out: OptionValue[] = [];
  // A vertex inside the box is a vertex of its own; one outside only exists as the corner of a clipped face.
  const node = points.map((p) => (!cut || inside(p, bounds) ? out.push([...p]) - 1 : -1));
  const add = (p: Vertex3): number => out.push([...p]) - 1;

  // The mesh functions' values at each vertex (its own x and y where none is given), and their levels.
  const explicit = field.meshFunctions !== undefined;
  const values = points.map((p) => [...(field.meshFunctions?.(p) ?? [p[0], p[1]])]);
  const count = values[0]?.length ?? 0;
  const column = (k: number): number[] => values.map((v) => v[k] ?? Number.NaN);
  const counts = levelCountsOf(field.mesh, count);
  const levels = counts.map((n, k) =>
    explicit && (field.mesh === "All" || field.mesh === "Full") ? interiorValues(column(k)) : levelsOf(column(k), n),
  );
  const bandings: Banding[] = levels
    .map((l, slot) => ({ slot, levels: l }))
    .slice(0, field.meshShading?.matrix ? 2 : 1)
    .filter((b) => b.levels.length > 0);
  const shading = bandings.length > 0 ? field.meshShading : undefined;

  const faces: number[][] = [];
  const colors: string[] = [];
  const caps: number[][] = [];
  triangles.forEach((corners, t) => {
    const ring: Corner[] = corners.map((c) => ({ p: points[c]!, v: values[c]! }));
    for (const piece of shading ? bandPieces(ring, bandings) : [{ corners: ring, band: [], whole: true }]) {
      const shade = shading && shadeOf(shading, piece.band);
      if (shade === null) continue;
      if (piece.whole && corners.every((c) => node[c]! >= 0)) faces.push(corners.map((c) => node[c]!));
      else {
        const rim = piece.corners.map((c) => c.p);
        if (field.caps && cut) for (const cap of capsOf(rim, bounds)) caps.push(cap.map(add));
        const clipped = clipPolygon(rim, bounds);
        if (clipped.length === 0) continue;
        faces.push(clipped.map(add));
      }
      colors.push(shade ?? field.faceColor(t));
    }
  });

  // `Filling`: a wall from each edge only one triangle stands on, the hull of the points, down to the plane.
  const walls: number[][] = [];
  if (field.fillTo !== undefined) {
    for (const [a, b] of edgesOf(triangles, 1)) {
      const [p, q] = [points[a]!, points[b]!];
      const wall = clipPolygon([p, q, [q[0], q[1], field.fillTo], [p[0], p[1], field.fillTo]], bounds);
      if (wall.length > 0) walls.push(wall.map(add));
    }
  }

  const lines: number[][] = [];
  const lineFunction: number[] = [];
  const emit = (run: readonly Vertex3[], k: number): void => {
    for (const part of cut ? clipPolyline(run, bounds) : [run]) {
      lines.push(part.map(add));
      lineFunction.push(k);
    }
  };
  if (!explicit && (field.mesh === "All" || field.mesh === "Full")) {
    // The triangles' own edges.
    for (const [a, b] of edgesOf(triangles)) emit([points[a]!, points[b]!], 0);
  } else {
    for (let k = 0; k < count; k++) {
      const level: LevelFace[] = triangles.map((corners) => ({
        ids: corners,
        points: corners.map((c) => points[c]!),
        values: corners.map((c) => values[c]![k]!),
      }));
      for (const at of levels[k]!)
        for (const run of levelRuns(level, at))
          emit(
            run.map((r) => r.p),
            k,
          );
    }
  }
  return { points: out, faces, colors, lines, lineFunction, caps, walls };
}

/** The edges of `triangles` as vertex pairs, each once; with `only`, just the edges that many triangles share. */
function edgesOf(triangles: readonly Triangle[], only?: number): [number, number][] {
  const uses = new Map<string, { edge: [number, number]; count: number }>();
  for (const corners of triangles)
    for (let e = 0; e < 3; e++) {
      const [a, b] = [corners[e]!, corners[(e + 1) % 3]!];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const seen = uses.get(key);
      if (seen) seen.count++;
      else uses.set(key, { edge: [a, b], count: 1 });
    }
  return [...uses.values()].filter((u) => only === undefined || u.count === only).map((u) => u.edge);
}

/**
 * A `ColorFunction` as the colors of a triangulated surface's faces, each at the mean of its corners' coordinates, scaled
 * to 0..1 over the points' extents (z over `window`, `PlotRange`'s when it names one).
 */
export function triangleFaceColors(
  colorFunction: ColorAt,
  points: readonly Vertex3[],
  triangles: readonly Triangle[],
  window: readonly [number, number] | undefined,
  options: ColorOptions,
): (t: number) => string | undefined {
  const spans = [0, 1, 2].map((k) => minMax(points.map((p) => p[k]!)));
  const [zlo, zhi] = window ?? spans[2]!;
  const unit = (v: number, lo: number, hi: number): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  const palette = plotPalette(options);
  return (t) => {
    const raw = [0, 1, 2].map((k) => triangles[t]!.reduce((sum, c) => sum + points[c]![k]!, 0) / 3);
    const scaled = [unit(raw[0]!, ...spans[0]!), unit(raw[1]!, ...spans[1]!), unit(raw[2]!, zlo, zhi)];
    const chosen = colorFunction(scaled, raw);
    if (typeof chosen === "string") return chosen;
    const along = chosen !== undefined && Number.isFinite(chosen) ? chosen : scaled[2]!;
    return rampColor(palette, Math.max(0, Math.min(1, along)));
  };
}
