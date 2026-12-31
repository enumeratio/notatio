// Figures in space as `Graphics3DBox`es (the wiki's Archive-Box-Primitives-Design, §6 slice 7). Wolfram's
// `Plot3D` returns `Graphics3D`, so a surface lowers to a `GraphicsComplex3DBox` (every vertex once,
// the quads as `Indices`), a bar to a `CuboidBox`, a curve to a `Line3DBox` and a scatter to a
// `Point3DBox`. The chrome rides as options (`Axes`, `PlotRange`, `ScalingFunctions`, `PlotLabel`,
// `PlotLegends`), and every color is resolved here, so a drawer needs no gradient table: it
// projects, sorts and paints (`graphics-3d-draw.ts`).
//
// Options that are ours, not Wolfram's: `Azimuth`, `Elevation` and `Zoom` (the view as the drawer's
// projection reads it, where Wolfram has `ViewPoint`), `Framing` (`Fixed`: a constant scale, as a
// surface is framed; `Fit`: the whole cube fills the frame, as bars and meshes are), `Description`
// (the figure's accessible name), and on a primitive `Behind`/`OnTop` (drawn under or over the
// depth-sorted rest), `Casing`, `DepthCue` and `Role`.

import {
  type Box,
  cuboid,
  graphics3d,
  graphicsComplex3d,
  inset,
  interpretation,
  line3d,
  type OptionValue,
  point3d,
  polygon3d,
} from "@notatio/boxes";
import { type GraphicsLook } from "./directives.ts";
import { minMax, type Triple } from "./extent.ts";
import { heightFieldParts, heightFieldPrimitives } from "./height-field.ts";
import { triangleFaceColors, triangleFieldParts } from "./triangle-field.ts";
import { delaunay } from "./triangulation.ts";
import type { ColorAt } from "./point-function.ts";
import { type MeshSetting } from "./mesh-lines.ts";
import type { Shading } from "./mesh-levels.ts";
import type { LightingScheme } from "./graphics-3d-lighting.ts";
import { type Bounds, OPEN } from "./range-cut.ts";
import { fenceWindow } from "./plot-range.ts";
import { type Gradient, sampleGradient } from "./palettes.ts";
import { categoryColors, COLOR_SCALE, type ColorOptions, gradientOf, plotPalette, rampColor } from "./plot-color.ts";
import { label, NOTE_LINE, noteLines } from "./plot-box.ts";
import { scale } from "./scales.ts";
import type { CellTest } from "./surface-exclusions.ts";

const BG = "var(--notatio-bg, var(--vp-c-bg, #ffffff))";
const n2 = (x: number): string => String(Math.round(x * 100) / 100);

const WIDTH = 360;
const HEIGHT = 260;

/** What a figure in space is looked at with, and says about itself. */
export interface Graphics3dOptions extends ColorOptions {
  width?: number;
  height?: number;
  /** Draw the boxed axes with range labels (default true). */
  axes?: boolean;
  /** Rotation about the vertical, in degrees. */
  azimuth?: number;
  /** Tilt above the floor, in degrees. */
  elevation?: number;
  /** Magnification about the figure's center. */
  zoom?: number;
  /** A title centered at the top (`PlotLabel`). */
  title?: string;
  /** Scaling function names for the three axes (`ScalingFunctions`). */
  xScale?: string;
  yScale?: string;
  zScale?: string;
  /** A height color key at the right (`PlotLegends`), where the gradient colors by height. */
  colorLegend?: boolean;
  /** The color of the face at cell `(i, j)` of a lone surface, in place of its height on the gradient. */
  faceColor?: (i: number, j: number) => string;
  /** `RegionFunction`'s margin at node `(i, j)` of a height field, positive where the region holds. */
  regionMargin?: (i: number, j: number) => number;
  /** `Boxed -> False`: the floor's outline is not drawn. */
  boxed?: boolean;
  /** `AxesLabel`: a caption for each of x, y and z. */
  axesLabel?: readonly (string | undefined)[];
  /** `BoxRatios`: `Automatic`, or the sides of the box. */
  boxRatios?: "Automatic" | readonly [number, number, number];
  /** `Mesh`: the lines of constant parameter a surface draws. */
  mesh?: MeshSetting;
  /** `MeshStyle`: how the mesh lines look, one look for each mesh function, cycled. */
  meshStyles?: readonly GraphicsLook[];
  /**
   * `MeshFunctions`: each function's value at a point's arguments as they are, in the head's order: `(x, y, z)` on a
   * height field, `(x, y, z, u, v)` on a parametric surface and a radius after them on the heads that have one.
   */
  meshFunctions?: (raw: readonly number[]) => readonly number[];
  /** `MeshShading`: the colors of the bands between the mesh lines. */
  meshShading?: Shading;
  /** `Exclusions`: each excluded curve's function at a point's arguments (as `meshFunctions`'); a face the curve crosses is left out. */
  exclusions?: (raw: readonly number[]) => readonly number[];
  /**
   * `Exclusions -> Automatic`: for each surface, whether the cell spanning two parameter intervals is left out;
   * undefined for a surface with no test.
   */
  cellExclusions?: readonly (CellTest | undefined)[];
  /** `ClippingStyle`: the look of the cap drawn where a face was cut at the `PlotRange`; absent draws none. */
  clipping?: GraphicsLook;
  /** `Lighting`: the named scheme the faces are lit by; absent is the neutral light. */
  lighting?: LightingScheme;
  /** `Filling`: walls from the surface's boundary down to the box's bottom or top, the axis, or a height. */
  filling?: "Bottom" | "Top" | "Axis" | number;
  /** `FillingStyle`: the look of the walls. */
  fillingStyle?: GraphicsLook;
  /** `PlotStyle`: one look for every surface, or one each, cycled. */
  plotStyle?: readonly GraphicsLook[];
  /** `PlotRange`: where each axis is cut; `Automatic` for z drops outliers, `All` (absent) keeps every sample. */
  plotRange?: PlotRangeSetting;
}

