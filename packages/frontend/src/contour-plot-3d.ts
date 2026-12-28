// `ContourPlot3D`: the level surfaces of a function of three variables. The function is sampled on a box grid
// by the compiled code every surface uses, each level is meshed (`isosurface.ts`), and the meshes lower to the
// boxes a parametric surface does: a `GraphicsComplex3DBox` of vertices with their normals and a `Polygon3DBox`
// of triangles (role `Surface`), so a drawer needs nothing new.

import { type Box, graphics3d, graphicsComplex3d, polygon3d, tag } from "@notatio/boxes";
import type { GraphicsLook } from "./directives.ts";
import { chrome, emptyBox, type Graphics3dOptions } from "./graphics-3d-box.ts";
import { DEFAULT_PLOT_STYLE, graphics3dOptionsOf, gridAxis, looksOf } from "./graphics-3d-lowering.ts";
import { type Isosurface, isosurface, type ScalarGrid } from "./isosurface.ts";
import { categoryColors, plotPalette, rampColor } from "./plot-color.ts";
import { spanOf } from "./plot-lowering.ts";
import type { SurfaceDrawn, SurfacePlan } from "./plot-sample.ts";

/**
 * The samples along each variable where `PlotPoints` names none. A sphere filling the box is about 2,300 triangles
 * at 20 a side and twice that at 28, and the painter is handed every one as a polygon: about half a megabyte of
 * SVG at 20.
 */
export const CONTOUR_3D_POINTS = 20;
/** The most samples a side: the grid is cubic in it. */
export const CONTOUR_3D_POINTS_MAX = 80;
/** The most level surfaces of one function a count of `Contours` asks for. */
const CONTOUR_3D_LEVELS_MAX = 12;

type Range = readonly [number, number];

/** One level surface as it is drawn. */
export interface LevelSurface {
  readonly mesh: Isosurface;
  readonly color: string;
  readonly opacity?: number | undefined;
}

/** Level surfaces in the box of `range`, each a complex of its own; none with a triangle is an empty frame. */
export function contourSurfaceBox(
  surfaces: readonly LevelSurface[],
  range: readonly [Range, Range, Range],
  o: Graphics3dOptions = {},
  description = "3-D contour plot",
): Box {
  const defaults = { azimuth: 40, elevation: 25 };
  const drawn = surfaces.filter((s) => s.mesh.triangles.length > 0);
  if (drawn.length === 0) return emptyBox(o, "Fixed", defaults, description);
  const options = chrome(o, range, "Fixed", defaults, description);
  // The box is a cube unless `BoxRatios` says otherwise, as Wolfram's is.
  options["BoxRatios"] = typeof o.boxRatios === "object" ? [...o.boxRatios] : [1, 1, 1];
  return graphics3d(
    drawn.map(({ mesh, color, opacity }) =>
      graphicsComplex3d(
        mesh.vertices.map((p) => [...p]),
        [
          tag(
            polygon3d({
              Indices: mesh.triangles.map((t) => [...t]),
              FaceColors: mesh.triangles.map(() => color),
              // A face seen through is not stroked: the strokes of the faces behind it would show as a net.
              EdgeWidth: opacity === undefined ? 0.5 : 0,
              Role: "Surface",
              ...(opacity !== undefined && { Opacity: opacity }),
            }),
            "Surface",
          ),
        ],
        { VertexNormals: mesh.normals.map((n) => [...n]), VertexColors: mesh.vertices.map(() => color) },
      ),
    ),
    options,
  );
}

/** `n` or `nx,ny,nz` as the grid's sides, each from 2 to `CONTOUR_3D_POINTS_MAX`. */
function sidesOf(text: string | undefined): [number, number, number] {
  const given = (text ?? "").split(",").map((s) => Number(s.trim()));
  const side = (n: number | undefined): number =>
    n !== undefined && Number.isFinite(n) && n >= 2
      ? Math.min(CONTOUR_3D_POINTS_MAX, Math.round(n))
      : CONTOUR_3D_POINTS;
  return given.length === 3
    ? [side(given[0]), side(given[1]), side(given[2])]
    : [side(given[0]), side(given[0]), side(given[0])];
}

/** `Contours` as written in the settings: a count, or a JSON list of levels. Absent is the one level 0. */
function contoursOf(text: string | undefined): { levels: readonly number[] } | { count: number } {
  const t = text?.trim();
  if (!t) return { levels: [0] };
  if (t.startsWith("[")) {
    try {
      const listed: unknown = JSON.parse(t);
      if (Array.isArray(listed) && listed.every((v) => typeof v === "number" && Number.isFinite(v)))
        return { levels: listed as number[] };
    } catch {
      // Not a list: the default level.
    }
    return { levels: [0] };
  }
  const count = Number(t);
  return Number.isInteger(count) && count >= 1 ? { count: Math.min(CONTOUR_3D_LEVELS_MAX, count) } : { levels: [0] };
}

