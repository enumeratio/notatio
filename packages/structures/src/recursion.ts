// Recursion in Epsil without a global name: the function is handed itself as its first
// argument, so a map's body stays one closed expression. A fold can't build a nested value;
// this can. Calls are written as heads, not `Apply`: `Apply` threads over a list argument. Compare
// with `Equal`, which compares lists whole; `Same` doesn't see a bound variable's value.
// compute-engine's compiler declines a function passed as an argument, so a `recurse` runs interpreted.

type MathJSON = unknown;

/** A parameter's name, or its name and the type it is declared with. */
export type Parameter = string | readonly [name: string, type: string];

/** `self(arg…)` inside a recursive body: call the function being defined. */
export const self = (...args: readonly MathJSON[]): MathJSON => ["self", "self", ...args];

/**
 * Apply the recursive function whose body is `body` (over `self` and `params`) to `args`. A parameter that carries
 * a list or a tree built so far (an accumulator) is typed `any`. An untyped parameter maps over a list argument by
 * compute-engine's design (its docs/BROADCAST-MODEL.md; declaring the parameter `any` is the sanctioned way to take
 * the list whole, compute-engine#488), so the accumulator would be mapped over instead of carried. A parameter that is
 * read as a collection (`Map(t, …)`) stays untyped: `any` is not a collection to `Map`.
 */
export function recurse(body: MathJSON, params: readonly Parameter[], ...args: readonly MathJSON[]): MathJSON {
  const fn = [
    "Function",
    body,
    "self",
    ...params.map((param) => (typeof param === "string" ? param : ["Typed", param[0], `'${param[1]}'`])),
  ];
  return [fn, fn, ...args];
}

/** A binary tree's leaf: the integer 0, as against a node `[L, R]`. `Equal` would thread. */
export const isLeaf = (tree: MathJSON): MathJSON => ["Element", tree, "Integers"];