/** `PlotRange`'s windows; an axis it leaves out takes the data's own. */
export interface PlotRangeSetting {
  readonly x?: readonly [number, number];
  readonly y?: readonly [number, number];
  readonly z?: readonly [number, number] | "Automatic";
}

type Range = readonly [number, number];

const scaleNames = (o: Graphics3dOptions): OptionValue => [
  o.xScale ?? "linear",
  o.yScale ?? "linear",
  o.zScale ?? "linear",
];

/** The options every figure in space carries; `defaults` are the view its kind starts at. */
export function chrome(
  o: Graphics3dOptions,
  range: readonly [Range, Range, Range],
  framing: "Fixed" | "Fit",
  defaults: { azimuth: number; elevation: number },
  description: string,
): Record<string, OptionValue> {
  return {
    ImageSize: [o.width ?? WIDTH, o.height ?? HEIGHT],
    Axes: o.axes !== false,
    PlotRange: range.map((r) => [...r]),
    ScalingFunctions: scaleNames(o),
    Framing: framing,
    Azimuth: o.azimuth ?? defaults.azimuth,
    Elevation: o.elevation ?? defaults.elevation,
    Zoom: o.zoom ?? 1,
    Description: description,
    ...(o.title && { PlotLabel: o.title }),
    ...(o.boxed === false && { Boxed: false }),
    ...(o.lighting !== undefined && { Lighting: o.lighting }),
    ...(o.axesLabel?.some((t) => t) && { AxesLabel: o.axesLabel.map((t) => t ?? "") }),
    ...(typeof o.boxRatios === "object" && { BoxRatios: [...o.boxRatios] }),
  };
}

const EMPTY_RANGE: readonly [Range, Range, Range] = [
  [0, 1],
  [0, 1],
  [0, 1],
];

/** A figure with nothing to draw: an empty frame, with no axes around nothing. */
export const emptyBox = (
  o: Graphics3dOptions,
  framing: "Fixed" | "Fit",
  defaults: { azimuth: number; elevation: number },
  description: string,
): Box => graphics3d([], { ...chrome(o, EMPTY_RANGE, framing, defaults, description), Axes: false });

/** The finite extent of `values`, widened when every value is the same so a flat field has a usable ramp. */
function extent(values: readonly number[]): Range {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return [0, 1];
  let [lo, hi] = minMax(finite);
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  return [lo, hi];
}

/** `[lo, hi]` as a map onto [0, 1]; a degenerate range maps everything to a half. */
function unitScale(lo: number, hi: number): (v: number) => number {
  return hi > lo ? (v) => (v - lo) / (hi - lo) : () => 0.5;
}

// ── Surfaces ─────────────────────────────────────────────────────────────────────────────

type Grid = readonly (readonly number[])[];

/** `base` washed toward the page by how low the face sits: the shading of one of several surfaces. */
const shade = (base: string, t: number): string => `color-mix(in srgb, ${base} ${n2(22 + 60 * t)}%, ${BG})`;

/** Swatches of the height key, top to bottom. */
export const KEY_STEPS = 8;

/**
 * Height grids as surfaces. `grids[k][j][i]` is z at the (i-th of `xs`, j-th of `ys`) sample; a
 * cell with a non-finite corner is a hole. A lone surface takes the gradient by height; several are
 * told apart by color, each washed toward the page by its lower faces, and overlay translucently.
 */
