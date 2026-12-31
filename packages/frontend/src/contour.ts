// Contour plots as a `GraphicsBox` (the wiki's Archive-Box-Primitives-Design, §6 slice 7): a sampled
// grid of z-values in, iso-lines (a `LineBox` per level) or filled bands (a `RasterBox`) in data
// coordinates out, with the frame as options. The marching-squares core (`marchingSquares`) is
// dependency-free and unit-tested on its own; the element layer (`plot-view.ts`) does the
// compute-engine grid sampling, and `renderPlot` draws the box. `grid[j][i]` is z at the (i-th x,
// j-th y) sample -- the same row-major convention as plot3d.ts's height grids.

import { type Box, type BoxNode, graphics, line, type OptionValue, raster, style, tag } from "@notatio/boxes";
import { niceTicks } from "./plot.ts";
import { fieldChrome, fieldImageSize, renderPlot } from "./plot-box.ts";
import {
  barLegend,
  categoryColors,
  colorAtValue,
  COLOR_SCALE,
  type ColorOptions,
  gradientBar,
  onPage,
  plotPalette,
  rampColor,
} from "./plot-color.ts";
import { type GraphicsLook, pixels } from "./directives.ts";
import { minMax } from "./extent.ts";
import type { CellOut } from "./field-exclusions.ts";
import type { ColorAt } from "./point-function.ts";

export interface ContourPoint {
  x: number;
  y: number;
}

export type ContourSegment = readonly [ContourPoint, ContourPoint];

type Grid = readonly (readonly number[])[];

/**
 * How near a saddle cell's center value must be to the level, as a share of the grid's range about the
 * level, to count as on it: `x y` on an even grid has a corner value of ±d^2 at the origin's cell and a
 * center of exactly 0, and `x^2 - y^2` there has corners of rounding noise.
 */
const LEVEL_TOLERANCE = 1e-9;

/** Linear interpolation of the level crossing between two corner samples. */
function crossing(level: number, pa: ContourPoint, va: number, pb: ContourPoint, vb: number): ContourPoint {
  const t = va === vb ? 0.5 : (level - va) / (vb - va);
  return { x: pa.x + t * (pb.x - pa.x), y: pa.y + t * (pb.y - pa.y) };
}

/**
 * Extract the iso-line segments of `grid` at `level` via marching squares.
 * `xs` / `ys` give each column/row's data-space coordinate (length must match
 * the grid's column/row count). A cell touching a non-finite sample is
 * skipped. The classic 16-case table, with the two saddle cases (5 and 10)
 * resolved by the cell's center value (the mean of its corners) against `level`
 * -- deterministic and side-effect-free, so the same grid always yields the
 * same segments. A center on the level (within `LEVEL_TOLERANCE` of the grid's
 * range) is a crossing of two branches, as `x y` at 0 and `x^2 - y^2` at 0 are
 * at a cell center: the four edge points join through it, and neither pairing
 * is picked, which would draw the branches as two curves that avoid each other.
 * A sample on the level to within the same tolerance is on it: rounding noise
 * (`x^2 - y^2` on a grid symmetric about 0) is not a side to pair around.
 */
