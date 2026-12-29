// `ContourPlot3D`: the level surfaces of a function of three variables. The function is sampled on a box grid
// by the compiled code every surface uses, each level is meshed (`isosurface.ts`), and the meshes lower to the
// boxes a parametric surface does: a `GraphicsComplex3DBox` of vertices with their normals and a `Polygon3DBox`
// of triangles (role `Surface`), so a drawer needs nothing new. What a figure meshed over a box shares is here too,
// for `RegionPlot3D`: the plan that samples the box, its `PlotRange` and its `ColorFunction`.

import { type Box, graphics3d, graphicsComplex3d, polygon3d, tag } from "@notatio/boxes";
import type { GraphicsLook } from "./directives.ts";
import { chrome, emptyBox, type Graphics3dOptions } from "./graphics-3d-box.ts";
import { DEFAULT_PLOT_STYLE, graphics3dOptionsOf, gridAxis } from "./graphics-3d-lowering.ts";
import { type Isosurface, isosurface, type ScalarGrid } from "./isosurface.ts";
import { categoryColors, plotPalette, rampColor } from "./plot-color.ts";
import { lineLooksOf, spanOf } from "./plot-lowering.ts";
import type { FunctionOptions, PointFunctions, SurfaceDrawn, SurfacePlan } from "./plot-sample.ts";
import type { ColorAt, NameAt } from "./point-function.ts";
import { trimSurface } from "./surface-trim.ts";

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

type Box3 = readonly [Range, Range, Range];

/** A surface's colors where it has more than one: a color at each vertex, and each triangle's at its middle. */
export interface SurfacePaint {
  readonly vertices: readonly string[];
  readonly faces: readonly string[];
}

/** One level surface as it is drawn. */
export interface LevelSurface {
  readonly mesh: Isosurface;
  readonly color: string;
  readonly opacity?: number | undefined;
  /** `ColorFunction`'s colors, in place of `color`. */
  readonly paint?: SurfacePaint | undefined;
}

/**
 * `mesh` colored by `ColorFunction` at each point of it in `box`: the function is given `(x, y, z)`, then `value`
 * where the head has a fourth argument (`ContourPlot3D`'s `f`), scaled to 0..1 over the box and as they are. A
 * color is itself and a number is placed on `view`'s gradient; with no function (a gradient's name alone), or where
 * it has no value, the point takes the gradient at its argument `place`, scaled. A drawer that shades reads the
 * vertices' colors, and one that fills flat (the SVG painter) the triangles'.
 */
export function surfacePaint(
  mesh: Isosurface,
  box: Box3,
  view: Graphics3dOptions,
  place: number,
  colorFunction?: ColorAt,
  value?: { readonly raw: number; readonly scaled: number },
): SurfacePaint {
  const palette = plotPalette(view);
  const unit = (v: number, [lo, hi]: Range): number => (hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0.5);
  const colorAt = (p: readonly number[]): string => {
    const raw = value === undefined ? [...p] : [...p, value.raw];
    const scaled = [unit(p[0]!, box[0]), unit(p[1]!, box[1]), unit(p[2]!, box[2])];
    if (value !== undefined) scaled.push(value.scaled);
    const chosen = colorFunction?.(scaled, raw);
    if (typeof chosen === "string") return chosen;
    const at = chosen !== undefined && Number.isFinite(chosen) ? chosen : scaled[place]!;
    return rampColor(palette, Math.max(0, Math.min(1, at)));
  };
  const middle = (triangle: readonly number[]): number[] =>
    [0, 1, 2].map((axis) => triangle.reduce((sum, v) => sum + mesh.vertices[v]![axis]!, 0) / triangle.length);
  return { vertices: mesh.vertices.map(colorAt), faces: mesh.triangles.map((t) => colorAt(middle(t))) };
}