export function surfaceBox(
  grids: readonly Grid[],
  xs: readonly number[],
  ys: readonly number[],
  o: Graphics3dOptions = {},
): Box {
  const ny = grids[0]?.length ?? 0;
  const nx = ny > 0 ? grids[0]![0]!.length : 0;
  const Z = scale(o.zScale);
  const finiteZ = grids
    .flatMap((g) => g.flat())
    .map((z) => Z.fwd(z))
    .filter(Number.isFinite);
  const description = "surface plot";
  if (nx < 2 || ny < 2 || finiteZ.length === 0)
    return emptyBox(o, "Fixed", { azimuth: 45, elevation: 15 }, description);

  const X = scale(o.xScale);
  const Y = scale(o.yScale);
  const axisRange = (coords: readonly number[], s: typeof X): Range => {
    const t = coords.map((c) => s.fwd(c)).filter(Number.isFinite);
    const [lo, hi] = minMax(t);
    return [s.inv(lo), s.inv(hi)];
  };
  let [zmin, zmax] = zWindow(finiteZ, o.plotRange?.z, Z.fwd);
  if (zmin === zmax) {
    zmin -= 1;
    zmax += 1;
  }
  const range: readonly [Range, Range, Range] = [
    o.plotRange?.x ?? axisRange(xs, X),
    o.plotRange?.y ?? axisRange(ys, Y),
    [Z.inv(zmin), Z.inv(zmax)],
  ];
  const bounds = boundsOf(o.plotRange, range);
  const height = (z: number): number => Math.max(0, Math.min(1, (Z.fwd(z) - zmin) / (zmax - zmin)));

  const palette = plotPalette(o);
  const surfaceColors = categoryColors(palette, grids.length);
  const fill = (surface: number, t: number): string =>
    grids.length === 1 ? rampColor(palette, t) : shade(surfaceColors[surface]!, t);

  const complexes = grids.map((grid, s) => {
    const look = o.plotStyle?.[s % (o.plotStyle.length || 1)];
    // `PlotStyle`'s color stands where no `ColorFunction` names a gradient.
    const solid = o.gradient === undefined ? look?.color : undefined;
    const parts = heightFieldParts({
      nx,
      ny,
      at: (i, j) => [xs[i]!, ys[j]!, Number.isFinite(Z.fwd(grid[j]![i]!)) ? grid[j]![i]! : Number.NaN],
      faceColor: (i, j) =>
        (grids.length === 1 ? o.faceColor?.(i, j) : undefined) ??
        solid ??
        fill(
          s,
          (height(grid[j]![i]!) + height(grid[j]![i + 1]!) + height(grid[j + 1]![i + 1]!) + height(grid[j + 1]![i]!)) /
            4,
        ),
      mesh: o.mesh ?? "None",
      bounds,
      margin: o.regionMargin,
      ...flatsOf(o, range),
      cellOut: o.cellExclusions?.[s] && cellOutOf(o.cellExclusions[s]!, xs, ys),
    });
    const opacity = look?.opacity ?? (grids.length > 1 ? 0.85 : undefined);
    return graphicsComplex3d(
      parts.points,
      heightFieldPrimitives(parts, { ...(opacity !== undefined && { Opacity: opacity }) }, o.meshStyles, flatLooks(o)),
    );
  });

  const options = chrome(o, range, "Fixed", { azimuth: 45, elevation: 15 }, description);
  if (o.colorLegend) {
    const steps = Array.from({ length: KEY_STEPS }, (_, k) =>
      grids.length === 1 ? rampColor(palette, 1 - k / KEY_STEPS) : shade(surfaceColors[0]!, 1 - k / KEY_STEPS),
    );
    options["PlotLegends"] = [steps, [label(Z.inv(zmax)), label(Z.inv(zmin))]];
  }
  return graphics3d(complexes, options);
}

/** What a height field is told beyond its grid and colors: its mesh functions and shading, exclusions, caps and filling. */
function flatsOf(o: Graphics3dOptions, range: readonly [Range, Range, Range]) {
  const level =
    o.filling === "Bottom" ? range[2][0] : o.filling === "Top" ? range[2][1] : o.filling === "Axis" ? 0 : o.filling;
  return {
    meshStyles: o.meshStyles,
    meshFunctions: o.meshFunctions,
    meshShading: o.meshShading,
    exclusions: o.exclusions,
    caps: o.clipping !== undefined,
    fillTo: level,
  };
}

/** `test` as a height field's `cellOut`: the cell at node `(i, j)` spans the grid's `xs` and `ys` to its next node. */
const cellOutOf =
  (test: CellTest, xs: readonly number[], ys: readonly number[]) =>
  (i: number, j: number): boolean =>
    test([xs[i]!, xs[i + 1]!], [ys[j]!, ys[j + 1]!]);

/** The looks of a height field's caps and walls. */
const flatLooks = (o: Graphics3dOptions) => ({ cap: o.clipping, filling: o.fillingStyle });

