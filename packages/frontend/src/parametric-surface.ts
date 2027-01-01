// A parametric surface as a `Graphics3DBox`: the grid of its three components through the mesh builder
// (`mesh.ts`), one `GraphicsComplex3DBox` holding the welded vertices with their `VertexNormals` and
// `VertexColors`, a `Polygon3DBox` of the faces (role `Surface`) and the mesh lines as `Line3DBox`es
// (role `Mesh`). `ParametricPlot3D`, `RevolutionPlot3D` and `SphericalPlot3D` all end here, so the
// three draw alike. The painter reads `FaceColors`; the vertex data is for a drawer that shades.

import { type Box, graphics3d, graphicsComplex3d, line3d, type OptionValue, polygon3d, tag } from "@notatio/boxes";
import { chrome, emptyBox, type Graphics3dOptions, KEY_STEPS } from "./graphics-3d-box.ts";
import { MESH_LINE_OPACITY } from "./graphics-3d-frame.ts";
import { meshOfGrid, type Vertex3 } from "./mesh.ts";
import { meshLines } from "./mesh-lines.ts";
import { curveCrossesCell } from "./surface-exclusions.ts";
import {
  bandPieces,
  type Banding,
  type Corner,
  interiorValues,
  levelCountsOf,
  type LevelFace,
  levelRuns,
  levelsOf,
  shadeOf,
} from "./mesh-levels.ts";
import { label } from "./plot-box.ts";
import { plotPalette, rampColor } from "./plot-color.ts";
import { fenceWindow } from "./plot-range.ts";
import {
  capsOf,
  clipPolygon,
  clipPolygonBy,
  clipPolyline,
  clipPolylineBy,
  cuts,
  inside,
  type Bounds,
  OPEN,
} from "./range-cut.ts";
import { pixels } from "./directives.ts";

export { DEFAULT_MESH, type MeshSetting, meshSettingOf } from "./mesh-lines.ts";

/** The components of a surface over its grid: `x[j][i]` at the `i`-th of `us` and the `j`-th of `vs`. */
export interface SurfaceGrids {
  readonly us: readonly number[];
  readonly vs: readonly number[];
  readonly x: readonly (readonly number[])[];
  readonly y: readonly (readonly number[])[];
  readonly z: readonly (readonly number[])[];
}

export interface SurfaceOptions extends Graphics3dOptions {
  /** `PlotStyle`'s color: every face one color, in place of the height gradient. */
  color?: string;
  /**
   * `ColorFunction`: a color, or a number to place on the gradient (clamped to 0..1), from a node's arguments in
   * Wolfram's order: `(x, y, z, u, v)`, and for the heads with a radius `(x, y, z, u, v, r)` (`θ, φ, r` of
   * a sphere, `t, θ, r` of a revolution). It is given them scaled to 0..1 over the figure, and as they are.
   * Without it, or where it has no value, the height takes the gradient.
   */
  colorFunction?: (scaled: readonly number[], raw: readonly number[]) => string | number | undefined;
  /** `RegionFunction`'s margin from a node's arguments as they are (the order of `colorFunction`'s): faces are cut where it crosses zero. */
  regionOfPoint?: (raw: readonly number[]) => number;
  /** Which radius the last argument is: of the plane (`xy`, revolution) or of space (`xyz`). */
  radius?: "xy" | "xyz";
}

/** A range, widened when every value is the same. */
const rangeOf = (values: readonly number[]): readonly [number, number] => {
  let [lo, hi] = [Infinity, -Infinity];
  for (const v of values)
    if (Number.isFinite(v)) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  return lo <= hi ? [lo, hi] : [0, 1];
};

/** How far a seam's two edges may differ, relative to the grid's extent, and still be one line. */
const SEAM = 1e-7;

/** Whether two edges of the grid (lists of points) are the same line, in order or reversed. */
function sameEdge(a: readonly Vertex3[], b: readonly Vertex3[], tolerance: number): boolean {
  const near = (p: Vertex3, q: Vertex3): boolean => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= tolerance;
  const finite = (p: Vertex3): boolean => p.every(Number.isFinite);
  const matches = (other: readonly Vertex3[]): boolean =>
    a.every((p, k) => (finite(p) && finite(other[k]!) ? near(p, other[k]!) : !finite(p) && !finite(other[k]!)));
  return a.some(finite) && (matches(b) || matches(b.toReversed()));
}

