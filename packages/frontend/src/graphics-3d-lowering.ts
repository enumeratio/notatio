// The figures in space as `makeBoxes` rules (the wiki's Archive-Box-Primitives-Design, §6 slice 7).
// `ListPlot3D` and `BarChart3D` hold their data, so they lower whole; `Plot3D` of an expression is
// a producer, like a 2-D plot: sampling needs a compiled kernel (the page's, or a session's), so the
// box holds the expression it came from and `Producer -> head`, and an environment that can sample
// asks for the grid (`surfaceBox`). A curve in space is `Graphics3D(Line(points))`, its points the
// value of an expression the page evaluates.

import type { Box } from "@notatio/boxes";
import { colorOf, NAMED_COLORS } from "./graphics-rules.ts";
import type { Json } from "./frame-json.ts";
import {
  barChart3dBox,
  type BarOptions,
  curveBox,
  type CurveOptions,
  type Graphics3dOptions,
  lineBox,
  meshBox,
  type PlotRangeSetting,
  scatterBox,
  stemBox,
} from "./graphics-3d-box.ts";
import { type GraphicsLook, lookOf } from "./directives.ts";
import { minMax, type Triple } from "./extent.ts";
import { categoryColors, plotPalette } from "./plot-color.ts";
import { meshSettingOf } from "./mesh-lines.ts";
import { CLIP_COLOR } from "./height-field.ts";
import { heightFaceColors } from "./height-color.ts";
import type { PointFunctions } from "./plot-sample.ts";
import type { Shading } from "./mesh-levels.ts";

/** The heads whose figures are `Graphics3DBox`es, drawn by `<graphics-3d-box>`. */
export const GRAPHICS_3D_HEADS: readonly string[] = [
  "Plot3D",
  "ParametricPlot3D",
  "RevolutionPlot3D",
  "SphericalPlot3D",
  "ComplexPlot3D",
  "ListPlot3D",
  "ListPointPlot3D",
  "ListLinePlot3D",
  "DiscretePlot3D",
  "BarChart3D",
  "Histogram3D",
  "Graphics3D",
];

/** The heads that draw a parametric surface or a space curve: each is a rewrite onto the one surface plan (`surfacePlanOf`). */
export const PARAMETRIC_3D_HEADS: readonly string[] = ["ParametricPlot3D", "RevolutionPlot3D", "SphericalPlot3D"];

/** The heads the one surface plan samples and draws (`surfacePlanOf`): `Plot3D`'s height fields, `DiscretePlot3D`'s integer grid and the parametric heads. */
export const SURFACE_PLAN_HEADS: readonly string[] = ["Plot3D", "DiscretePlot3D", ...PARAMETRIC_3D_HEADS];

const spellings = (heads: readonly string[]): string =>
  heads.flatMap((h) => [h, h.charAt(0).toLowerCase() + h.slice(1)]).join("|");
const SPACE_VALUE = new RegExp(`^\\s*(?:${spellings(GRAPHICS_3D_HEADS)})\\s*\\(`);

/** Whether `value` is a figure in space (`Plot3D(…)`, `BarChart3D([…])`), which `<graphics-3d-box>` draws. */
export const holdsGraphics3d = (value: string | undefined): boolean => SPACE_VALUE.test(value ?? "");

/** A figure's settings, the attributes its expression's options lower to (`graphics3dSettingsOf`). */
export type Graphics3dSettings = Readonly<Record<string, string>>;