export function marchingSquares(
  grid: Grid,
  xs: readonly number[],
  ys: readonly number[],
  level: number,
  cellOut?: CellOut,
): ContourSegment[] {
  const ny = grid.length;
  const nx = ny > 0 ? grid[0].length : 0;
  if (nx < 2 || ny < 2 || xs.length < nx || ys.length < ny) return [];

  const [lowest, highest] = minMax(grid.flat().filter(Number.isFinite));
  const onLevel = LEVEL_TOLERANCE * Math.max(Math.abs(lowest - level), Math.abs(highest - level), 0);
  /** A sample on the level, to within `onLevel`, is on it exactly: rounding noise is not a side. */
  const snapped = (v: number): number => (Math.abs(v - level) <= onLevel ? level : v);
  /** Whether a sample in the ring of vertices around the cell at `(i, j)` is off the level. */
  const offLevelAround = (i: number, j: number): boolean => {
    for (let r = j - 1; r <= j + 2; r++)
      for (let c = i - 1; c <= i + 2; c++) {
        if (r >= j && r <= j + 1 && c >= i && c <= i + 1) continue;
        const v = grid[r]?.[c];
        if (v !== undefined && Number.isFinite(v) && snapped(v) !== level) return true;
      }
    return false;
  };

  const segments: ContourSegment[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      if (cellOut?.(i, j)) continue;
      const vTL = snapped(grid[j][i]);
      const vTR = snapped(grid[j][i + 1]);
      const vBR = snapped(grid[j + 1][i + 1]);
      const vBL = snapped(grid[j + 1][i]);
      if (![vTL, vTR, vBR, vBL].every(Number.isFinite)) continue;

      const pTL: ContourPoint = { x: xs[i], y: ys[j] };
      const pTR: ContourPoint = { x: xs[i + 1], y: ys[j] };
      const pBR: ContourPoint = { x: xs[i + 1], y: ys[j + 1] };
      const pBL: ContourPoint = { x: xs[i], y: ys[j + 1] };

      // Corners on the level: three are an L, whose two edges the level runs along (`x y` at 0 on an odd
      // grid, where the branches are grid lines); four are two diagonals crossing, if the cell is not
      // inside a patch that lies on the level all round.
      const corners = [pTL, pTR, pBR, pBL];
      const onCorners = [vTL, vTR, vBR, vBL].map((v) => v === level);
      const on = onCorners.filter(Boolean).length;
      if (on === 3) {
        const off = onCorners.indexOf(false);
        const [a, middle, c] = [corners[(off + 1) % 4]!, corners[(off + 2) % 4]!, corners[(off + 3) % 4]!];
        segments.push([a, middle], [middle, c]);
        continue;
      }
      if (on === 4) {
        if (offLevelAround(i, j)) segments.push([pTL, pBR], [pTR, pBL]);
        continue;
      }

      const bTL = vTL >= level ? 8 : 0;
      const bTR = vTR >= level ? 4 : 0;
      const bBR = vBR >= level ? 2 : 0;
      const bBL = vBL >= level ? 1 : 0;
      const idx = bTL | bTR | bBR | bBL;
      if (idx === 0 || idx === 15) continue;

      // Edge crossings, computed lazily (only the ones a case needs).
      const N = () => crossing(level, pTL, vTL, pTR, vTR);
      const E = () => crossing(level, pTR, vTR, pBR, vBR);
      const S = () => crossing(level, pBL, vBL, pBR, vBR);
      const W = () => crossing(level, pTL, vTL, pBL, vBL);

      const push = (a: ContourPoint, b: ContourPoint): void => {
        segments.push([a, b]);
      };
      // The four edge points joined through the cell's center.
      const through = (n: ContourPoint, s: ContourPoint, w: ContourPoint, e: ContourPoint): void => {
        const center = { x: (pTL.x + pBR.x) / 2, y: (pTL.y + pBR.y) / 2 };
        for (const edge of [n, e, s, w]) push(edge, center);
      };

      switch (idx) {
        case 1:
          push(W(), S());
          break;
        case 2:
          push(S(), E());
          break;
        case 3:
          push(W(), E());
          break;
        case 4:
          push(N(), E());
          break;
        case 6:
          push(N(), S());
          break;
        case 7:
          push(N(), W());
          break;
        case 8:
          push(N(), W());
          break;
        case 9:
          push(N(), S());
          break;
        case 11:
          push(N(), E());
          break;
        case 12:
          push(W(), E());
          break;
        case 13:
          push(S(), E());
          break;
        case 14:
          push(W(), S());
          break;
        case 5: {
          // Saddle: TR & BL above, TL & BR below. Resolve via the cell mean.
          const mean = (vTL + vTR + vBR + vBL) / 4;
          if (Math.abs(mean - level) <= onLevel) {
            through(N(), S(), W(), E());
          } else if (mean >= level) {
            push(N(), E());
            push(W(), S());
          } else {
            push(N(), W());
            push(S(), E());
          }
          break;
        }
        case 10: {
          // Saddle: TL & BR above, TR & BL below.
          const mean = (vTL + vTR + vBR + vBL) / 4;
          if (Math.abs(mean - level) <= onLevel) {
            through(N(), S(), W(), E());
          } else if (mean >= level) {
            push(N(), W());
            push(S(), E());
          } else {
            push(N(), E());
            push(W(), S());
          }
          break;
        }
        default:
          break;
      }
    }
  }
  return segments;
}

