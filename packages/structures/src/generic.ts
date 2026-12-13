import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf, symbolNameOf, threadOverLists, widenSignatureKeepingNative, wrapOperator } from "@notatio/engine";
import { compare, member } from "./conform.ts";

// The generic heads: compute-engine's own `Min`, `Max`, `Clamp`, `Floor`, `Ceil`, `Round`,
// taught to work on any value whose type has the structure they need (https://github.com/enumeratio/notatio/wiki/Structures).
// A real number keeps the native path, and so does anything with an unknown in it. Anything
// else goes to the members of the protocols its type conforms to; when it conforms to none,
// the native handler has it as before.

const isReal = (op: Expression): boolean => op.type.matches("real") || op.type.matches("signed_infinity");

/** A value the generic path can look at: not a real number, and nothing left unknown. */
const isStructured = (op: Expression): boolean =>
  // A collection other than a literal list or a string (a lazy `Map`, a `Range`) is a pool the
  // native head reads itself, not one value to compare.
  !isReal(op) && op.unknowns.length === 0 && (op.type.matches("string") || !op.type.matches("collection"));

const ownExtremum = new WeakMap<ComputeEngine, Set<string>>();

/** Mark a carrier head whose lone `Min`/`Max` operand is answered by an overload row of its own
 *  (a Finset's members), not by the operand standing as its own extremum. */
export function readsOwnExtremum(ce: ComputeEngine, head: string): void {
  const heads = ownExtremum.get(ce) ?? new Set<string>();
  ownExtremum.set(ce, heads.add(head));
}

/** The pool `Min`/`Max` compare: lists flattened, as compute-engine's do. */
const pool = (ops: readonly Expression[]): Expression[] =>
  ops.flatMap((op) => (op.operator === "List" ? pool(operandsOf(op)) : [op]));

/** Each value's components when all of them are product-ordered, else undefined. */
function coordinatesOf(ce: ComputeEngine, values: readonly Expression[]): Expression[][] | undefined {
  const out: Expression[][] = [];
  for (const v of values) {
    const parts = member(ce, "Coordinates", [v]);
    if (parts === undefined) return undefined;
    out.push([...operandsOf(parts)]);
  }
  return out;
}

/** Apply `head` component by component, rebuilding a value shaped like `like`. */
function componentwise(
  ce: ComputeEngine,
  head: string,
  like: Expression,
  parts: readonly Expression[][],
): Expression | undefined {
  const width = parts[0]!.length;
  if (parts.some((p) => p.length !== width)) return undefined;
  const combined = Array.from({ length: width }, (_, i) =>
    ce
      .function(
        head,
        parts.map((p) => p[i]!),
      )
      .evaluate(),
  );
  return member(ce, "WithCoordinates", [like, ce.function("List", combined)]);
}

/** The least (`side` -1) or greatest (1) of `values`: the lattice's meet or join, else by `Compare`. */
function extremum(
  ce: ComputeEngine,
  values: readonly Expression[],
  side: -1 | 1,
  lone?: Expression,
): Expression | undefined {
  const head = side < 0 ? "Min" : "Max";
  // A complex operand has no order to pick from (compute-engine leaves `Max(3/2, i)` as written,
  // as Wolfram does): the product order is for rounding it, not for choosing between values.
  if (values.length > 1 && values.some((v) => !isReal(v) && v.type.matches("complex"))) return undefined;
  const parts = coordinatesOf(ce, values);
  if (parts !== undefined) return componentwise(ce, head, values[0]!, parts);
  // A lone operand of a carrier that reads its own extremum is left to the head's own rows.
  if (lone !== undefined && ownExtremum.get(ce)?.has(lone.operator) === true) return undefined;
  const bound = side < 0 ? "GreatestLowerBound" : "LeastUpperBound";
  let best = values[0]!;
  for (const v of values.slice(1)) {
    const joined = member(ce, bound, [best, v]);
    if (joined !== undefined) {
      best = joined;
      continue;
    }
    const c = compare(ce, v, best);
    if (c === undefined) return undefined;
    if (c === side) best = v;
  }
  return best;
}

/**
 * `Floor` or `Ceil` of `x`: coordinate by coordinate in a product order, an integer in a floor
 * ring (Mathlib's), else the neighbouring tick of a floor order.
 */
function floorOrCeil(ce: ComputeEngine, x: Expression, head: "Floor" | "Ceil"): Expression | undefined {
  const parts = coordinatesOf(ce, [x]);
  if (parts !== undefined) return componentwise(ce, head, x, parts);
  return (
    member(ce, head === "Floor" ? "IntegerFloor" : "IntegerCeil", [x]) ??
    member(ce, head === "Floor" ? "LowerTick" : "UpperTick", [x])
  );
}