const on = (v: string | undefined): boolean => v !== undefined && v !== "" && v !== "false";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function jsonOf(text: string | undefined): unknown {
  const t = text?.trim();
  if (!t) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

/** `lo,hi` as a pair of finite numbers, else undefined. */
function pairOf(text: string | undefined): [number, number] | undefined {
  const [a, b] = (text ?? "").split(",").map((s) => Number(s.trim()));
  return Number.isFinite(a) && Number.isFinite(b) ? [a!, b!] : undefined;
}

/** `[[x, y, z], …]` as points. */
export function triplesOf(data: unknown): Triple[] | undefined {
  if (!Array.isArray(data) || data.length === 0) return undefined;
  if (!data.every((p) => Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(isNumber))) return undefined;
  return (data as number[][]).map(([x, y, z]) => [x!, y!, z!] as const);
}

/** A rectangular matrix of heights; a non-number reads as a hole, so rows keep their length. */
export function matrixOf(data: unknown, flatIsARow = false): number[][] | undefined {
  if (!Array.isArray(data) || data.length === 0) return undefined;
  if (flatIsARow && data.every(isNumber)) return [data as number[]];
  if (!data.every((r) => Array.isArray(r))) return undefined;
  const rows = (data as unknown[][]).map((r) => r.map((v) => (isNumber(v) ? v : Number.NaN)));
  return rows.every((r) => r.length === rows[0]!.length && r.length > 0) ? rows : undefined;
}

/** Labels as a JSON list, or comma-separated; empty reads as undefined. */
function labelsOf(text: string | undefined): string[] | undefined {
  const listed = jsonOf(text);
  const parts = Array.isArray(listed)
    ? listed.map(String)
    : (text ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : undefined;
}

/**
 * Bin scattered `points` onto an `nx` by `ny` grid, each cell holding the mean z of the points that
 * fall in it (`NaN` where none do). Binning by position, rather than fitting an interpolant, keeps
 * the result an exact function of the input.
 */
export function gridFromPoints(
  points: readonly Triple[],
  nx: number,
  ny: number,
): { grid: number[][]; xs: number[]; ys: number[] } {
  const cols = Math.max(1, Math.round(nx));
  const rows = Math.max(1, Math.round(ny));
  const usable = points.filter((p) => p.every(Number.isFinite));
  const span = (k: number): [number, number] => {
    const values = usable.map((p) => p[k]!);
    if (values.length === 0) return [0, 1];
    const [lo, hi] = minMax(values);
    return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
  };
  const [xlo, xhi] = span(0);
  const [ylo, yhi] = span(1);
  const sums = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
  const hits = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
  const bin = (v: number, lo: number, hi: number, count: number): number =>
    Math.max(0, Math.min(count - 1, Math.floor(((v - lo) / (hi - lo || 1)) * count)));
  for (const p of usable) {
    const i = bin(p[0], xlo, xhi, cols);
    const j = bin(p[1], ylo, yhi, rows);
    sums[j]![i]! += p[2];
    hits[j]![i]! += 1;
  }
  return {
    grid: sums.map((r, j) => r.map((s, i) => (hits[j]![i]! > 0 ? s / hits[j]![i]! : Number.NaN))),
    xs: Array.from({ length: cols }, (_, i) => (cols > 1 ? xlo + ((xhi - xlo) * i) / (cols - 1) : xlo)),
    ys: Array.from({ length: rows }, (_, j) => (rows > 1 ? ylo + ((yhi - ylo) * j) / (rows - 1) : ylo)),
  };
}

const number = (v: string | undefined): number | undefined => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : undefined;
};

/** `count` evenly spaced values from `lo` to `hi`. */
export const gridAxis = (lo: number, hi: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => lo + ((hi - lo) * i) / (count - 1));

/**
 * Most samples a side the painter is handed: a grid of 150 is ~22k faces, where the GPU's 400 is ~160k, too many to
 * hand it as SVG polygons. A figure sampled finer on the GPU (`Gpu -> 400`) that falls back to the painter (no
 * WebGL, a lost context) is thinned to this.
 */
export const MAX_SURFACE_SAMPLES = 150;

/** The `cap` or fewer indices that pick evenly from `count`, the first and the last among them. */
export function thinIndices(count: number, cap: number = MAX_SURFACE_SAMPLES): number[] {
  if (count <= cap) return Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: cap }, (_, k) => Math.round((k * (count - 1)) / (cap - 1)));
}

/** A row-major grid (`grid[j][i]`) keeping the rows and columns `thinIndices` picks. */
export const thinGrid = <T>(grid: readonly (readonly T[])[], rows: readonly number[], cols: readonly number[]): T[][] =>
  rows.map((j) => cols.map((i) => grid[j]![i]!));