/**
 * ~`count` evenly spaced "nice" levels strictly inside `[min, max]` (Wolfram
 * picks levels between the extremes, never exactly at them -- a contour at the
 * sampled min/max would bound nothing). Falls back to a plain even split when
 * `niceTicks` can't land enough ticks inside the interval.
 */
export function autoLevels(min: number, max: number, count = 8): number[] {
  if (!(max > min) || !Number.isFinite(min) || !Number.isFinite(max)) return [];
  const nice = niceTicks(min, max, count).filter((v) => v > min && v < max);
  if (nice.length >= Math.min(3, count)) return nice;
  const n = Math.max(1, Math.round(count));
  const step = (max - min) / (n + 1);
  return Array.from({ length: n }, (_, k) => min + step * (k + 1));
}

/** Color: filled bands and iso-lines take the gradient by level (`viridis` unless told otherwise). */
export interface ContourOptions extends ColorOptions {
  width?: number;
  height?: number;
  /** Draw the frame with range labels (`Frame`; default true). */
  frame?: boolean;
  /** Draw the axes through the origin where there is no frame (`Axes`; default false). */
  axes?: boolean;
  /** Explicit contour levels; overrides the automatic ones. */
  levels?: readonly number[];
  /** Auto level count, used when `levels` isn't given (default 8). */
  count?: number;
  /** Shade the bands between levels along the gradient, each level's line drawn over them (default: line contours). */
  filled?: boolean;
  /** `ColorFunction`: a color, or a number to place on the gradient, from a value scaled to 0..1 over the plot and as it is. */
  colorFunction?: ColorAt;
  /** Draw a color bar for the levels (`PlotLegends`; default false). */
  legend?: boolean;
  /**
   * `ContourStyle`: the lines' looks, cycled over the levels in rising order (over the curves, for equations); a
   * member a look leaves out is the plot's own, and a `null` look hides its line (`None` in the list). `null` draws no
   * lines (`ContourStyle -> None`, `ContourLines -> False`), over bands too.
   */
  lineStyles?: readonly (GraphicsLook | null)[] | null;
  /** `Exclusions`: a cell left out is neither contoured nor shaded. */
  cellOut?: CellOut;
  xLabel?: string;
  yLabel?: string;
  title?: string;
}

/** How a line is drawn: its color, width in px, opacity, and dash and gap lengths in px (none: solid). */
export interface LineStroke {
  readonly color: string;
  readonly width: number;
  readonly opacity: number;
  readonly dashing: readonly number[];
  /** Whether the color is drawn as it is (one a style wrote, or a line's over bands), and not a value on the gradient. */
  readonly written: boolean;
}

/**
 * A stroke's color as a page draws it, which a shader is handed: one a style wrote as it is, the plot's own mixed
 * toward the page's foreground, as a gradient's marks are (`onPage`).
 */
export const pageColor = (stroke: LineStroke): string => (stroke.written ? stroke.color : onPage(stroke.color));

/**
 * The `k`th line's stroke under `ContourStyle`'s looks, cycled: `own` is the plot's own color, opacity and width,
 * which a look's replace (`fixed`: its color is no value on the gradient). A color a look gives is drawn as written,
 * opaque unless the look says otherwise. Undefined where the look hides the line.
 */
