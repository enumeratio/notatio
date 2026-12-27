// `Exclusions` on a 2-D field plot (`ContourPlot`, `DensityPlot`, `RegionPlot`): the cells an excluded curve
// crosses, or the interval enclosure finds unbounded or undefined, are not painted or contoured. The verdicts are a
// surface's (`curveCrossesCell`, `cellTestOf`); this reads them on the field's grid of nodes.

import { type CellTest, curveCrossesCell } from "./surface-exclusions.ts";

type Grid = readonly (readonly number[])[];

/** Whether the cell whose first corner is node `(i, j)` (its corners `(i, j)` to `(i + 1, j + 1)`) is left out. */
export type CellOut = (i: number, j: number) => boolean;

/**
 * The cell test of a field sampled at `xs` × `ys`: a cell is out where an excluded curve's grid (`g` at each node,
 * zero on the curve) crosses it, or where `test` (the interval enclosure over the cell's box) says so. Undefined when
 * neither is given.
 */
export function fieldCellOut(
  xs: readonly number[],
  ys: readonly number[],
  curves: readonly Grid[],
  test?: CellTest,
): CellOut | undefined {
  if (curves.length === 0 && test === undefined) return undefined;
  return (i, j) =>
    curves.some((g) => curveCrossesCell([g[j]?.[i], g[j]?.[i + 1], g[j + 1]?.[i + 1], g[j + 1]?.[i]] as number[])) ||
    (test?.([xs[i]!, xs[i + 1]!], [ys[j]!, ys[j + 1]!]) ?? false);
}

/**
 * `grid` with the nodes of left-out cells made `NaN`, which no field plot draws or counts in its range: with
 * `touching: "every"`, a node whose every cell is out (the cells that stay keep their corners); with `"any"`, a
 * node any of whose cells is out (a density's cell is its node, a pixel that spans the cells around it).
 */
export function leaveOutNodes(grid: Grid, cellOut: CellOut, touching: "every" | "any"): number[][] {
  return grid.map((row, j) =>
    row.map((v, i) => {
      const around = [
        [i - 1, j - 1],
        [i, j - 1],
        [i - 1, j],
        [i, j],
      ].filter(([a, b]) => a! >= 0 && b! >= 0 && a! < row.length - 1 && b! < grid.length - 1);
      if (around.length === 0) return v;
      const out = around.map(([a, b]) => cellOut(a!, b!));
      return (touching === "every" ? out.every(Boolean) : out.some(Boolean)) ? Number.NaN : v;
    }),
  );
}

/** What a field plot's settings say of `Exclusions`: the curves' functions as Epsil (a list), and whether `Automatic` is asked. */
export const fieldExclusionsOf = (
  settings: Readonly<Record<string, string>>,
): { equations: string | undefined; automatic: boolean } => ({
  equations: settings["exclusions"]?.trim() || undefined,
  automatic: settings["exclusions-automatic"] === "true",
});