/** A curve whose points are written out (`Graphics3D(Line([[0, 0, 0], …]))`), lowered whole; undefined when they are an expression to evaluate. */
export function literalCurveBox(settings: Graphics3dSettings): Box | undefined {
  const points = triplesOf(jsonOf(settings["value"]));
  return points && curveBox(points, { ...curveOptionsOf(settings), marker: number(settings["phase"]) });
}

/** A style setting (`PlotStyle`, `MeshStyle`) as the looks it gives: a list is one look each, anything else is one for all. */
export function looksOf(text: string | undefined): GraphicsLook[] | undefined {
  const written = jsonOf(text) as Json;
  if (written === undefined) return undefined;
  const entries = Array.isArray(written) && written[0] === "List" ? (written.slice(1) as Json[]) : [written];
  const looks = entries.map((entry) => lookOf(entry));
  return looks.every((look): look is GraphicsLook => look !== undefined) && looks.length > 0 ? looks : undefined;
}

/**
 * `MeshShading` as the colors of its bands: a list of directives (a directive without a color keeps the face's own),
 * or a matrix of them; `None` is a hole.
 */
export function meshShadingOf(text: string | undefined): Shading | undefined {
  const written = jsonOf(text) as Json;
  if (!Array.isArray(written) || written[0] !== "List") return undefined;
  const entries = written.slice(1) as Json[];
  const colorOfEntry = (entry: Json): string | null | undefined => (entry === "None" ? null : lookOf(entry)?.color);
  const matrix = entries.length > 0 && entries.every((e) => Array.isArray(e) && e[0] === "List");
  const rows = matrix ? entries.map((r) => (r as Json[]).slice(1).map(colorOfEntry)) : [entries.map(colorOfEntry)];
  return rows.every((r) => r.length > 0) && rows.length > 0 ? { matrix, rows } : undefined;
}

/** `ClippingStyle` as the look of a cap: none for `None` (and absent), a neutral gray for `Automatic`, else the directive. */
function clippingOf(text: string | undefined): GraphicsLook | undefined {
  const written = jsonOf(text) as Json;
  if (written === undefined || written === "None") return undefined;
  return written === "Automatic" ? { color: CLIP_COLOR } : { color: CLIP_COLOR, ...lookOf(written) };
}

/** `filling`: `Bottom`, `Top`, `Axis`, or a height. */
function fillingOf(text: string | undefined): Graphics3dOptions["filling"] {
  const t = text?.trim();
  if (t === "Bottom" || t === "Top" || t === "Axis") return t;
  return number(t);
}

/** `PlotRange` as the surface's cut: the windows it names (`{"x": [lo, hi], "z": "Automatic"}`). */
function plotRangeOf(text: string | undefined): PlotRangeSetting | undefined {
  const range = jsonOf(text);
  return typeof range === "object" && range !== null ? (range as PlotRangeSetting) : undefined;
}

/** `box-ratios`: three positive numbers, else the head's own framing. */
function boxRatiosOf(text: string | undefined): readonly [number, number, number] | undefined {
  const sides = (text ?? "").split(",").map((s) => Number(s.trim()));
  return sides.length === 3 && sides.every((n) => Number.isFinite(n) && n > 0)
    ? (sides as unknown as [number, number, number])
    : undefined;
}

