// How a plot reads its color options: three attributes shared by every element that
// draws data in color, resolved against palettes.ts. Only DATA colors come from here;
// axes, text and the background follow the page theme.

import {
  DEFAULT_GRADIENT,
  DISCRETE_SCHEMES,
  discreteColors,
  GRADIENTS,
  type Gradient,
  type Palette,
  resolvePalette,
  sampleGradient,
} from "./palettes.ts";

export interface ColorOptions {
  /** A gradient name for continuous values (default `viridis`; `phase` for an angle). */
  gradient?: string | undefined;
  /** A discrete scheme name for categories (default `tableau10`). */
  discrete?: string | undefined;
  /** Run the gradient from its last stop to its first. */
  reverse?: boolean | undefined;
}

export const DEFAULT_DISCRETE = "tableau10";

/**
 * A color at a position `t` in [0, 1] of the plot's values, `value` itself: `place`'s, or what `colorFunction` makes
 * of them (a color, or a number placed on the gradient, clamped to 0..1; none where it has no value).
 */
export function colorAtValue(
  place: (t: number) => string,
  colorFunction?: (scaled: readonly number[], raw: readonly number[]) => string | number | undefined,
): (t: number, value: number) => string {
  if (colorFunction === undefined) return place;
  return (t, value) => {
    const chosen = colorFunction([t], [value]);
    if (typeof chosen === "string") return chosen;
    return place(chosen !== undefined && Number.isFinite(chosen) ? Math.max(0, Math.min(1, chosen)) : t);
  };
}

/** The gradient a name picks, ignoring case; `fallback` for an empty or unknown name. */
export function gradientName(name: string | undefined, fallback: string = DEFAULT_GRADIENT): string {
  const wanted = name?.trim().toLowerCase();
  return GRADIENTS.find((g) => g.name === wanted)?.name ?? fallback;
}

/** The discrete scheme a name picks, ignoring case; the default for an empty or unknown name. */
export function discreteName(name: string | undefined): string {
  const wanted = name?.trim().toLowerCase();
  return DISCRETE_SCHEMES.find((s) => s.name === wanted)?.name ?? DEFAULT_DISCRETE;
}

/**
 * The palette a plot draws with. The ground is `paper`, whose mid-lightness band suits
 * Glasbey colors on a light or a dark page alike; `fallback` is the gradient for a plot
 * whose values are an angle (`phase`) rather than a magnitude.
 */
export function plotPalette(options: ColorOptions = {}, fallback: string = DEFAULT_GRADIENT): Palette {
  return resolvePalette({
    ground: "paper",
    gradient: gradientName(options.gradient, fallback),
    discrete: discreteName(options.discrete),
    reverse: options.reverse,
  });
}

/** The gradient a plot draws continuous values with. */
export const gradientOf = (options: ColorOptions = {}, fallback: string = DEFAULT_GRADIENT): Gradient =>
  plotPalette(options, fallback).gradient;

/**
 * The option a mark's look carries when its colors are values on the plot's gradient (an arrow by
 * its field's strength, a bar by its height), not a series' own color. Ours, not Wolfram's.
 */
export const COLOR_SCALE = "ColorScale";

/** The share of its own color a gradient mark keeps on a page; the rest is the page's foreground. */
export const MARK_COLOR_SHARE = 78;

/**
 * A gradient color as a page draws a thin mark in it: mixed toward the page's foreground, which
 * lifts the gradient's dark end on a dark page and deepens its pale end on a light one. The box
 * keeps the gradient's own color; a host without a page (a terminal) draws that.
 */
export const onPage = (color: string): string =>
  `color-mix(in oklab, ${color} ${MARK_COLOR_SHARE}%, var(--notatio-fg, currentColor))`;

/** The page's foreground: Wolfram's black, which reads on a light and a dark page alike. */
export const OUTLIER_COLOR = "var(--notatio-fg, currentColor)";

/** The page's foreground at half: Wolfram's `GrayLevel[0.5]` for a far outlier, lighter on either page. */
export const FAR_OUTLIER_COLOR = `color-mix(in oklab, ${OUTLIER_COLOR} 50%, transparent)`;

/** The bands of a color bar over a continuous gradient, from the least value up. */
export const BAR_BANDS = 16;

/**
 * A color bar's box option (`BarLegend`): its colors from the least value up, the values its ends
 * stand at, and whether it keys marks (`COLOR_SCALE`), which a page draws as it draws them.
 */
export const barLegend = (
  colors: readonly string[],
  range: readonly [number, number],
  marks = false,
): (string[] | number[] | boolean)[] => [[...colors], [...range], ...(marks ? [true] : [])];

/** The bar of a whole gradient over `range`. */
export const gradientBar = (palette: Palette, range: readonly [number, number], marks = false) =>
  barLegend(
    Array.from({ length: BAR_BANDS }, (_, k) => rampColor(palette, k / (BAR_BANDS - 1))),
    range,
    marks,
  );

/** A color on the plot's gradient, `t` in [0, 1]; a non-finite `t` is the first stop. */
export const rampColor = (palette: Palette, t: number): string => sampleGradient(palette.gradient, t);

/** The first `n` category colors (at least one, so a lone series still has its color). */
export const categoryColors = (palette: Palette, n: number): string[] => discreteColors(palette, Math.max(1, n));

/**
 * `n` category colors for a ring (a pie's wedges), where the last wedge touches the first. A scheme
 * shorter than `n` repeats, so a ring of `scheme + 1` wedges would end on the color it starts with:
 * the last wedge then takes the scheme's second color, which neither of its neighbors has.
 */
export function ringColors(palette: Palette, n: number): string[] {
  const colors = categoryColors(palette, n);
  const last = colors.length - 1;
  if (last > 0 && colors[last] === colors[0]) {
    const other = colors.slice(1, last).find((c) => c !== colors[0] && c !== colors[last - 1]);
    if (other !== undefined) colors[last] = other;
  }
  return colors;
}