/** The z window (in scaled space) of `values`: the given pair, the data trimmed of outliers for `Automatic`, else all of it. */
function zWindow(
  values: readonly number[],
  given: readonly [number, number] | "Automatic" | undefined,
  forward: (z: number) => number,
): Range {
  if (typeof given === "object") return [forward(given[0]), forward(given[1])];
  return given === "Automatic" ? fenceWindow(values) : minMax(values);
}

/** The box a figure is cut to: the axes `PlotRange` names, in `range`'s own terms; the others are open. */
function boundsOf(plotRange: PlotRangeSetting | undefined, range: readonly [Range, Range, Range]): Bounds {
  if (plotRange === undefined) return OPEN;
  return [plotRange.x ?? OPEN[0], plotRange.y ?? OPEN[1], plotRange.z === undefined ? OPEN[2] : range[2]];
}

/** `ListPlot3D`'s options. */
export interface MeshOptions extends Graphics3dOptions {
  /** Explicit z bounds for the height ramp; otherwise the data's own. */
  zRange?: readonly [number, number];
  /** Quad outlines only, unfilled. */
  wireframe?: boolean;
  /** The position of the first sample along each axis (default 1, as an array of heights is indexed). */
  origin?: number;
}

/**
 * A height grid as a quad mesh, `grid[j][i]` at (i + origin, j + origin): positions are the sample indices, counted from
 * 1 as Wolfram's arrays are, shaded by
 * mean height on the gradient. A quad touching a non-finite sample is a hole rather than a spike.
 */
export function meshBox(grid: Grid, o: MeshOptions = {}): Box {
  const ny = grid.length;
  const nx = ny > 0 ? grid[0]!.length : 0;
  const first = o.origin ?? 1;
  const description = "3-D surface plot";
  const defaults = { azimuth: 30, elevation: 25 };
  if (nx < 2 || ny < 2) return emptyBox(o, "Fit", defaults, description);
  const [zlo, zhi] =
    typeof o.plotRange?.z === "object" || o.plotRange?.z === "Automatic"
      ? zWindow(grid.flat().filter(Number.isFinite), o.plotRange.z, (z) => z)
      : (o.zRange ?? extent(grid.flat()));
  const sz = unitScale(zlo, zhi);
  const gradient = gradientOf(o);
  const range: readonly [Range, Range, Range] = [
    o.plotRange?.x ?? [first, first + nx - 1],
    o.plotRange?.y ?? [first, first + ny - 1],
    [zlo, zhi],
  ];
  const look = o.plotStyle?.[0];
  const parts = heightFieldParts({
    nx,
    ny,
    at: (i, j) => [i + first, j + first, grid[j]![i]!],
    faceColor: (i, j) => {
      const chosen = o.faceColor?.(i, j);
      if (chosen !== undefined) return chosen;
      if (o.gradient === undefined && look?.color !== undefined) return look.color;
      const t = (sz(grid[j]![i]!) + sz(grid[j]![i + 1]!) + sz(grid[j + 1]![i + 1]!) + sz(grid[j + 1]![i]!)) / 4;
      return heightShade(Math.max(0, Math.min(1, t)), gradient);
    },
    mesh: o.mesh ?? "None",
    bounds: boundsOf(o.plotRange, range),
    ...flatsOf(o, range),
  });
  const options = chrome(o, range, "Fit", defaults, description);
  if (o.colorLegend) {
    const steps = Array.from({ length: KEY_STEPS }, (_, k) => heightShade(1 - k / KEY_STEPS, gradient));
    options["PlotLegends"] = [steps, [label(zhi), label(zlo)]];
  }
  return graphics3d(
    [
      graphicsComplex3d(
        parts.points,
        heightFieldPrimitives(
          parts,
          {
            ...(o.wireframe && { Wireframe: true }),
            ...(look?.opacity !== undefined && { Opacity: look.opacity }),
          },
          o.meshStyles,
          flatLooks(o),
        ),
      ),
    ],
    options,
  );
}

/** What `ListPlot3D` of scattered triples is told beyond the grid's options. */
export interface TriangleMeshOptions extends MeshOptions {
  /** `ColorFunction`, read at each triangle's mean point. */
  colorFunction?: ColorAt;
}

/**
 * Scattered triples as a surface of the Delaunay triangles of their `(x, y)`, shaded by the mean height of a triangle's
 * corners. Of triples that share a position the first stands. Fewer than three positions, or all on a line, draw nothing.
 */
