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
 * Apply the recursive function whose body is `body` (over `self` and `params`) to `args`. An untyped parameter takes
 * a list or a tree argument whole (compute-engine 0.209, #665), so an accumulator needs no type.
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
