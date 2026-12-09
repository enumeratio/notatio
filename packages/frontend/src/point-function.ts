// A function-valued option (`ColorFunction`, `RegionFunction`; the wiki's Speculative-Plotting, §10.8)
// evaluated at a surface's points: the compiled body, the names it reads, and what a color head makes of its
// values. The 3-D surface plan builds one per option; the drawer calls it at each node.

import type { LoadedPlot, Scope } from "./plot-sample.ts";

/** A name and the index, in the head's argument order, of the value it stands for. */
export type NameAt = readonly [name: string, index: number];

/** A `ColorFunction` at a point's arguments, scaled to 0..1 over the figure and as they are: a color, or a number to place on the gradient. */
export type ColorAt = (scaled: readonly number[], raw: readonly number[]) => string | number | undefined;

/** A compiled body ready to call at a point's arguments (in the head's argument order), or the names it has no value for. */
export type PointFunction = { readonly unbound: string[] } | { at(args: readonly number[]): number[] };

/**
 * `loaded`'s samplers as a function of a point's arguments. `names` bind in order, so a later one wins: the
 * head's coordinates first, then the call's own variables. A `Function`'s parameters bind by position and
 * win over both: `params[k]` are the parameters of the `k`-th body, the first entry standing for the bodies
 * that have none of their own. A name the body reads that none of these bind, nor `bindings`, is `unbound`.
 */
export function pointFunctionOf(
  loaded: LoadedPlot,
  names: readonly NameAt[],
  params: readonly (readonly string[])[],
  bindings: Readonly<Record<string, unknown>> | undefined,
): PointFunction {
  const scope: Scope = loaded.scope();
  Object.assign(scope, bindings);
  const known = new Set([...names.map(([name]) => name), ...params.flat()]);
  const unbound = loaded.plot.unknowns.filter((n) => !n.startsWith("_") && !known.has(n) && !(n in scope));
  if (unbound.length > 0) return { unbound };
  return {
    at(args) {
      for (const [name, index] of names) scope[name] = args[index];
      return loaded.samplers.map((sampler, k) => {
        (params[k] ?? params[0] ?? []).forEach((name, index) => (scope[name] = args[index]));
        return sampler(scope);
      });
    },
  };
}

const hex = (v: number): string =>
  Math.round(Math.max(0, Math.min(1, v)) * 255)
    .toString(16)
    .padStart(2, "0");

/** The color `kind`'s head makes of `v`: `Hue(h, s, b)` (default 1, 1), `RGBColor(r, g, b)`, `GrayLevel(g)`. Undefined for a non-finite value. */
export function colorOfHead(kind: string, v: readonly number[]): string | undefined {
  if (!v.every(Number.isFinite)) return undefined;
  if (kind === "gray") return `#${hex(v[0]!).repeat(3)}`;
  if (kind === "rgb") return `#${hex(v[0]!)}${hex(v[1]!)}${hex(v[2]!)}`;
  // HSB to RGB, the hue a turn from 0 to 1.
  const [h, s, b] = [v[0]! - Math.floor(v[0]!), v[1] ?? 1, v[2] ?? 1];
  const channel = (n: number): number => {
    const k = (n + h * 6) % 6;
    return b * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return `#${hex(channel(5))}${hex(channel(3))}${hex(channel(1))}`;
}