/** What a figure's settings say about how it is drawn: the chrome, the view, the colors. */
export function graphics3dOptionsOf(settings: Graphics3dSettings): Graphics3dOptions {
  const axesLabel = jsonOf(settings["axes-label"]);
  return {
    ...(settings["boxed"] === "false" && { boxed: false }),
    ...((settings["lighting"] === "Neutral" || settings["lighting"] === "None") && { lighting: settings["lighting"] }),
    ...(Array.isArray(axesLabel) && { axesLabel: axesLabel.map(String) }),
    ...(settings["mesh"] !== undefined && { mesh: meshSettingOf(settings["mesh"]) }),
    ...(looksOf(settings["mesh-style"]) && { meshStyles: looksOf(settings["mesh-style"])! }),
    ...(clippingOf(settings["clipping-style"]) && { clipping: clippingOf(settings["clipping-style"])! }),
    ...(fillingOf(settings["filling"]) !== undefined && { filling: fillingOf(settings["filling"])! }),
    ...(looksOf(settings["filling-style"]) && { fillingStyle: looksOf(settings["filling-style"])![0]! }),
    ...(meshShadingOf(settings["mesh-shading"]) && { meshShading: meshShadingOf(settings["mesh-shading"])! }),
    ...(looksOf(settings["plot-style"]) && { plotStyle: looksOf(settings["plot-style"])! }),
    ...(plotRangeOf(settings["plot-range"]) && { plotRange: plotRangeOf(settings["plot-range"])! }),
    ...(boxRatiosOf(settings["box-ratios"]) && { boxRatios: boxRatiosOf(settings["box-ratios"])! }),
    axes: settings["axes"] !== "false",
    azimuth: number(settings["azimuth"]),
    elevation: number(settings["elevation"]),
    zoom: number(settings["zoom"]),
    title: settings["label"] || undefined,
    xScale: settings["x-scale"],
    yScale: settings["y-scale"],
    zScale: settings["z-scale"],
    colorLegend: on(settings["color-legend"]),
    gradient: settings["gradient"],
    discrete: settings["discrete"],
    reverse: on(settings["reverse"]),
  };
}

/** The length of a point's row: `[x, y, z]`. */
const TRIPLE = 3;

/** The color of a point cloud or a parametric surface by default: one that reads on a light and on a dark page, as `PlotStyle` gives it. */
export const DEFAULT_PLOT_STYLE = NAMED_COLORS["Blue"]!;

/** `ListPointPlot3D`: triples as a scatter of points, one `PlotStyle` color unless `ColorFunction` asks for a gradient. */
export function pointBoxOfSettings(settings: Graphics3dSettings): Box | undefined {
  const points = triplesOf(jsonOf(settings["data"]));
  const size = number(settings["size"]);
  const cue = number(settings["depth-cue"]);
  return points
    ? scatterBox(points, {
        ...graphics3dOptionsOf(settings),
        zRange: pairOf(settings["z-range"] ?? settings["zrange"]),
        size: size !== undefined && size > 0 ? size : undefined,
        depthCue: cue !== undefined && cue >= 0 ? cue : undefined,
        ...(settings["gradient"] === undefined && {
          color: colorOf(jsonOf(settings["plot-style"]) as never) ?? DEFAULT_PLOT_STYLE,
        }),
      })
    : undefined;
}

/** `ListLinePlot3D`: a polyline of triples, or a list of them, each one `PlotStyle` color unless `ColorFunction` asks for a gradient. */
export function lineBoxOfSettings(settings: Graphics3dSettings): Box | undefined {
  const parsed = jsonOf(settings["data"]);
  const one = triplesOf(parsed);
  const several = Array.isArray(parsed) ? parsed.map(triplesOf) : [];
  const lines = one !== undefined ? [one] : several.every((line) => line !== undefined) ? (several as Triple[][]) : [];
  if (lines.length === 0) return undefined;
  const styles = looksOf(settings["plot-style"]);
  const colors = styles?.map((look) => colorOf(look as never) ?? DEFAULT_PLOT_STYLE);
  return lineBox(lines, {
    ...graphics3dOptionsOf(settings),
    zRange: pairOf(settings["z-range"] ?? settings["zrange"]),
    ...(settings["gradient"] === undefined && {
      colors: colors ?? (lines.length === 1 ? [DEFAULT_PLOT_STYLE] : categoryColors(plotPalette(), lines.length)),
    }),
  });
}