function lineStroke(
  styles: readonly (GraphicsLook | null)[] | undefined,
  k: number,
  own: { color: string; opacity: number; width?: number; fixed?: boolean },
): LineStroke | undefined {
  const look = styles?.[k % styles.length];
  if (look === null) return undefined;
  return {
    color: look?.color ?? own.color,
    width: look?.thickness ? pixels(look.thickness) : (own.width ?? LINE_WIDTH),
    opacity: look?.opacity ?? (look?.color === undefined ? own.opacity : 1),
    dashing: (look?.dashing ?? []).map(pixels),
    written: look?.color !== undefined || own.fixed === true,
  };
}

/** A stroke as a `LineBox`'s `EdgeForm`. */
const edgeForm = (stroke: LineStroke): OptionValue => [
  [stroke.color, stroke.width, stroke.opacity, [...stroke.dashing]],
];

/**
 * Each implicit curve's stroke, in order: its category color unless `ContourStyle` says, undefined for a curve it
 * hides. None where no lines are drawn.
 */
export function curveStrokes(count: number, opts: ContourOptions): (LineStroke | undefined)[] {
  const styles = opts.lineStyles;
  if (styles === null) return [];
  return categoryColors(plotPalette(opts), count).map((color, k) =>
    lineStroke(styles, k, { color, opacity: 1, fixed: true }),
  );
}

/**
 * How a contour plot colors a value: the extent of `finite` (its finite samples), the levels in rising order
 * (`levels`, else automatic ones inside the extent), a band's color and each level's line (`lines`, in the levels'
 * order, undefined for a level whose line is hidden; none where no lines are drawn). A line among lines is its
 * level's color; over filled bands it is thin, dark and half clear (`BAND_LINE`), as Wolfram draws it. The box and
 * the shader both read this.
 */
export function contourScale(finite: readonly number[], opts: ContourOptions) {
  const [zmin, zmax] = minMax(finite);
  const levels =
    opts.levels && opts.levels.length > 0
      ? [...opts.levels].toSorted((a, b) => a - b)
      : autoLevels(zmin, zmax, opts.count ?? 8);
  const palette = plotPalette(opts);
  const paint = colorAtValue((t) => rampColor(palette, t), opts.colorFunction);
  const bands = levels.length + 1;
  /** The position on the gradient of the band over `under` levels. */
  const bandAt = (under: number): number => (bands > 1 ? under / (bands - 1) : 0.5);
  // A band's color, by how many levels lie at or under a value.
  const bandColor = (value: number): string =>
    paint(bandAt(levels.reduce((k, level) => (value >= level ? k + 1 : k), 0)), value);
  /** The color of a level's line: the level's place in the extent. */
  const lineColor = (level: number): string => paint((level - zmin) / (zmax - zmin || 1), level);
  const styles = opts.lineStyles;
  const own = (level: number) =>
    opts.filled ? { ...BAND_LINE, fixed: true } : { color: lineColor(level), opacity: LINE_OPACITY };
  const lines = styles === null ? [] : levels.map((level, k) => lineStroke(styles, k, own(level)));
  return { zmin, zmax, levels, palette, paint, bandAt, bandColor, lines };
}

/** The rows of a filled contour's color bar: enough that a band's edge lands within a px of its level. */
const BAR_ROWS = 96;

/** A contour's or an implicit curve's width, in px. */
export const LINE_WIDTH = 1.3;
/** A contour's opacity among its levels' lines. */
export const LINE_OPACITY = 0.85;
/** A level's line over filled bands: Wolfram's `GrayLevel(0)`, `Opacity(0.5)`, `AbsoluteThickness(0.5)`. */
export const BAND_LINE = { color: "#000000", opacity: 0.5, width: 0.5 } as const;