/**
 * The surface of `grids` as a box. The first and last column or row that land on the same points are
 * one seam, welded; a node with no value is a hole. A surface with no face to draw is an empty frame.
 * The color is the caller's choice: the head's plan sets the one-color default. `colorLegend` draws the
 * height key where neither a color nor a `colorFunction` is given, so the gradient is by height.
 */
export function parametricSurfaceBox(grids: SurfaceGrids, o: SurfaceOptions = {}): Box {
  const { us, vs } = grids;
  const [nu, nv] = [us.length, vs.length];
  const description = "parametric surface";
  const defaults = { azimuth: 40, elevation: 25 };
  const points: Vertex3[][] = vs.map((_, j) => us.map((__, i) => [grids.x[j]![i]!, grids.y[j]![i]!, grids.z[j]![i]!]));
  const all = points.flat();
  const extent = [0, 1, 2].map((k) => rangeOf(all.map((p) => p[k]!)));
  const diagonal = Math.hypot(...extent.map(([lo, hi]) => hi - lo));
  const tolerance = SEAM * diagonal;
  const wrapU =
    nu > 2 &&
    sameEdge(
      points.map((row) => row[0]!),
      points.map((row) => row[nu - 1]!),
      tolerance,
    );
  const wrapV = nv > 2 && sameEdge(points[0] ?? [], points[nv - 1] ?? [], tolerance);
  const mesh = meshOfGrid(points, { wrapU, wrapV });
  if (mesh.faces.length === 0) return emptyBox(o, "Fixed", defaults, description);

  // `PlotRange` names the box, and what leaves it is cut at its walls.
  const found = [0, 1, 2].map((k) => rangeOf(mesh.vertices.map((p) => p[k]!))) as unknown as [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  const stated = o.plotRange;
  const z = stated?.z;
  const zWindow: readonly [number, number] | undefined =
    typeof z === "object" ? z : z === "Automatic" ? rangeOf(fenceWindow(mesh.vertices.map((p) => p[2]!))) : undefined;
  const range = [stated?.x ?? found[0], stated?.y ?? found[1], zWindow ?? found[2]] as const;
  const bounds: Bounds = stated === undefined ? OPEN : [stated.x ?? OPEN[0], stated.y ?? OPEN[1], zWindow ?? OPEN[2]];
  const [uRange, vRange] = [rangeOf(us), rangeOf(vs)];
  const radial = (p: Vertex3): number =>
    o.radius === "xy" ? Math.hypot(p[0], p[1]) : o.radius === "xyz" ? Math.hypot(p[0], p[1], p[2]) : Number.NaN;
  const rRange = o.radius === undefined ? ([0, 1] as const) : rangeOf(all.map(radial));
  const unit = (v: number, [lo, hi]: readonly [number, number]): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);

  // Each node's arguments, scaled to the figure and as they are.
  const argumentsAt = (i: number, j: number): { scaled: number[]; raw: number[] } => {
    const p = points[j]![i]!;
    const raw = o.radius === undefined ? [...p, us[i]!, vs[j]!] : [...p, us[i]!, vs[j]!, radial(p)];
    const scaled = [
      unit(p[0], range[0]),
      unit(p[1], range[1]),
      unit(p[2], range[2]),
      unit(us[i]!, uRange),
      unit(vs[j]!, vRange),
      ...(o.radius === undefined ? [] : [unit(radial(p), rRange)]),
    ];
    return { scaled, raw };
  };
  const palette = plotPalette(o);
  const colorOf = ({ scaled, raw }: { scaled: number[]; raw: number[] }): string => {
    if (o.color !== undefined) return o.color;
    const chosen = o.colorFunction?.(scaled, raw);
    if (typeof chosen === "string") return chosen;
    return rampColor(
      palette,
      chosen !== undefined && Number.isFinite(chosen) ? Math.max(0, Math.min(1, chosen)) : scaled[2]!,
    );
  };
  const nodeColor = (i: number, j: number): string => colorOf(argumentsAt(i, j));
  // `RegionFunction`'s margin at each node, and at each welded vertex by its first node.
  const nodeMargins = o.regionOfPoint
    ? vs.map((_, j) =>
        us.map((__, i) =>
          points[j]![i]!.every(Number.isFinite) ? o.regionOfPoint!(argumentsAt(i, j).raw) : Number.NaN,
        ),
      )
    : undefined;
  const vertexMargins: number[] = [];
  if (nodeMargins)
    for (let n = 0; n < nu * nv; n++) {
      const v = mesh.index[n]!;
      if (v >= 0 && vertexMargins[v] === undefined) vertexMargins[v] = nodeMargins[Math.floor(n / nu)]![n % nu]!;
    }

  // A vertex takes the color of its first node; a face the color at the mean of its cell's finite corners.
  const vertexColors: string[] = [];
  for (let n = 0; n < nu * nv; n++) {
    const v = mesh.index[n]!;
    if (v >= 0 && vertexColors[v] === undefined) vertexColors[v] = nodeColor(n % nu, Math.floor(n / nu));
  }
  const faceColors = mesh.cells.map((cell) => {
    const [i, j] = [cell % (nu - 1), Math.floor(cell / (nu - 1))];
    const corners = [
      [i, j],
      [i + 1, j],
      [i + 1, j + 1],
      [i, j + 1],
    ].filter(([a, b]) => points[b!]![a!]!.every(Number.isFinite)) as [number, number][];
    const sets = corners.map(([a, b]) => argumentsAt(a, b));
    const mean = (key: "scaled" | "raw"): number[] =>
      sets[0]![key].map((_, k) => sets.reduce((sum, s) => sum + s[key][k]!, 0) / sets.length);
    return colorOf({ scaled: mean("scaled"), raw: mean("raw") });
  });

  // The mesh functions' values at each node (the parameters where none is given), and their levels.
  const explicit = o.meshFunctions !== undefined;
  const nodeValues: number[][] = vs.flatMap((_, j) =>
    us.map((__, i) =>
      points[j]![i]!.every(Number.isFinite) ? [...(o.meshFunctions?.(argumentsAt(i, j).raw) ?? [us[i]!, vs[j]!])] : [],
    ),
  );
  const count = nodeValues.find((v) => v.length > 0)?.length ?? 0;
  const column = (k: number): number[] => nodeValues.map((v) => v[k] ?? Number.NaN);
  const levels = levelCountsOf(o.mesh ?? "Automatic", count).map((n, k) =>
    !explicit && (o.mesh === "All" || o.mesh === "Full") ? interiorValues(column(k)) : levelsOf(column(k), n),
  );
  const bandings: Banding[] = levels
    .map((l, slot) => ({ slot, levels: l }))
    .slice(0, o.meshShading?.matrix ? 2 : 1)
    .filter((b) => b.levels.length > 0);
  const shading = bandings.length > 0 ? o.meshShading : undefined;
  // `Exclusions`: each excluded curve's function at the nodes, to leave out the faces it crosses.
  const crossed = o.exclusions
    ? vs.flatMap((_, j) =>
        us.map((__, i) => (points[j]![i]!.every(Number.isFinite) ? [...o.exclusions!(argumentsAt(i, j).raw)] : [])),
      )
    : undefined;
  // A face's corners as the nodes of its cell they came from, so a seam's two sides keep their own parameters.
  const faceNodes = (k: number): number[] => {
    const cell = mesh.cells[k]!;
    const [i, j] = [cell % (nu - 1), Math.floor(cell / (nu - 1))];
    const around = [j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i];
    return mesh.faces[k]!.map((v) => around.find((n) => mesh.index[n] === v) ?? around[0]!);
  };

  // The complex's coordinates: the mesh's vertices, then the points the cut faces and the mesh lines pass through.
  const coordinates: OptionValue[] = mesh.vertices.map((p) => [...p]);
  const normals: OptionValue[] = mesh.normals.map((n) => [...n]);
  const colors: OptionValue[] = [...vertexColors];
  const cut = cuts(bounds);
  // A point added by cutting takes the normal and color of the vertex nearest it.
  const adopt = (p: Vertex3, from: readonly number[], color?: string, normal?: Vertex3): number => {
    let near = from[0] ?? 0;
    let best = Infinity;
    for (const v of from) {
      const q = mesh.vertices[v]!;
      const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
      if (d < best) [best, near] = [d, v];
    }
    coordinates.push([...p]);
    normals.push(normal ? [...normal] : mesh.normals[near] === undefined ? [0, 0, 1] : [...mesh.normals[near]!]);
    colors.push(color ?? colors[near] ?? "currentColor");
    return coordinates.length - 1;
  };

  // A face that leaves the box is clipped at its walls, and one wholly outside is left out; a band of the
  // `MeshShading` is a face of its own color, on vertices of its own.
  const faces: number[][] = [];
  const kept: string[] = [];
  const capFaces: number[][] = [];
  mesh.faces.forEach((face, k) => {
    const nodes = faceNodes(k);
    const cell = mesh.cells[k]!;
    const [ci, cj] = [cell % (nu - 1), Math.floor(cell / (nu - 1))];
    if (o.cellExclusions?.[0]?.([us[ci]!, us[ci + 1]!], [vs[cj]!, vs[cj + 1]!])) return;
    if (crossed?.[nodes[0]!]?.some((_, e) => curveCrossesCell(nodes.map((n) => crossed[n]![e]!)))) return;
    const ring: Corner[] = face.map((v, c) => ({
      p: mesh.vertices[v]!,
      v: [...nodeValues[nodes[c]!]!, vertexMargins[v] ?? 0],
    }));
    for (const piece of shading ? bandPieces(ring, bandings) : [{ corners: ring, band: [], whole: true }]) {
      const shade = shading && shadeOf(shading, piece.band);
      if (shade === null) continue;
      const color = shade ?? faceColors[k]!;
      const rim = piece.corners.map((c) => c.p);
      const margins = nodeMargins && piece.corners.map((c) => c.v[count]!);
      const inRegion = margins === undefined || margins.every((m) => m >= 0);
      if (piece.whole && inRegion && (!cut || rim.every((p) => inside(p, bounds))) && typeof shade !== "string") {
        faces.push([...face]);
        kept.push(color);
        continue;
      }
      const region = inRegion ? rim : clipPolygonBy(rim, margins);
      // `ClippingStyle`: the part cut off stands flat on the wall it crossed.
      if (o.clipping && cut)
        for (const cap of capsOf(region, bounds)) {
          const axis = [0, 1, 2].find((a) => cap.every((p) => p[a] === cap[0]![a])) ?? 2;
          const normal: Vertex3 = [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0];
          capFaces.push(cap.map((p) => adopt(p, face, o.clipping!.color, normal)));
        }
      const clipped = clipPolygon(region, bounds);
      if (clipped.length === 0) continue;
      faces.push(clipped.map((p) => adopt(p, face, shading ? color : undefined)));
      kept.push(color);
    }
  });
  if (faces.length === 0) return emptyBox(o, "Fixed", defaults, description);

  const lines: Box[] = [];
  const lineStyle = (k: number): Record<string, OptionValue> => {
    const look = o.meshStyles?.length ? o.meshStyles[k % o.meshStyles.length] : undefined;
    return {
      Thickness: look?.thickness === undefined ? 0.7 : pixels(look.thickness),
      Opacity: look?.opacity ?? MESH_LINE_OPACITY,
      ...(look?.color !== undefined && { Color: look.color }),
    };
  };
  // A run of points, each with the vertices it lies between and its margin, cut at the region and the box.
  const emit = (run: { p: Vertex3; m: number; owners: number[] }[], k: number): void => {
    const owners = run.flatMap((q) => q.owners).filter((v) => v >= 0);
    const along = run.map((q) => q.p);
    const inRegion = nodeMargins
      ? clipPolylineBy(
          along,
          run.map((q) => q.m),
        )
      : [along];
    for (const piece of inRegion)
      for (const part of cut ? clipPolyline(piece, bounds) : [piece])
        lines.push(tag(line3d({ Indices: part.map((p) => adopt(p, owners)), Role: "Mesh", ...lineStyle(k) }), "Mesh"));
  };
  if (explicit) {
    // Each face's values come from its own cell's nodes, so a level's runs join where faces share a vertex pair.
    const nodesOf = mesh.faces.map((_, k) => faceNodes(k));
    for (let f = 0; f < count; f++)
      for (const level of levels[f]!) {
        const faceValues: LevelFace[] = mesh.faces.map((face, k) => ({
          ids: face,
          points: face.map((v) => mesh.vertices[v]!),
          values: nodesOf[k]!.map((n) => nodeValues[n]![f]!),
        }));
        for (const run of levelRuns(faceValues, level))
          emit(
            run.map((q) => ({
              p: q.p,
              m: nodeMargins ? vertexMargins[q.a]! * (1 - q.f) + vertexMargins[q.b]! * q.f : 0,
              owners: q.f < 0.5 ? [q.a, q.b] : [q.b, q.a],
            })),
            f,
          );
      }
  } else {
    for (const run of meshLines(o.mesh ?? "Automatic", nu, nv, (i, j) => points[j]![i]!))
      emit(
        run.map((q) => {
          // Each point takes the nearer node's vertex; a node the mesh left out falls back to the other.
          const [va, vb] = [mesh.index[q.a.j * nu + q.a.i]!, mesh.index[q.b.j * nu + q.b.i]!];
          const near = q.f < 0.5 || vb < 0 ? va : vb;
          return {
            p: q.p,
            // A point's margin is its edge's nodes' blended.
            m: nodeMargins ? nodeMargins[q.a.j]![q.a.i]! * (1 - q.f) + nodeMargins[q.b.j]![q.b.i]! * q.f : 0,
            owners: [near >= 0 ? near : Math.max(va, vb)],
          };
        }),
        0,
      );
  }

  const surface = tag(
    polygon3d({
      Indices: faces,
      FaceColors: kept,
      EdgeWidth: 0.5,
      Role: "Surface",
      ...(o.plotStyle?.[0]?.opacity !== undefined && { Opacity: o.plotStyle[0].opacity }),
    }),
    "Surface",
  );
  const cap =
    capFaces.length === 0
      ? []
      : [
          tag(
            polygon3d({
              Indices: capFaces,
              FaceForm: o.clipping?.color ?? "currentColor",
              EdgeWidth: 0,
              Role: "Cap",
              ...(o.clipping?.opacity !== undefined && { Opacity: o.clipping.opacity }),
            }),
            "Cap",
          ),
        ];
  const options = chrome(o, range, "Fixed", defaults, description);
  options["BoxRatios"] = boxRatiosOf(o.boxRatios ?? "Automatic", range);
  // The key is of heights, so only a surface the gradient colors by height has one.
  if (o.colorLegend && o.color === undefined && o.colorFunction === undefined) {
    const steps = Array.from({ length: KEY_STEPS }, (_, k) => rampColor(palette, 1 - k / KEY_STEPS));
    options["PlotLegends"] = [steps, [label(range[2][1]), label(range[2][0])]];
  }
  return graphics3d(
    [
      graphicsComplex3d(coordinates, [surface, ...cap, ...lines], {
        VertexNormals: normals,
        VertexColors: colors,
      }),
    ],
    options,
  );
}

/** The ratios of the box's sides: the ranges' own for `Automatic` (true scale), else as given. */
export function boxRatiosOf(
  ratios: "Automatic" | readonly [number, number, number],
  range: readonly (readonly [number, number])[],
): [number, number, number] {
  const spans = range.map(([lo, hi]) => hi - lo);
  const widest = Math.max(...spans, 1e-12);
  // A flat figure keeps a sliver of height rather than collapsing the box.
  const own = spans.map((s) => Math.max(s, widest * 1e-3)) as [number, number, number];
  return ratios === "Automatic" ? own : [...ratios];
}