/** Level surfaces in the box of `range`, each a complex of its own; none with a triangle is an empty frame. */
export function contourSurfaceBox(
  surfaces: readonly LevelSurface[],
  range: Box3,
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
    drawn.map(({ mesh, color, opacity, paint }) =>
      graphicsComplex3d(
        mesh.vertices.map((p) => [...p]),
        [
          tag(
            polygon3d({
              Indices: mesh.triangles.map((t) => [...t]),
              FaceColors: paint === undefined ? mesh.triangles.map(() => color) : [...paint.faces],
              // A face seen through is not stroked: the strokes of the faces behind it would show as a net.
              EdgeWidth: opacity === undefined ? 0.5 : 0,
              Role: "Surface",
              ...(opacity !== undefined && { Opacity: opacity }),
            }),
            "Surface",
          ),
        ],
        {
          VertexNormals: mesh.normals.map((n) => [...n]),
          VertexColors: paint === undefined ? mesh.vertices.map(() => color) : [...paint.vertices],
        },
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

/** `PlotRange` along one axis: its ends, `Automatic` (what the surface spans), or undefined for the iterator's own. */
type AxisRange = Range | "Automatic" | undefined;

/** `plot-range` as the settings write it: `{"x": [lo, hi] | "Automatic", …}`, an axis left out being the iterator's. */
function boxRangeOf(text: string | undefined): readonly [AxisRange, AxisRange, AxisRange] {
  let stated: Record<string, unknown> = {};
  try {
    const read: unknown = JSON.parse(text?.trim() || "{}");
    if (typeof read === "object" && read !== null) stated = read as Record<string, unknown>;
  } catch {
    // Not a range: the iterators' box.
  }
  const axis = (entry: unknown): AxisRange => {
    if (entry === "Automatic") return entry;
    return Array.isArray(entry) && entry.length === 2 && entry.every(Number.isFinite) && entry[0] < entry[1]
      ? [entry[0] as number, entry[1] as number]
      : undefined;
  };
  return [axis(stated["x"]), axis(stated["y"]), axis(stated["z"])];
}

/** A function of three variables sampled over its box, and what the figure's settings say of its view. */
export interface BoxSamples {
  /** One grid per function of the source, in order. */
  readonly grids: readonly ScalarGrid[];
  /** The box sampled: the iterators', less what `PlotRange` cuts off. */
  readonly domains: Box3;
  readonly view: Graphics3dOptions;
  /** The function-valued options at a point's arguments: `(x, y, z)`, then the head's own. */
  readonly functions: PointFunctions;
  /** The box drawn around `meshes`: `PlotRange`'s along each axis it names, the iterator's along the rest. */
  readonly frame: (meshes: readonly Isosurface[]) => Box3;
}

/**
 * A plan that samples `settings["value"]`, a function of the three iterators' variables or a list of them, at the
 * nodes of a `PlotPoints` grid over their box, and hands the grids to `draw`. `PlotRange`'s ends cut the box
 * before it is sampled, so the grid is spent on what is drawn and a region is closed on the walls drawn; an axis it
 * leaves to the surface (`Automatic`) is framed by what was meshed. `functions` are the head's function-valued
 * options (`functionOptionsOf`), compiled beside the function.
 */
export function boxPlan3d(
  head: string,
  settings: Readonly<Record<string, string>>,
  functions: FunctionOptions,
  draw: (samples: BoxSamples) => SurfaceDrawn,
): SurfacePlan {
  const names = [settings["xvar"] || "x", settings["yvar"] || "y", settings["zvar"] || "z"] as const;
  const iterated = (["x-domain", "y-domain", "z-domain"] as const).map(
    (key) => spanOf(settings[key]) ?? ([-1, 1] as const),
  ) as unknown as Box3;
  const stated = boxRangeOf(settings["plot-range"]);
  const domains = iterated.map((domain, k): Range => {
    const range = stated[k];
    return typeof range === "object" ? [Math.max(domain[0], range[0]), Math.min(domain[1], range[1])] : domain;
  }) as unknown as Box3;
  const sides = sidesOf(settings["plot-points"]);
  const view = graphics3dOptionsOf(settings);
  const frame = (meshes: readonly Isosurface[]): Box3 =>
    iterated.map((domain, k): Range => {
      const range = stated[k];
      if (range === undefined) return domain;
      if (range !== "Automatic") return range;
      const spanned = extentOf(meshes.flatMap((mesh) => mesh.vertices.map((p) => p[k]!)));
      // A surface flat along an axis spans no box there: the iterator's.
      return spanned !== undefined && spanned[0] < spanned[1] ? spanned : domain;
    }) as unknown as Box3;
  return {
    head,
    sources: [settings["value"] ?? "", ...functions.sources],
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
      // The names an option reads: the coordinates, then the call's own variables, which stand for the same three.
      const bound: NameAt[] = [["x", 0], ["y", 1], ["z", 2], ...names.map((name, k): NameAt => [name, k])];
      const read = functions.read(loaded.slice(1), bound, look.bindings);
      if ("unbound" in read) return read;
      if (domains.some(([lo, hi]) => !(lo < hi)))
        return { empty: `PlotRange -> ${settings["plot-range"]} leaves none of the plotted box` };
      const [xs, ys, zs] = [0, 1, 2].map((k) => {
        const axis = gridAxis(domains[k]![0], domains[k]![1], sides[k]!);
        // The last node of an axis `PlotRange` cuts is its end itself, not a rounding of it: a face there is on the box's wall.
        if (typeof stated[k] === "object") axis[axis.length - 1] = domains[k]![1];
        return axis;
      }) as [number[], number[], number[]];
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
      return draw({ grids, domains, view, functions: read, frame });
    },
  };
}

/**
 * The plan for `ContourPlot3D` from its settings: `value` is the function whose levels are drawn (an equation's
 * difference of sides), or a list of them. Each is sampled over the three iterators' box on a `PlotPoints` grid,
 * and drawn at `Contours`' levels: the level 0 unless they are listed, or counted (evenly spaced over the values).
 * `RegionFunction`'s margin, of `(x, y, z, f)`, trims each surface where it is zero. `ColorFunction`, of the same
 * four, colors a surface along it and wins over `ContourStyle`'s color; a gradient's name alone colors each surface
 * by its level's place among the function's values in the box. A level `ContourStyle` hides (`None` in its list) is
 * not meshed: it keeps its place in the styles' cycle and among the colors, and the box and what is said of an
 * empty figure are of the levels drawn. Every level hidden (`ContourStyle -> None`) is an empty frame.
 */
export function contourPlan3dOf(settings: Readonly<Record<string, string>>, functions: FunctionOptions): SurfacePlan {
  const styles: readonly (GraphicsLook | null)[] | undefined =
    settings["contour-style"] === '"None"' ? [null] : lineLooksOf(settings["contour-style"]);
  const contours = contoursOf(settings["contours"]);
  return boxPlan3d("ContourPlot3D", settings, functions, ({ grids, view, functions: read, frame }) => {
    const asked = grids.flatMap((grid) => {
      const extent = extentOf(grid.values);
      if (extent === undefined) return [];
      const levels = "levels" in contours ? contours.levels : evenLevels(extent, contours.count);
      return levels.map((level, k) => ({ grid, level, extent, along: (k + 0.5) / levels.length }));
    });
    if (asked.length === 0) return { empty: `no real value of ${settings["value"]} on the plotted domain` };
    const categories = grids.length > 1 ? categoryColors(plotPalette(view), asked.length) : undefined;
    const leveled = asked.flatMap((level, k) => {
      const style = styles?.[k % styles.length];
      return style === null ? [] : [{ ...level, style, category: categories?.[k] }];
    });
    if (leveled.length === 0) return { box: contourSurfaceBox([], frame([]), view) };
    const said = [...new Set(leveled.map((l) => l.level))].join(", ");
    const whole = leveled.map(({ grid, level }) => isosurface(grid, level));
    if (!whole.some((mesh) => mesh.triangles.length > 0))
      return { empty: `${settings["value"]} does not reach ${said} on the plotted domain` };
    const { regionMargin, colorFunction } = read;
    const meshes =
      regionMargin === undefined
        ? whole
        : whole.map((mesh, k) =>
            trimSurface(
              mesh,
              mesh.vertices.map((p) => regionMargin([...p, leveled[k]!.level])),
            ),
          );
    if (!meshes.some((mesh) => mesh.triangles.length > 0))
      return { empty: `RegionFunction holds nowhere ${settings["value"]} is ${said} on the plotted domain` };
    const box = frame(meshes);
    // One surface takes the plot's color; the levels of one function run along the gradient, and several functions are told apart.
    const palette = plotPalette(view);
    const painted = colorFunction !== undefined || settings["gradient"] !== undefined;
    const surfaces = leveled.map(({ level, extent: [lo, hi], along, style, category }, k): LevelSurface => {
      const fallback = asked.length === 1 ? DEFAULT_PLOT_STYLE : (category ?? rampColor(palette, along));
      const value = { raw: level, scaled: hi > lo ? Math.max(0, Math.min(1, (level - lo) / (hi - lo))) : 0.5 };
      return {
        mesh: meshes[k]!,
        color: style?.color ?? fallback,
        opacity: style?.opacity,
        ...(painted && { paint: surfacePaint(meshes[k]!, box, view, 3, colorFunction, value) }),
      };
    });
    return { box: contourSurfaceBox(surfaces, box, view) };
  });
}
