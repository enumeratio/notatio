// A parametric surface as a `Graphics3DBox`: the grid of its three components through the mesh builder
// (`mesh.ts`), one `GraphicsComplex3DBox` holding the welded vertices with their `VertexNormals` and
// `VertexColors`, a `Polygon3DBox` of the faces (role `Surface`) and the mesh lines as `Line3DBox`es
// (role `Mesh`). `ParametricPlot3D`, `RevolutionPlot3D` and `SphericalPlot3D` all end here, so the
// three draw alike. The painter reads `FaceColors`; the vertex data is for a drawer that shades.

import { type Box, graphics3d, graphicsComplex3d, line3d, type OptionValue, polygon3d, tag } from "@notatio/boxes";
import { chrome, emptyBox, type Graphics3dOptions } from "./graphics-3d-box.ts";
import { MESH_LINE_OPACITY } from "./graphics-3d-frame.ts";
import { meshOfGrid, type Vertex3 } from "./mesh.ts";
import { plotPalette, rampColor } from "./plot-color.ts";

/** Lines of constant `u` and `v`: `n` each way inside the domain, `Automatic` is `DEFAULT_MESH`, `All` every grid line. */
export type MeshSetting = "Automatic" | "None" | "All" | number;

/** What `Mesh -> Automatic` draws, each way. */
export const DEFAULT_MESH = 15;

/** The components of a surface over its grid: `x[j][i]` at the `i`-th of `us` and the `j`-th of `vs`. */
export interface SurfaceGrids {
  readonly us: readonly number[];
  readonly vs: readonly number[];
  readonly x: readonly (readonly number[])[];
  readonly y: readonly (readonly number[])[];
  readonly z: readonly (readonly number[])[];
}