/** `DiscretePlot3D` of `ExtentSize -> None`, its default: the integer grid's values as points on stems. */
export function stemBoxOfPoints(points: readonly Triple[], settings: Graphics3dSettings): Box {
  return stemBox(points, {
    ...graphics3dOptionsOf(settings),
    ...(settings["gradient"] === undefined && {
      color: colorOf(jsonOf(settings["plot-style"]) as never) ?? DEFAULT_PLOT_STYLE,
    }),
  });
}

/**
 * Where a count of bins puts a variable's edges: multiples of the smallest 1, 2 or 5 times a power of ten whose
 * bins, from the one holding the least value to the one holding the greatest, are no more than `count`.
 */
export function binEdges(values: readonly number[], count: number): number[] {
  const [lo, hi] = minMax(values);
  const target = Math.max(1, Math.round(count));
  const start = Math.floor(Math.log10((hi - lo || 1) / target)) - 1;
  for (let step = 0; ; step++) {
    const width = [1, 2, 5][step % 3]! * 10 ** (start + Math.floor(step / 3));
    const first = Math.floor(lo / width);
    const bins = Math.floor(hi / width) - first + 1;
    if (bins <= target)
      return Array.from({ length: bins + 1 }, (_, k) => Number(((first + k) * width).toPrecision(12)));
  }
}

/** The most values Wand's pilot estimate pairs up (it is quadratic); more are thinned evenly. */
const WAND_SAMPLE_MAX = 2000;

/** The relative slack with which a gap counts as a multiple of the lattice step. */
const LATTICE_SLACK = 1e-9;

/** Below this many lattice steps a Wand width reads as one step: each value on the lattice gets its own bin. */
const LATTICE_CENTRED_RATIO = 2.5;

/** The 1, 2 or 5 times a power of ten nearest `width`. */
function niceWidth(width: number): number {
  const decade = 10 ** Math.floor(Math.log10(width));
  return [1, 2, 5, 10].map((m) => m * decade).reduce((a, b) => (Math.abs(b - width) < Math.abs(a - width) ? b : a));
}

/**
 * Wand's one-level rule for a histogram's bin width, h = (6 / (-psi2 n))^(1/3), with psi2 (the integrated
 * squared slope's estimate) from a Gaussian kernel whose bandwidth takes the normal-scale psi4. Undefined
 * for fewer than two values or no spread.
 */
function wandWidth(values: readonly number[]): number | undefined {
  const sorted = values.toSorted((a, b) => a - b);
  const n = sorted.length;
  const at = (q: number): number => sorted[Math.min(n - 1, Math.floor(q * n))]!;
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(sorted.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1));
  const robust = (at(0.75) - at(0.25)) / 1.349;
  const scale = robust > 0 ? Math.min(sd, robust) : sd;
  if (!(scale > 0)) return undefined;
  const psi4 = 3 / (8 * Math.sqrt(Math.PI) * scale ** 5);
  const g = (2 / Math.sqrt(2 * Math.PI) / (psi4 * n)) ** (1 / 5);
  const stride = Math.ceil(n / WAND_SAMPLE_MAX);
  const sample = sorted.filter((_, i) => i % stride === 0);
  let sum = 0;
  for (const a of sample)
    for (const b of sample) {
      const u = (a - b) / g;
      sum += ((u * u - 1) * Math.exp((-u * u) / 2)) / Math.sqrt(2 * Math.PI) / g ** 3;
    }
  const psi2 = sum / sample.length ** 2;
  return psi2 < 0 ? (6 / (-psi2 * n)) ** (1 / 3) : undefined;
}

/** The spacing of the lattice the values sit on (the gcd of their gaps), when it is 1, 2 or 5 times a power of ten. */
function latticeStep(values: readonly number[]): number | undefined {
  const sorted = [...new Set(values)].toSorted((a, b) => a - b);
  if (sorted.length < 2) return undefined;
  const slack = LATTICE_SLACK * Math.max(Math.abs(sorted[0]!), Math.abs(sorted.at(-1)!), 1);
  const gcd = (a: number, b: number): number => {
    const r = a % b;
    return r < slack || b - r < slack ? b : gcd(b, r);
  };
  const gaps = sorted.slice(1).map((v, i) => v - sorted[i]!);
  const step = gaps.reduce((g, d) => gcd(Math.max(g, d), Math.min(g, d)));
  return Math.abs(niceWidth(step) - step) < LATTICE_SLACK * step ? step : undefined;
}

