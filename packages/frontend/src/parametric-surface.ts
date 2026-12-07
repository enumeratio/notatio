// A parametric surface as a `Graphics3DBox`: the grid of its three components through the mesh builder
// (`mesh.ts`), one `GraphicsComplex3DBox` holding the welded vertices with their `VertexNormals` and
// `VertexColors`, a `Polygon3DBox` of the faces (role `Surface`) and the mesh lines as `Line3DBox`es
// (role `Mesh`). `ParametricPlot3D`, `RevolutionPlot3D` and `SphericalPlot3D` all end here, so the
// three draw alike. The painter reads `FaceColors`; the vertex data is for a drawer that shades.

import { type Box, graphics3d, graphicsComplex3d, line3d, type OptionValue, polygon3d, tag } from "@notatio/boxes";
import { chrome, emptyBox, type Graphics3dOptions } from "./graphics-3d-box.ts";
import { MESH_LINE_OPACITY } from "./graphics-3d-frame.ts";
import { meshOfGrid, type Vertex3 } from "./mesh.ts";
import { meshLines } from "./mesh-lines.ts";
import { plotPalette, rampColor } from "./plot-color.ts";
import { fenceWindow } from "./plot-range.ts";
import {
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
 * The color is the caller's choice: the head's plan sets the one-color default.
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

  // The complex's coordinates: the mesh's vertices, then the points the cut faces and the mesh lines pass through.
  const coordinates: OptionValue[] = mesh.vertices.map((p) => [...p]);
  const normals: OptionValue[] = mesh.normals.map((n) => [...n]);
  const colors: OptionValue[] = [...vertexColors];
  const cut = cuts(bounds);
  // A point added by cutting takes the normal and color of the vertex nearest it.
  const adopt = (p: Vertex3, from: readonly number[]): number => {
    let near = from[0] ?? 0;
    let best = Infinity;
    for (const v of from) {
      const q = mesh.vertices[v]!;
      const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
      if (d < best) [best, near] = [d, v];
    }
    coordinates.push([...p]);
    normals.push(mesh.normals[near] === undefined ? [0, 0, 1] : [...mesh.normals[near]!]);
    colors.push(colors[near] ?? "currentColor");
    return coordinates.length - 1;
  };

  // A face that leaves the box is clipped at its walls, and one wholly outside is left out.
  const faces: number[][] = [];
  const kept: string[] = [];
  mesh.faces.forEach((face, k) => {
    const ring = face.map((v) => mesh.vertices[v]!);
    const margins = nodeMargins && face.map((v) => vertexMargins[v]!);
    const inRegion = margins === undefined || margins.every((m) => m >= 0);
    if (inRegion && (!cut || ring.every((p) => inside(p, bounds)))) {
      faces.push([...face]);
      kept.push(faceColors[k]!);
      return;
    }
    const piece = clipPolygon(inRegion ? ring : clipPolygonBy(ring, margins), bounds);
    if (piece.length === 0) return;
    faces.push(piece.map((p) => adopt(p, face)));
    kept.push(faceColors[k]!);
  });
  if (faces.length === 0) return emptyBox(o, "Fixed", defaults, description);

  const lines: Box[] = [];
  const meshStyle = o.meshStyle;
  const lineStyle = {
    Thickness: meshStyle?.thickness === undefined ? 0.7 : pixels(meshStyle.thickness),
    Opacity: meshStyle?.opacity ?? MESH_LINE_OPACITY,
    ...(meshStyle?.color !== undefined && { Color: meshStyle.color }),
  };
  for (const run of meshLines(o.mesh ?? "Automatic", nu, nv, (i, j) => points[j]![i]!)) {
    // Each point takes the nearer node's vertex; a node the mesh left out falls back to the other.
    const vertexOf = (q: (typeof run)[number]): number => {
      const [va, vb] = [mesh.index[q.a.j * nu + q.a.i]!, mesh.index[q.b.j * nu + q.b.i]!];
      const near = q.f < 0.5 || vb < 0 ? va : vb;
      return near >= 0 ? near : Math.max(va, vb);
    };
    const owners = run.map(vertexOf).filter((v) => v >= 0);
    const along = run.map((q) => q.p);
    // A point's margin is its edge's nodes' blended.
    const inRegion = nodeMargins
      ? clipPolylineBy(
          along,
          run.map((q) => nodeMargins[q.a.j]![q.a.i]! * (1 - q.f) + nodeMargins[q.b.j]![q.b.i]! * q.f),
        )
      : [along];
    for (const piece of inRegion)
      for (const part of cut ? clipPolyline(piece, bounds) : [piece])
        lines.push(tag(line3d({ Indices: part.map((p) => adopt(p, owners)), Role: "Mesh", ...lineStyle }), "Mesh"));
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
  const options = chrome(o, range, "Fixed", defaults, description);
  options["BoxRatios"] = boxRatiosOf(o.boxRatios ?? "Automatic", range);
  return graphics3d(
    [graphicsComplex3d(coordinates, [surface, ...lines], { VertexNormals: normals, VertexColors: colors })],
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