export interface SurfaceOptions extends Graphics3dOptions {
  mesh?: MeshSetting;
  /** `Automatic`: true scale, so a sphere is round; or the ratios of the box's three sides. */
  boxRatios?: "Automatic" | readonly [number, number, number];
  /** `PlotStyle`'s color: every face one color, in place of the height gradient. */
  color?: string;
  /**
   * `ColorFunction` naming one of the head's arguments, in Wolfram's order: `(x, y, z, u, v)`, and for the
   * heads with a radius `(x, y, z, u, v, r)` (`θ, φ, r` of a sphere, `t, θ, r` of a revolution). That
   * argument, scaled to 0..1 over its range, takes the gradient; without it the height does.
   */
  colorArgument?: number;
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

/** A line along the grid, from the grid's nodes at fractional index `at` along one axis. */
interface Along {
  readonly at: number;
  readonly axis: "u" | "v";
}

/** The indices of the lines `mesh` asks for along an axis of `count` nodes. */
function linesAlong(mesh: MeshSetting, count: number, axis: "u" | "v"): Along[] {
  if (mesh === "None") return [];
  if (mesh === "All") return Array.from({ length: count }, (_, k) => ({ at: k, axis }));
  const n = mesh === "Automatic" ? DEFAULT_MESH : Math.max(0, Math.floor(mesh));
  return Array.from({ length: n }, (_, k) => ({ at: ((k + 1) / (n + 1)) * (count - 1), axis }));
}

/** Parameter lines to draw for the `Mesh` option, by name or count. */
export function meshSettingOf(text: string | undefined): MeshSetting {
  const t = (text ?? "").trim();
  if (t === "None" || t === "All") return t;
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : "Automatic";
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

  const range = [0, 1, 2].map((k) => rangeOf(mesh.vertices.map((p) => p[k]!))) as unknown as [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  const [uRange, vRange] = [rangeOf(us), rangeOf(vs)];
  const radial = (p: Vertex3): number =>
    o.radius === "xy" ? Math.hypot(p[0], p[1]) : o.radius === "xyz" ? Math.hypot(p[0], p[1], p[2]) : Number.NaN;
  const rRange = o.radius === undefined ? ([0, 1] as const) : rangeOf(all.map(radial));
  const unit = (v: number, [lo, hi]: readonly [number, number]): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);

  // Each node's arguments, scaled, and the one that takes the gradient.
  const argumentsAt = (i: number, j: number): number[] => {
    const p = points[j]![i]!;
    const base = [
      unit(p[0], range[0]),
      unit(p[1], range[1]),
      unit(p[2], range[2]),
      unit(us[i]!, uRange),
      unit(vs[j]!, vRange),
    ];
    return o.radius === undefined ? base : [...base, unit(radial(p), rRange)];
  };
  const palette = plotPalette(o);
  const colorOf = (args: number[]): string => o.color ?? rampColor(palette, args[o.colorArgument ?? 2]!);
  const nodeColor = (i: number, j: number): string => colorOf(argumentsAt(i, j));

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
    const mean = sets[0]!.map((_, k) => sets.reduce((sum, s) => sum + s[k]!, 0) / sets.length);
    return colorOf(mean);
  });

  // The complex's coordinates: the mesh's vertices, then the points the mesh lines pass through.
  const coordinates: OptionValue[] = mesh.vertices.map((p) => [...p]);
  const normals: OptionValue[] = mesh.normals.map((n) => [...n]);
  const colors: OptionValue[] = [...vertexColors];
  const lines: Box[] = [];
  const setting = o.mesh ?? "Automatic";
  const addLine = (positions: readonly (readonly [Vertex3, Vertex3 | undefined, number] | undefined)[]): void => {
    // A run of consecutive nodes with a value is one line; a node without one ends it.
    let run: number[] = [];
    const flush = (): void => {
      if (run.length >= 2)
        lines.push(tag(line3d({ Indices: run, Thickness: 0.7, Opacity: MESH_LINE_OPACITY, Role: "Mesh" }), "Mesh"));
      run = [];
    };
    for (const entry of positions) {
      if (entry === undefined) {
        flush();
        continue;
      }
      const [p, n, colorIndex] = entry;
      run.push(coordinates.length);
      coordinates.push([...p]);
      normals.push(n === undefined ? [0, 0, 1] : [...n]);
      colors.push(colors[colorIndex] ?? "currentColor");
    }
    flush();
  };
  const nodeAt = (i: number, j: number): { p: Vertex3; vertex: number } => ({
    p: points[j]![i]!,
    vertex: mesh.index[j * nu + i]!,
  });
  const lerp = (a: Vertex3, b: Vertex3, f: number): Vertex3 => [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ];
  // The point of a line between two grid nodes, on the face's edge, with the nearer node's normal and color.
  const between = (a: ReturnType<typeof nodeAt>, b: ReturnType<typeof nodeAt>, f: number) => {
    if (!a.p.every(Number.isFinite) || !b.p.every(Number.isFinite)) return undefined;
    const near = f < 0.5 || b.vertex < 0 ? a.vertex : b.vertex;
    const normal = mesh.normals[near >= 0 ? near : Math.max(a.vertex, b.vertex)];
    return [lerp(a.p, b.p, f), normal, Math.max(0, near)] as const;
  };
  for (const { at } of linesAlong(setting, nu, "u")) {
    const [c0, f] = [Math.min(Math.floor(at), nu - 2), at - Math.min(Math.floor(at), nu - 2)];
    addLine(vs.map((_, j) => between(nodeAt(c0, j), nodeAt(c0 + 1, j), f)));
  }
  for (const { at } of linesAlong(setting, nv, "v")) {
    const [r0, f] = [Math.min(Math.floor(at), nv - 2), at - Math.min(Math.floor(at), nv - 2)];
    addLine(us.map((_, i) => between(nodeAt(i, r0), nodeAt(i, r0 + 1), f)));
  }

  const surface = tag(
    polygon3d({ Indices: mesh.faces.map((f) => [...f]), FaceColors: faceColors, EdgeWidth: 0.5, Role: "Surface" }),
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