/** Fewer values than this are too few for Wand's pilot estimate: the default takes Scott's width, as `HistogramList` does. */
const WAND_MIN_COUNT = 10;

/** Scott's normal-reference width, 3.49 s n^(-1/3), for spread `s`. */
const scottWidth = (values: readonly number[]): number | undefined => {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1));
  return sd > 0 ? (3.49 * sd) / Math.cbrt(n) : undefined;
};

/**
 * Where `Histogram3D`'s default puts a variable's edges, as `HistogramList` does: Wand's width rounded to a
 * nice one (Scott's below `WAND_MIN_COUNT` values or where Wand's estimate fails), or one lattice step where the
 * values sit on a lattice and Wand's width is under `LATTICE_CENTRED_RATIO` of them: that bin is centred on each
 * value, so integer data bin on the half-integers. All values equal take one bin of a nice width at the value:
 * from the value up when it is not positive, else from the multiple of the width at or below it.
 */
export function automaticBinEdges(values: readonly number[]): number[] {
  const [lo, hi] = minMax(values);
  if (lo === hi) {
    const width = lo > 0 ? niceWidth(lo) : 1;
    const first = lo > 0 ? Math.floor(lo / width) * width : lo;
    return [first, first + width].map((e) => Number(e.toPrecision(12)));
  }
  const wand = values.length < WAND_MIN_COUNT ? undefined : wandWidth(values);
  const spread = wand ?? scottWidth(values);
  if (spread === undefined) return binEdges(values, 1);
  const step = latticeStep(values);
  const centred = step !== undefined && spread < LATTICE_CENTRED_RATIO * step;
  const width = centred ? step : niceWidth(spread);
  const first = centred ? lo - width / 2 : Math.floor(lo / width) * width;
  const bins = Math.floor((hi - first) / width + LATTICE_SLACK) + 1;
  return Array.from({ length: bins + 1 }, (_, k) => Number((first + k * width).toPrecision(12)));
}

/**
 * `Histogram3D`: pairs binned by `bins` (a count, or one per variable; Wand's rule where absent) and drawn as bars.
 * `histogram-scale` is `Count` (the default), `Probability` (counts over the total) or `PDF` (also over a bin's area).
 */
export function histogramBoxOfSettings(settings: Graphics3dSettings): Box | undefined {
  const parsed = jsonOf(settings["data"]);
  if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
  if (!parsed.every((p) => Array.isArray(p) && p.length === 2 && p.every(isNumber))) return undefined;
  const pairs = parsed as [number, number][];
  const [bx, by] = (settings["bins"] ?? "").split(",").map((s) => number(s.trim()));
  const edgesOf = (values: number[], count: number | undefined): number[] =>
    count === undefined ? automaticBinEdges(values) : binEdges(values, count);
  const [xs, ys] = [
    edgesOf(
      pairs.map((p) => p[0]),
      bx,
    ),
    edgesOf(
      pairs.map((p) => p[1]),
      by ?? bx,
    ),
  ];
  const counts = Array.from({ length: ys.length - 1 }, () => Array.from({ length: xs.length - 1 }, () => 0));
  const cell = (edges: readonly number[], v: number): number =>
    Math.max(
      0,
      Math.min(
        edges.length - 2,
        edges.findLastIndex((e) => e <= v),
      ),
    );
  for (const [x, y] of pairs) counts[cell(ys, y)]![cell(xs, x)]!++;
  const scale = settings["histogram-scale"];
  const area = (i: number, j: number): number => (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);
  const heights =
    scale === "Probability"
      ? counts.map((row) => row.map((c) => c / pairs.length))
      : scale === "PDF"
        ? counts.map((row, j) => row.map((c, i) => c / pairs.length / area(i, j)))
        : counts;
  // The bars stand on data axes, each centred on its bin.
  const centres = (edges: readonly number[]): number[] => edges.slice(1).map((e, k) => (edges[k]! + e) / 2);
  return barChart3dBox(heights, {
    ...graphics3dOptionsOf(settings),
    gap: 0,
    places: { xs: centres(xs), ys: centres(ys), steps: [xs[1]! - xs[0]!, ys[1]! - ys[0]!] },
  });
}

