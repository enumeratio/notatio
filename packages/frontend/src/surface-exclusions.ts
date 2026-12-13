// `Exclusions -> Automatic` on a surface: a cell the function is unbounded or undefined over is left out, so a pole
// is a gap and not a wall. The function is compiled to compute-engine's `interval-js` target, which encloses its
// values over a box of the domain, and each grid cell is one such box.

import type { IntervalRuntime, StoredIntervalJavaScript } from "@cortex-js/compute-engine/interval";
import type { CompiledItem } from "./plot-compile.ts";

/** A cell's extent along one parameter. */
export type Span = readonly [lo: number, hi: number];

/** Whether the cell spanning `u` by `v` is left out. */
export type CellTest = (u: Span, v: Span) => boolean;

/** An item compiled for `Exclusions -> Automatic`: the plain-data result of compiling it to `interval-js`. */
export interface IntervalCompiled {
  readonly interval?: StoredIntervalJavaScript;
}

/** The `interval-js` code of `item`, when its host compiled it. */
export const intervalOf = (item: CompiledItem): StoredIntervalJavaScript | undefined =>
  (item as CompiledItem & IntervalCompiled).interval;

/** What compiled `interval-js` code answers: an enclosure of the function over a box. */
type Enclosure = ReturnType<ReturnType<IntervalRuntime["load"]>>;

const unbounded = (v: { lo: number; hi: number }): boolean => !Number.isFinite(v.lo) || !Number.isFinite(v.hi);

/**
 * Whether an enclosure of a function over a cell says to leave the cell out.
 * - `singular` (a pole, or a jump such as `Floor`'s) and `empty` (no value anywhere): out.
 * - A bounded `interval` is kept, and so is a `partial` one (its domain is clipped, as `Sqrt` over a cell that
 *   straddles 0): the corners with no value are holes already, and the rest of the cell is drawn.
 * - An enclosure with an infinite end (`1/(x*y)` over a cell that ends at an axis is `partial`, `[4, ∞)`) reaches a
 *   pole at the cell's edge: out.
 * - `entire` says nothing (the code gave up, or the values are too wild to bound): kept, as before.
 * - With a `window` (the `PlotRange` of the height), a bounded enclosure that runs past both its ends is a wall, not a
 *   slope: `Tan(x) + Tan(y)` over a cell beside the point where both are unbounded takes values near +/- 100 with
 *   no pole inside the cell, and the face would stand across the whole box. Out.
 */
export function leavesOut(result: Enclosure, window?: Span): boolean {
  if (typeof result === "string" || Array.isArray(result)) return false;
  if (!("kind" in result)) return unbounded(result);
  switch (result.kind) {
    case "singular":
    case "empty":
      return true;
    case "partial":
    case "interval":
      return (
        unbounded(result.value) || (window !== undefined && result.value.lo < window[0] && result.value.hi > window[1])
      );
    default:
      return false;
  }
}

/**
 * One test for the cell of a surface from the `interval-js` code of each component the surface is (the one height
 * of a `Plot3D`, the three coordinates of a `ParametricPlot3D`): a cell is out when any leaves it out. `names` are
 * the two parameters; `fixed` gives the other free names a number. `runtime` is `createIntervalRuntime()`, which
 * the host loads on demand (a page loads no engine up front). Undefined when there is nothing to test with, or
 * the code does not load (another compute-engine's runtime).
 */
export function cellTestOf(
  runtime: IntervalRuntime | undefined,
  codes: readonly (StoredIntervalJavaScript | undefined)[],
  names: readonly [string, string],
  fixed: Readonly<Record<string, unknown>> = {},
  window?: Span,
): CellTest | undefined {
  if (runtime === undefined || codes.length === 0 || codes.some((c) => c === undefined)) return undefined;
  let functions: ((...args: unknown[]) => Enclosure)[];
  try {
    functions = codes.map((code) => runtime.load(code!));
  } catch {
    return undefined;
  }
  const others = Object.fromEntries(Object.entries(fixed).filter(([, v]) => typeof v === "number"));
  return (u, v) => {
    const vars = {
      ...others,
      [names[0]]: { lo: Math.min(...u), hi: Math.max(...u) },
      [names[1]]: { lo: Math.min(...v), hi: Math.max(...v) },
    };
    return functions.some((f) => leavesOut(f(vars), window));
  };
}
