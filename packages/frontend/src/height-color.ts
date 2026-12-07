// A height field's `ColorFunction` as the colors of its faces (the wiki's Speculative-Plotting, §10.8).

import type { Graphics3dOptions } from "./graphics-3d-box.ts";
import { plotPalette, rampColor } from "./plot-color.ts";
import type { ColorAt } from "./point-function.ts";

/** A height field's `ColorFunction` as the colors of its cells: each at the mean of its corners' arguments, scaled to the grid's extent. */
export function heightFaceColors(
  colorFunction: ColorAt,
  grid: readonly (readonly number[])[],
  xs: readonly number[],
  ys: readonly number[],
  options: Graphics3dOptions,
): (i: number, j: number) => string {
  const finite = grid.flat().filter(Number.isFinite);
  const window =
    typeof options.plotRange?.z === "object"
      ? options.plotRange.z
      : ([Math.min(...finite), Math.max(...finite)] as const);
  const unit = (v: number, lo: number, hi: number): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  const palette = plotPalette(options);
  return (i, j) => {
    const corners = [
      [i, j],
      [i + 1, j],
      [i + 1, j + 1],
      [i, j + 1],
    ] as const;
    const raw = [0, 1, 2].map((k) => corners.reduce((sum, [a, b]) => sum + [xs[a]!, ys[b]!, grid[b]![a]!][k]!, 0) / 4);
    const scaled = [
      unit(raw[0]!, xs[0]!, xs[xs.length - 1]!),
      unit(raw[1]!, ys[0]!, ys[ys.length - 1]!),
      unit(raw[2]!, window[0], window[1]),
    ];
    const chosen = colorFunction(scaled, raw);
    if (typeof chosen === "string") return chosen;
    const t = chosen !== undefined && Number.isFinite(chosen) ? chosen : scaled[2]!;
    return rampColor(palette, Math.max(0, Math.min(1, t)));
  };
}