/** `ListPlot3D`: a height grid (or scattered triples, binned onto one) as a mesh, its `ColorFunction` and `MeshFunctions` as `functions` read them. */
export function listBoxOfSettings(settings: Graphics3dSettings, functions: PointFunctions = {}): Box | undefined {
  const parsed = jsonOf(settings["data"]);
  const points = triplesOf(parsed);
  const view = graphics3dOptionsOf(settings);
  const zRange = pairOf(settings["z-range"] ?? settings["zrange"]);
  const size = Math.max(2, Math.min(120, number((settings["plot-points"] ?? "").split(",")[0]) ?? 12));
  // Rows of three numbers are triples, except a 3 x 3 array, which is a small grid of heights: any
  // other count of triples would otherwise read as a tall grid with three columns.
  const triples =
    points !== undefined && points.length !== TRIPLE && (parsed as unknown[][]).every((r) => r.length === TRIPLE);
  const heights = triples ? undefined : matrixOf(parsed);
  const binned = heights ? undefined : points ? gridFromPoints(points, size, size) : undefined;
  const grid = heights ?? binned?.grid;
  if (grid === undefined) return undefined;
  const origin = heights ? 1 : 0;
  const index = (n: number): number[] => Array.from({ length: n }, (_, k) => k + origin);
  // The functions see the data's coordinates: a data matrix's are its indices, scattered points' their bins' positions.
  const xs = binned?.xs ?? index(grid[0]!.length);
  const ys = binned?.ys ?? index(grid.length);
  const at = (axis: readonly number[], t: number): number => {
    const k = Math.max(0, Math.min(axis.length - 1, t - origin));
    const lo = Math.min(Math.floor(k), axis.length - 2);
    return axis.length < 2 ? axis[0]! : axis[lo]! + (k - lo) * (axis[lo + 1]! - axis[lo]!);
  };
  const { colorFunction, meshFunctions } = functions;
  return meshBox(grid, {
    ...view,
    zRange,
    wireframe: on(settings["wireframe"]),
    origin,
    ...(meshFunctions && {
      meshFunctions: (raw: readonly number[]) => meshFunctions([at(xs, raw[0]!), at(ys, raw[1]!), raw[2]!]),
    }),
    ...(colorFunction && { faceColor: heightFaceColors(colorFunction, grid, xs, ys, view) }),
  });
}

/** `BarChart3D`: a matrix of heights (a flat list is one row) as bars. */
export function barBoxOfSettings(settings: Graphics3dSettings): Box | undefined {
  const matrix = matrixOf(jsonOf(settings["data"]), true);
  const gap = number(settings["gap"]);
  const options: BarOptions = {
    ...graphics3dOptionsOf(settings),
    gap: gap !== undefined && gap >= 0 ? gap : undefined,
    zRange: pairOf(settings["z-range"] ?? settings["zrange"]),
    rowLabels: labelsOf(settings["row-labels"]),
    colLabels: labelsOf(settings["col-labels"]),
  };
  return matrix && barChart3dBox(matrix, options);
}

/** A curve's settings: the torus it lies on, whether it closes, and its default view. */
export function curveOptionsOf(settings: Graphics3dSettings): CurveOptions {
  const torus = (settings["torus"] ?? "").split(",").map((t) => Number(t.trim()));
  const [major, minor] = torus;
  return {
    ...graphics3dOptionsOf(settings),
    axes: false,
    closed: on(settings["closed"]),
    torus: isNumber(major) && isNumber(minor) && major > 0 && minor > 0 ? { major, minor } : undefined,
  };
}