/** The frame of a field plot (`ContourPlot`, `DensityPlot`): a frame with the range at its corners, no zero axes. */
export function fieldFrame(
  grid: Grid,
  xs: readonly number[],
  ys: readonly number[],
  opts: {
    width?: number;
    height?: number;
    frame?: boolean;
    axes?: boolean;
    legend?: boolean;
    xLabel?: string;
    yLabel?: string;
    title?: string;
  },
  ready: boolean,
): Record<string, OptionValue> {
  const nx = grid[0]?.length ?? 0;
  const ny = grid.length;
  const options: Record<string, OptionValue> = {
    ImageSize: fieldImageSize({ ...opts, titled: Boolean(opts.title), bar: opts.legend === true }),
    ...fieldChrome(opts),
    ScalingFunctions: ["linear", "linear"],
    ViewKind: "fixed",
    ...((opts.xLabel || opts.yLabel) && { AxesLabel: [opts.xLabel ?? null, opts.yLabel ?? null] }),
    ...(opts.title && { PlotLabel: opts.title }),
  };
  if (ready)
    options["PlotRange"] = [
      [Math.min(...xs.slice(0, nx)), Math.max(...xs.slice(0, nx))],
      [Math.min(...ys.slice(0, ny)), Math.max(...ys.slice(0, ny))],
    ];
  return options;
}

/**
 * `grid` (sampled at `xs` × `ys`) as a contour plot's `GraphicsBox`: iso-lines at evenly spaced (or
 * explicit) levels, a `LineBox` each, and -- with `filled` -- under them the bands between the levels as a
 * `RasterBox`, one cell per grid cell colored by its mean. A pure function of its inputs: same grid
 * in, same box out, so it draws deterministically under SSR.
 */
export function contourPlotBox(
  grid: Grid,
  xs: readonly number[],
  ys: readonly number[],
  opts: ContourOptions = {},
): Box {
  const ny = grid.length;
  const nx = ny > 0 ? grid[0]!.length : 0;
  const flat = grid.flat().filter(Number.isFinite);
  const ready = nx >= 2 && ny >= 2 && xs.length >= nx && ys.length >= ny && flat.length > 0;
  const options = fieldFrame(grid, xs, ys, opts, ready);
  if (!ready) return graphics([], options);

  const { zmin, zmax, levels, palette, paint, bandColor, lines } = contourScale(flat, opts);
  const barRows = (rows: number): string[] =>
    Array.from({ length: rows }, (_, k) => paint((k + 0.5) / rows, zmin + ((k + 0.5) / rows) * (zmax - zmin)));
  if (opts.legend && zmax > zmin)
    options["BarLegend"] = opts.filled
      ? // Rows fine enough that each band shows at its own height.
        barLegend(
          Array.from({ length: BAR_ROWS }, (_, k) => bandColor(zmin + ((k + 0.5) / BAR_ROWS) * (zmax - zmin))),
          [zmin, zmax],
        )
      : opts.colorFunction
        ? barLegend(barRows(BAR_ROWS), [zmin, zmax])
        : gradientBar(palette, [zmin, zmax], true);
  const [xlo, xhi] = [Math.min(...xs.slice(0, nx)), Math.max(...xs.slice(0, nx))];
  const [ylo, yhi] = [Math.min(...ys.slice(0, ny)), Math.max(...ys.slice(0, ny))];
  const marks: Box[] = [];

  if (opts.filled) {
    if (zmax > zmin) {
      // Rows run from the least y up, columns from the least x: a descending axis is turned round.
      let cells = Array.from({ length: ny - 1 }, (_, j) =>
        Array.from({ length: nx - 1 }, (_, i) => {
          const corners = [grid[j]![i]!, grid[j]![i + 1]!, grid[j + 1]![i + 1]!, grid[j + 1]![i]!];
          if (opts.cellOut?.(i, j) || !corners.every(Number.isFinite)) return "";
          const mean = corners.reduce((a, b) => a + b, 0) / 4;
          return bandColor(mean);
        }),
      );
      if (ys[ny - 1]! < ys[0]!) cells = cells.toReversed();
      if (xs[nx - 1]! < xs[0]!) cells = cells.map((r) => r.toReversed());
      marks.push(
        tag(
          raster({
            Colors: cells,
            DataRange: [
              [xlo, xhi],
              [ylo, yhi],
            ],
          }),
          "Raster",
        ),
      );
    }
  }
  for (const [k, stroke] of lines.entries()) {
    // Constant bands are not shaded, and carry no lines.
    if (stroke === undefined || (opts.filled && !(zmax > zmin))) continue;
    const curve = levelLine(grid, xs.slice(0, nx), ys.slice(0, ny), levels[k]!, stroke, opts.cellOut);
    if (curve !== undefined) marks.push(curve);
  }
  return graphics(marks, options);
}

