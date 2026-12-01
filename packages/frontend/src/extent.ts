// The least and greatest of a list of numbers, found in a loop: a spread into `Math.min`/`Math.max`
// passes every value as an argument, and a surface of 400 samples a side (`Gpu -> 400`) overflows the stack.

/** `[min, max]` of `values`, skipping NaN; `[Infinity, -Infinity]` when there is none, as `Math.min()` and `Math.max()` give. */
export function minMax(values: Iterable<number>): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** A point in space. */
export type Triple = readonly [number, number, number];