/** The least and greatest finite value of a grid, or undefined when it has none. */
function extentOf(values: ArrayLike<number>): Range | undefined {
  let [lo, hi] = [Infinity, -Infinity];
  for (let n = 0; n < values.length; n++) {
    const v = values[n]!;
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo <= hi ? [lo, hi] : undefined;
}

/** `count` levels evenly spaced inside `[lo, hi]`: a level at either end would bound nothing. */
const evenLevels = ([lo, hi]: Range, count: number): number[] =>
  hi > lo ? Array.from({ length: count }, (_, k) => lo + ((hi - lo) * (k + 1)) / (count + 1)) : [];

/** A function of three variables sampled over its box, and what the figure's settings say of its view. */
export interface BoxSamples {
  /** One grid per function of the source, in order. */
  readonly grids: readonly ScalarGrid[];
  readonly domains: readonly [Range, Range, Range];
  readonly view: Graphics3dOptions;
}

/**
 * A plan that samples `settings["value"]`, a function of the three iterators' variables or a list of them, at the
 * nodes of a `PlotPoints` grid over their box, and hands the grids to `draw`.
 */
export function boxPlan3d(
  head: string,
  settings: Readonly<Record<string, string>>,
  draw: (samples: BoxSamples) => SurfaceDrawn,
): SurfacePlan {
  const names = [settings["xvar"] || "x", settings["yvar"] || "y", settings["zvar"] || "z"] as const;
  const domains = (["x-domain", "y-domain", "z-domain"] as const).map(
    (key) => spanOf(settings[key]) ?? ([-1, 1] as const),
  ) as unknown as readonly [Range, Range, Range];
  const sides = sidesOf(settings["plot-points"]);
  const view = graphics3dOptionsOf(settings);
  return {
    head,
    sources: [settings["value"] ?? ""],
    curve: false,
    gpu: undefined,
    interval: false,
    points: [sides[0], sides[1]],
    domains: [domains[0], domains[1]],
    variables: () => [names[0], names[1]],
    draw(loaded, look = {}) {
      const main = loaded[0];
      if (main === undefined || main.plot.items.length === 0) return { empty: "no function" };
      const scope = main.scope();
      Object.assign(scope, look.bindings);
      const unbound = main.plot.unknowns.filter((n) => !n.startsWith("_") && !names.includes(n) && !(n in scope));
      if (unbound.length > 0) return { unbound };
      if (main.failed !== undefined) return { failed: main.failed };
      const [xs, ys, zs] = [0, 1, 2].map((k) => gridAxis(domains[k]![0], domains[k]![1], sides[k]!)) as [
        number[],
        number[],
        number[],
      ];
      const grids: ScalarGrid[] = main.samplers.map((sampler) => {
        const values = new Float64Array(xs.length * ys.length * zs.length);
        let n = 0;
        for (const z of zs) {
          scope[names[2]] = z;
          for (const y of ys) {
            scope[names[1]] = y;
            for (const x of xs) {
              scope[names[0]] = x;
              values[n++] = sampler(scope);
            }
          }
        }
        return { xs, ys, zs, values };
      });
      return draw({ grids, domains, view });
    },
  };
}

/**
 * The plan for `ContourPlot3D` from its settings: `value` is the function whose levels are drawn (an equation's
 * difference of sides), or a list of them. Each is sampled over the three iterators' box on a `PlotPoints` grid,
 * and drawn at `Contours`' levels: the level 0 unless they are listed, or counted (evenly spaced over the values).
 */
export function contourPlan3dOf(settings: Readonly<Record<string, string>>): SurfacePlan {
  const styles: readonly GraphicsLook[] | undefined = looksOf(settings["contour-style"]);
  const contours = contoursOf(settings["contours"]);
  return boxPlan3d("ContourPlot3D", settings, ({ grids, domains, view }) => {
    const leveled = grids.flatMap((grid) => {
      const extent = extentOf(grid.values);
      if (extent === undefined) return [];
      const levels = "levels" in contours ? contours.levels : evenLevels(extent, contours.count);
      return levels.map((level, k) => ({ grid, level, along: (k + 0.5) / levels.length }));
    });
    if (leveled.length === 0) return { empty: `no real value of ${settings["value"]} on the plotted domain` };
    // One surface takes the plot's color; the levels of one function run along the gradient, and several functions are told apart.
    const palette = plotPalette(view);
    const categories = grids.length > 1 ? categoryColors(palette, leveled.length) : undefined;
    const surfaces = leveled.map(({ grid, level, along }, k): LevelSurface => {
      const style = styles?.[k % styles.length];
      const fallback = leveled.length === 1 ? DEFAULT_PLOT_STYLE : (categories?.[k] ?? rampColor(palette, along));
      return { mesh: isosurface(grid, level), color: style?.color ?? fallback, opacity: style?.opacity };
    });
    if (!surfaces.some((s) => s.mesh.triangles.length > 0)) {
      const levels = [...new Set(leveled.map((l) => l.level))].join(", ");
      return { empty: `${settings["value"]} does not reach ${levels} on the plotted domain` };
    }
    return { box: contourSurfaceBox(surfaces, domains, view) };
  });
}