export function triangleMeshBox(points: readonly Triple[], o: TriangleMeshOptions = {}): Box {
  const description = "3-D surface plot";
  const defaults = { azimuth: 30, elevation: 25 };
  const seen = new Set<string>();
  const vertices = points.filter((p) => {
    const key = `${p[0]},${p[1]}`;
    if (!p.every(Number.isFinite) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const triangles = delaunay(vertices.map((p) => [p[0], p[1]] as const));
  if (triangles.length === 0) return emptyBox(o, "Fit", defaults, description);
  const heights = vertices.map((p) => p[2]);
  const [zlo, zhi] =
    typeof o.plotRange?.z === "object" || o.plotRange?.z === "Automatic"
      ? zWindow(heights, o.plotRange.z, (z) => z)
      : (o.zRange ?? extent(heights));
  const sz = unitScale(zlo, zhi);
  const gradient = gradientOf(o);
  const range: readonly [Range, Range, Range] = [
    o.plotRange?.x ?? extent(vertices.map((p) => p[0])),
    o.plotRange?.y ?? extent(vertices.map((p) => p[1])),
    [zlo, zhi],
  ];
  const look = o.plotStyle?.[0];
  const colored =
    o.colorFunction &&
    triangleFaceColors(
      o.colorFunction,
      vertices,
      triangles,
      typeof o.plotRange?.z === "object" ? o.plotRange.z : undefined,
      o,
    );
  const meshFunctions = o.meshFunctions;
  const parts = triangleFieldParts({
    points: vertices,
    triangles,
    faceColor: (t) => {
      const chosen = colored?.(t);
      if (chosen !== undefined) return chosen;
      if (o.gradient === undefined && look?.color !== undefined) return look.color;
      const mean = triangles[t]!.reduce((sum, c) => sum + sz(heights[c]!), 0) / 3;
      return heightShade(Math.max(0, Math.min(1, mean)), gradient);
    },
    mesh: o.mesh ?? "None",
    bounds: boundsOf(o.plotRange, range),
    meshFunctions: meshFunctions && ((p) => meshFunctions([...p])),
    meshShading: o.meshShading,
    caps: o.clipping !== undefined,
    fillTo: flatsOf(o, range).fillTo,
  });
  const options = chrome(o, range, "Fit", defaults, description);
  if (o.colorLegend) {
    const steps = Array.from({ length: KEY_STEPS }, (_, k) => heightShade(1 - k / KEY_STEPS, gradient));
    options["PlotLegends"] = [steps, [label(zhi), label(zlo)]];
  }
  return graphics3d(
    [
      graphicsComplex3d(
        parts.points,
        heightFieldPrimitives(
          parts,
          {
            ...(o.wireframe && { Wireframe: true }),
            ...(look?.opacity !== undefined && { Opacity: look.opacity }),
          },
          o.meshStyles,
          flatLooks(o),
        ),
      ),
    ],
    options,
  );
}

/** Height coloring: the gradient at height `t` in [0, 1]. */
export const heightShade = (t: number, gradient: Gradient): string =>
  sampleGradient(gradient, Number.isFinite(t) ? t : 0);

// ── Scatter ──────────────────────────────────────────────────────────────────────────────

/** `ListPlot3D` read as points. */
export interface ScatterOptions extends MeshOptions {
  /** Marker radius at the front of the figure (default 3.2). */
  size?: number;
  /** How much a far point shrinks and fades, 0 to 1 (default 0.45). */
  depthCue?: number;
  /** Every point this color; without it the points take the gradient by height (`ColorFunction`). */
  color?: string;
}

/** Points in space, one color or colored by height on the gradient; a marker's size and opacity fall off with depth. */
export function scatterBox(points: readonly Triple[], o: ScatterOptions = {}): Box {
  const usable = points.filter((p) => p.every(Number.isFinite));
  const description = "3-D point plot";
  const defaults = { azimuth: 30, elevation: 25 };
  if (usable.length === 0) return emptyBox(o, "Fit", defaults, description);
  const xr = extent(usable.map((p) => p[0]));
  const yr = extent(usable.map((p) => p[1]));
  const zr = o.zRange ?? extent(usable.map((p) => p[2]));
  const sz = unitScale(zr[0], zr[1]);
  const gradient = gradientOf(o);
  return graphics3d(
    [
      point3d({
        Points: usable.map((p) => [...p]),
        PointColors: usable.map((p) => o.color ?? heightShade(sz(p[2]), gradient)),
        ...(o.color === undefined && { [COLOR_SCALE]: true }),
        PointSize: o.size ?? 3.2,
        DepthCue: Math.max(0, Math.min(1, o.depthCue ?? 0.45)),
      }),
    ],
    chrome(o, [xr, yr, zr], "Fit", defaults, description),
  );
}

/**
 * Points with a stem each down to the zero plane (`DiscretePlot3D`'s default look): one color, or the
 * gradient by height. The zero plane is inside the frame, so a stem never floats.
 */
export function stemBox(points: readonly Triple[], o: ScatterOptions = {}): Box {
  const usable = points.filter((p) => p.every(Number.isFinite));
  const description = "3-D stem plot";
  const defaults = { azimuth: 30, elevation: 25 };
  if (usable.length === 0) return emptyBox(o, "Fit", defaults, description);
  const [zlo, zhi] = o.zRange ?? minMax([0, ...usable.map((p) => p[2])]);
  const zr: Range = zhi > zlo ? [zlo, zhi] : [zlo - 1, zhi + 1];
  const sz = unitScale(zr[0], zr[1]);
  const gradient = gradientOf(o);
  const colorOf = (z: number): string => o.color ?? heightShade(sz(z), gradient);
  const base = Math.max(zr[0], Math.min(zr[1], 0));
  const scaled: Record<string, OptionValue> = o.color === undefined ? { [COLOR_SCALE]: true } : {};
  return graphics3d(
    [
      ...usable.map((p) =>
        line3d({
          Points: [[p[0], p[1], base], [...p]],
          VertexColors: [colorOf(p[2]), colorOf(p[2])],
          ...scaled,
          Thickness: 1.2,
        }),
      ),
      point3d({
        Points: usable.map((p) => [...p]),
        PointColors: usable.map((p) => colorOf(p[2])),
        ...scaled,
        PointSize: o.size ?? 3.2,
        DepthCue: Math.max(0, Math.min(1, o.depthCue ?? 0.45)),
      }),
    ],
    chrome(o, [extent(usable.map((p) => p[0])), extent(usable.map((p) => p[1])), zr], "Fit", defaults, description),
  );
}

// ── Polylines ────────────────────────────────────────────────────────────────────────────

/** `ListLinePlot3D`'s options. */
export interface LineOptions extends MeshOptions {
  /** One color per line, cycled; without them each line takes the gradient by height (`ColorFunction`). */
  colors?: readonly string[];
  /** Stroke width in viewBox units (default 2). */
  stroke?: number;
}

/** Polylines in space, framed by the data as a scatter is, each one color or colored by height on the gradient. */
export function lineBox(lines: readonly (readonly Triple[])[], o: LineOptions = {}): Box {
  const usable = lines.map((line) => line.filter((p) => p.every(Number.isFinite))).filter((line) => line.length >= 2);
  const description = "3-D line plot";
  const defaults = { azimuth: 30, elevation: 25 };
  if (usable.length === 0) return emptyBox(o, "Fit", defaults, description);
  const all = usable.flat();
  const xr = extent(all.map((p) => p[0]));
  const yr = extent(all.map((p) => p[1]));
  const zr = o.zRange ?? extent(all.map((p) => p[2]));
  const sz = unitScale(zr[0], zr[1]);
  const gradient = gradientOf(o);
  return graphics3d(
    usable.map((line, k) => {
      const color = o.colors?.[k % o.colors.length];
      return line3d({
        Points: line.map((p) => [...p]),
        VertexColors: line.map((p) => color ?? heightShade(sz(p[2]), gradient)),
        ...(color === undefined && { [COLOR_SCALE]: true }),
        Thickness: o.stroke ?? 2,
      });
    }),
    chrome(o, [xr, yr, zr], "Fit", defaults, description),
  );
}

// ── Bars ─────────────────────────────────────────────────────────────────────────────────

/** `BarChart3D`'s options. */
export interface BarOptions extends Graphics3dOptions {
  /** Gap between neighboring bars, as a fraction of a cell (0 to 0.9, default 0.2). */
  gap?: number;
  /** Explicit height bounds; otherwise min(0, data) to the data's maximum. */
  zRange?: readonly [number, number];
  /** Category labels along each axis, at the near edges of the floor. */
  rowLabels?: readonly string[];
  colLabels?: readonly string[];
  /**
   * Where the columns and rows sit in data coordinates (evenly spaced): each bar is centred on its place and
   * the frame's x and y axes are data axes, in place of unit cells with category labels.
   */
  places?: {
    readonly xs: readonly number[];
    readonly ys: readonly number[];
    /** The spacing of the x and y places where they are not 1 and a side has one place only to say it by. */
    readonly steps?: readonly [number, number];
  };
}

/**
 * `matrix[j][i]` as bars: the one in row `j`, column `i` stands on the zero plane (hangs below it
 * when negative) in its own cell, inset by `gap`. A non-finite value, or one on the zero plane,
 * draws no bar.
 */
export function barChart3dBox(matrix: Grid, o: BarOptions = {}): Box {
  const ny = matrix.length;
  const nx = ny > 0 ? matrix[0]!.length : 0;
  const description = "3-D bar chart";
  const defaults = { azimuth: 30, elevation: 25 };
  const flat = matrix.flat().filter(Number.isFinite);
  if (nx < 1 || ny < 1 || flat.length === 0) return emptyBox(o, "Fit", defaults, description);
  const [flatLo, flatHi] = minMax(flat);
  const zlo = o.zRange ? o.zRange[0] : Math.min(0, flatLo);
  const zhi = o.zRange ? o.zRange[1] : flatHi;
  const top = zhi === zlo ? zlo + 1 : zhi;
  const sz = unitScale(zlo, top);
  const gradient = gradientOf(o);
  const gap = Math.max(0, Math.min(0.9, o.gap ?? 0.2));
  const { places } = o;
  const pitch = (axis: readonly number[] | undefined, step: number | undefined): number =>
    axis !== undefined && axis.length > 1 ? axis[1]! - axis[0]! : (step ?? 1);
  // Cell `k` of a side spans [at(k), at(k + 1)]: the unit square's share, or centred on its place.
  const side = (
    axis: readonly number[] | undefined,
    step: number | undefined,
    count: number,
  ): ((k: number) => number) =>
    axis === undefined ? (k) => k / count : (k) => axis[0]! + (k - 0.5) * pitch(axis, step);
  const atX = side(places?.xs, places?.steps?.[0], nx);
  const atY = side(places?.ys, places?.steps?.[1], ny);
  const frameOf = (at: (k: number) => number, count: number): Range => [at(0), at(count)];
  const inset0 = gap / 2;
  // Bars stand on z = 0 where the data straddles it, and hang below it when negative.
  const zero = Math.max(zlo, Math.min(top, 0));

  const items: Box[] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const h = matrix[j]![i]!;
      if (!Number.isFinite(h)) continue;
      const hi = Math.max(zero, h);
      const lo = Math.min(zero, h);
      if (sz(hi) === sz(lo)) continue;
      items.push(
        cuboid({
          Min: [atX(i) + inset0 * (atX(i + 1) - atX(i)), atY(j) + inset0 * (atY(j + 1) - atY(j)), lo],
          Max: [atX(i + 1) - inset0 * (atX(i + 1) - atX(i)), atY(j + 1) - inset0 * (atY(j + 1) - atY(j)), hi],
          FaceForm: heightShade(sz(h), gradient),
        }),
      );
    }
  // Category labels sit just outside the floor, on its two near edges.
  if (places === undefined) {
    o.colLabels
      ?.slice(0, nx)
      .forEach((text, i) =>
        items.push(inset(text, { Center: [(i + 0.5) / nx, 1.06, zlo], Size: 9, Opacity: 0.7, Anchor: "Center" })),
      );
    o.rowLabels
      ?.slice(0, ny)
      .forEach((text, j) =>
        items.push(inset(text, { Center: [1.06, (j + 0.5) / ny, zlo], Size: 9, Opacity: 0.7, Anchor: "Left" })),
      );
  }
  const frame = chrome(o, [frameOf(atX, nx), frameOf(atY, ny), [zlo, top]], "Fit", defaults, description);
  if (o.colorLegend) {
    const steps = Array.from({ length: KEY_STEPS }, (_, k) => heightShade(1 - k / KEY_STEPS, gradient));
    frame["PlotLegends"] = [steps, [label(top), label(zlo)]];
  }
  return graphics3d(items, {
    ...frame,
    ...(places === undefined && { Axes: o.axes === false ? [false, false, false] : [false, false, true] }),
  });
}

/**
 * Primitives a `Graphics3D` places, in the frame of `range` (a cube, so the three axes share a
 * scale). `notes` say what the expression held that is not drawn. Nothing to draw is an empty frame.
 */
export function graphics3dMarksBox(
  items: readonly Box[],
  range: readonly [Range, Range, Range] | undefined,
  o: Graphics3dOptions = {},
  notes: readonly string[] = [],
): Box {
  const description = "3-D graphics";
  const defaults = { azimuth: 30, elevation: 25 };
  // A note takes a line under the figure, so the figure keeps its size.
  const tall = (options: Record<string, OptionValue>): Record<string, OptionValue> => {
    const lines = noteLines(notes).length;
    if (lines === 0) return options;
    const [width, height] = options["ImageSize"] as [number, number];
    return { ...options, ImageSize: [width, height + NOTE_LINE * lines], Notes: [...notes] };
  };
  if (items.length === 0 || range === undefined)
    return graphics3d([], tall({ ...chrome(o, EMPTY_RANGE, "Fit", defaults, description), Axes: false }));
  return graphics3d([...items], tall(chrome(o, range, "Fit", defaults, description)));
}

// ── Curves ───────────────────────────────────────────────────────────────────────────────

/** A curve in space's options. */
export interface CurveOptions extends Graphics3dOptions {
  /** Stroke width of the curve itself, in viewBox units. */
  stroke?: number;
  /** Close the curve back to its first point (a knot is a loop). */
  closed?: boolean;
  /** Draw the torus the curve lies on, faintly, behind it. */
  torus?: { major: number; minor: number } | undefined;
  /** Mark one point, as a fraction of the way along the curve. */
  marker?: number | undefined;
  /**
   * One continuous line: no casing (which breaks a strand where another passes in front, and
   * reads as a dashed line where a curve winds on itself) and no color along the parameter. It is one `color`,
   * or `colors`, a color for each point (`ColorFunction`).
   */
  solid?: { readonly color?: string; readonly colors?: readonly string[] } | undefined;
}

/** The torus's mesh around the curve's origin: `rings` around the axis by `around` the tube. */
const TORUS_RINGS = 28;
const TORUS_AROUND = 40;

/**
 * A parametric curve in space. The curve is framed in a cube of its own, one scale for every axis so
 * the shape is not distorted; color runs along the parameter on the gradient (default `sinebow`, a
 * cyclic rainbow, so a closed knot has no seam). It carries `Casing`: the drawer lays a background
 * stroke under each arc, so the nearer strand erases the farther where they cross.
 */
export function curveBox(points: readonly Triple[], o: CurveOptions = {}): Box {
  const usable = points.filter((p) => p.every(Number.isFinite));
  const description = "curve in space";
  const defaults = { azimuth: 45, elevation: 25 };
  if (usable.length < 2) return emptyBox(o, "Fixed", defaults, description);
  const loop = o.closed === false ? usable : [...usable, usable[0]!];
  const spans = [0, 1, 2].map((k) => {
    const v = usable.map((p) => p[k]!);
    return minMax(v);
  });
  // One scale for every axis: each range is as wide as the widest, about its own middle.
  const span = Math.max(...spans.map(([lo, hi]) => hi - lo), 1e-9);
  const around = (k: number): Range => {
    const [lo, hi] = spans[k]!;
    return [(lo + hi) / 2 - span / 2, (lo + hi) / 2 + span / 2];
  };
  const range: readonly [Range, Range, Range] = [around(0), around(1), around(2)];

  const palette = plotPalette(o, "sinebow");
  const items: Box[] = [];
  if (o.torus) {
    const { major, minor } = o.torus;
    const at = (u: number, v: number): OptionValue => {
      const r = major + minor * Math.cos(v);
      return [r * Math.cos(u), r * Math.sin(u), -minor * Math.sin(v)];
    };
    const points3: OptionValue[] = [];
    for (let i = 0; i < TORUS_RINGS; i++)
      for (let j = 0; j < TORUS_AROUND; j++)
        points3.push(at((2 * Math.PI * i) / TORUS_RINGS, (2 * Math.PI * j) / TORUS_AROUND));
    const index = (i: number, j: number): number => (i % TORUS_RINGS) * TORUS_AROUND + (j % TORUS_AROUND);
    const quads: OptionValue[] = [];
    for (let i = 0; i < TORUS_RINGS; i++)
      for (let j = 0; j < TORUS_AROUND; j++)
        quads.push([index(i, j), index(i + 1, j), index(i + 1, j + 1), index(i, j + 1)]);
    items.push(
      graphicsComplex3d(points3, [
        polygon3d({
          Indices: quads,
          FaceForm: "currentColor",
          Opacity: 0.045,
          EdgeWidth: 0.3,
          EdgeColor: "currentColor",
          EdgeOpacity: 0.05,
          Behind: true,
        }),
      ]),
    );
  }
  items.push(
    o.solid === undefined
      ? line3d({
          Points: loop.map((p) => [...p]),
          VertexColors: loop.map((_, i) => rampColor(palette, i / (loop.length - 1))),
          [COLOR_SCALE]: true,
          Thickness: o.stroke ?? 2.4,
          Casing: true,
        })
      : line3d({
          Points: loop.map((p) => [...p]),
          VertexColors: loop.map((_, i) => o.solid?.colors?.[i % usable.length] ?? o.solid?.color ?? "currentColor"),
          Thickness: o.stroke ?? 2.4,
        }),
  );
  if (o.marker !== undefined && Number.isFinite(o.marker)) {
    const phase = ((o.marker % 1) + 1) % 1;
    // The loop closes by repeating its first point; index into the open curve, or a marker at
    // phase 1 lands a sample early.
    const open = loop.length - 1;
    items.push(
      point3d({
        Points: [[...loop[Math.round(phase * open) % open]!]],
        PointSize: o.stroke ?? 2.4,
        Role: "Marker",
        OnTop: true,
      }),
    );
  }
  return graphics3d(items, { ...chrome(o, range, "Fixed", defaults, description), Axes: false });
}

// ── A plot not yet sampled ───────────────────────────────────────────────────────────────

/** A plot of an expression, not yet sampled: its expression and what samples it (`Producer`). */
export function unsampledGraphics3dBox(head: string, expr: unknown): Box {
  return interpretation(graphics3d([], { Producer: head }), expr as never);
}