/**
 * The nearest tick to `x`. With a midpoint between ticks (our extension), compare against it:
 * a tie goes to the even tick when the ticks have a parity, Wolfram's rule, else up. Without
 * one, Mathlib's `round` in a floor ring: the floor when `2 fract(x) < 1`, else the ceiling,
 * which is `x + x < 2 ⌊x⌋ + 1` in the ring's own arithmetic, so ties go up there too. A
 * product order rounds coordinate by coordinate.
 */
function round(ce: ComputeEngine, x: Expression): Expression | undefined {
  const parts = coordinatesOf(ce, [x]);
  if (parts !== undefined) return componentwise(ce, "Round", x, parts);
  const lo = member(ce, "LowerTick", [x]);
  const hi = member(ce, "UpperTick", [x]);
  const mid = lo === undefined || hi === undefined ? undefined : member(ce, "Midpoint", [lo, hi]);
  if (lo !== undefined && hi !== undefined && mid !== undefined) {
    if (compare(ce, lo, hi) === 0) return lo;
    const c = compare(ce, x, mid);
    if (c === undefined) return undefined;
    if (c !== 0) return c < 0 ? lo : hi;
    const even = member(ce, "IsEvenTick", [lo]);
    return even !== undefined && symbolNameOf(even) === "True" ? lo : hi;
  }
  const floor = member(ce, "IntegerFloor", [x]);
  if (floor === undefined) return undefined;
  const twice = ce.function("Add", [x, x]).evaluate();
  const bound = ce.function("Add", [ce.function("Multiply", [ce.number(2), floor]), ce.One]).evaluate();
  const below = compare(ce, twice, bound);
  if (below === undefined) return undefined;
  return below < 0 ? floor : member(ce, "IntegerCeil", [x]);
}

export function declareGenericHeads(ce: ComputeEngine): void {
  // Wide enough to box a non-number; the native handlers still only see what they took.
  // Min() stays native's missing-argument error, as compute-engine rules it; Max() is native's NaN.
  widenSignatureKeepingNative(ce, "Min", "(any+) -> any");
  widenSignatureKeepingNative(ce, "Max", "(any*) -> any");
  for (const head of ["Floor", "Ceil", "Round"]) widenSignatureKeepingNative(ce, head, "(any, any?) -> any");
  // Widening ends the native mapping (0.218), so these say they thread, as Wolfram's Listable heads do.
  threadOverLists(ce, ["Floor", "Ceil", "Round"]);
  widenSignatureKeepingNative(ce, "Clamp", "(any, any?, any?, any?, any?) -> any");

  for (const [head, side] of [
    ["Min", -1],
    ["Max", 1],
  ] as const) {
    // compile builtin: fires only on a structured (non-number) operand, which compiled numeric code never holds
    wrapOperator(
      ce,
      [head, "'b'", "'a'"],
      (ops) => pool(ops).some(isStructured),
      (native) => (ops, options) =>
        extremum(ce, pool(ops), side, ops.length === 1 ? ops[0] : undefined) ?? native?.(ops, options),
      { arity: { min: 1 }, compile: "builtin" },
    );
  }

  // Clamp(x, lo, hi) = Max(lo, Min(x, hi)), in any lattice.
  // compile builtin up to 3 operands: fires only on a structured (non-number) operand, which compiled numeric code never holds
  wrapOperator(
    ce,
    ["Clamp", "'m'", "'c'", "'k'"],
    (ops) => ops.some(isStructured),
    (native) => (ops, options) => {
      const [x, lo, hi] = ops as [Expression, Expression, Expression];
      const below = extremum(ce, [x, hi], -1);
      return (below === undefined ? undefined : extremum(ce, [lo, below], 1)) ?? native?.(ops, options);
    },
    { arity: 3, compile: { upTo: 3 } },
  );

  // compile builtin up to 2 operands: fires only on a structured (non-number) operand, which compiled numeric code never holds;
  // the native call takes the operand and its digits.
  for (const head of ["Floor", "Ceil"] as const)
    wrapOperator(
      ce,
      [head, ["Complex", 2.5, 3.7]],
      (ops) => isStructured(ops[0]!),
      (native) => (ops, options) => floorOrCeil(ce, ops[0]!, head) ?? native?.(ops, options),
      { arity: 1, compile: { upTo: 2 } },
    );
  // compile builtin up to 2 operands: as Floor and Ceil above.
  wrapOperator(
    ce,
    ["Round", ["Complex", 2.5, 3.7]],
    (ops) => isStructured(ops[0]!),
    (native) => (ops, options) => round(ce, ops[0]!) ?? native?.(ops, options),
    { arity: 1, compile: { upTo: 2 } },
  );
}