/** One level's iso-line as a `LineBox` drawn with `stroke`, its segments disjoint; undefined when the level is never crossed. */
function levelLine(
  grid: Grid,
  xs: readonly number[],
  ys: readonly number[],
  level: number,
  stroke: LineStroke,
  cellOut?: CellOut,
): Box | undefined {
  const segments = marchingSquares(grid, xs, ys, level, cellOut);
  if (segments.length === 0) return undefined;
  // The pen lifts at each pair of points.
  return style(
    tag(
      line({
        Points: segments.flatMap(([a, b]) => [
          [a.x, a.y],
          [b.x, b.y],
        ]),
        Breaks: segments.map((_, k) => 2 * k).filter((k) => k > 0),
      }),
      "Series",
    ),
    // A level's own color is a value on the gradient, which a page draws as it draws its marks.
    { EdgeForm: edgeForm(stroke), ...(!stroke.written && { [COLOR_SCALE]: true }) },
  );
}

/**
 * Implicit curves as a `GraphicsBox`: each grid is `a - b` for an equation `a == b`, sampled at
 * `xs` × `ys`, and its curve is that grid's zero contour, a `LineBox` in the equation's category color.
 */
export function implicitPlotBox(
  grids: readonly Grid[],
  xs: readonly number[],
  ys: readonly number[],
  opts: ContourOptions = {},
): Box {
  const first = grids[0] ?? [];
  const ny = first.length;
  const nx = ny > 0 ? first[0]!.length : 0;
  const ready =
    nx >= 2 &&
    ny >= 2 &&
    xs.length >= nx &&
    ys.length >= ny &&
    grids.every((g) => g.length === ny && g.every((r) => r.length === nx));
  const options = fieldFrame(first, xs, ys, opts, ready);
  if (!ready) return graphics([], options);
  // A box is itself an array, so each line is wrapped against `flatMap` spreading it.
  const marks = curveStrokes(grids.length, opts).flatMap((stroke, k) => {
    const curve = stroke && levelLine(grids[k]!, xs.slice(0, nx), ys.slice(0, ny), 0, stroke, opts.cellOut);
    return curve === undefined ? [] : [curve];
  });
  return graphics(marks, options);
}

/**
 * The level curves of several grids on the same axes, a family each in its own category color unless `ContourStyle`
 * says: the real and the imaginary part of a complex function, or a list's functions (`ComplexContourPlot`).
 * `levels` are each family's.
 */
export function contourFamiliesBox(
  grids: readonly Grid[],
  xs: readonly number[],
  ys: readonly number[],
  levels: readonly (readonly number[])[],
  opts: ContourOptions = {},
): Box {
  const first = grids[0] ?? [];
  const ny = first.length;
  const nx = ny > 0 ? first[0]!.length : 0;
  const ready = nx >= 2 && ny >= 2 && xs.length >= nx && ys.length >= ny && grids.every((g) => g.length === ny);
  const options = fieldFrame(first, xs, ys, opts, ready);
  if (!ready) return graphics([], options);
  const marks = curveStrokes(grids.length, opts).flatMap((stroke, k) =>
    stroke === undefined
      ? []
      : (levels[k] ?? []).flatMap((level) => {
          const curve = levelLine(grids[k]!, xs.slice(0, nx), ys.slice(0, ny), level, stroke);
          return curve === undefined ? [] : [curve];
        }),
  );
  return graphics(marks, options);
}

/** `contourPlotBox` drawn: the SVG a page, a build or an export shows. */
export function contourSvg(
  grid: Grid,
  xs: readonly number[],
  ys: readonly number[],
  opts: ContourOptions = {},
): string {
  return renderPlot(contourPlotBox(grid, xs, ys, opts) as BoxNode).svg;
}
