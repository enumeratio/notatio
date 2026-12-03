import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import type { Json } from "@notatio/ce-patches";
import {
  type BoxInput,
  isExactReal,
  isFiniteNum,
  isRealInt,
  local,
  reEquals,
  numberResult,
  vouchesWhenComplex,
  cx,
  mul,
  scale,
  sub,
  type Cx,
} from "@notatio/ce-patches";
import { allExact, degreeZero, keepsKernelValue } from "./degree-zero.ts";
import { orthogonalBig } from "./orthogonal-big.ts";

// ChebyshevT(n, x) / ChebyshevU(n, x): T_0 = 1, T_1 = x, T_k = 2x T_{k-1} − T_{k-2}
// (U seeded U_0 = 1, U_1 = 2x — the same recurrence, a different start). Wolfram uses
// the same two names, so no rename is needed at the wolfram-transpiler boundary.
//
// Negative integer order folds into a nonnegative one first, per Wolfram (checked
// against a kernel): T_{−n} = T_n; U_{−1} = 0 and U_{−n} = −U_{n−2} for n ≥ 2.
//
// Exact integer n, any x (symbolic, exact rational, or a plain number): the coefficient
// vector is integer, no denominators in either family, so it is built once via the
// recurrence over bigints and emitted as a MathJSON polynomial — the same shape as
// `bernoulliPolyExpr`. A concrete numeric x instead runs the recurrence directly in Cx,
// which covers real and complex x alike and is cheaper than round-tripping through
// MathJSON for a value that is going to be N()'d anyway.

const bigIntNode = (v: bigint): Json =>
  v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : { num: v.toString() };

/** Coefficient vector (index = power of x) for T_n or U_n, n ≥ 0. */
function coeffs(n: number, kind: "T" | "U"): bigint[] {
  if (n === 0) return [1n];
  let prev: bigint[] = [1n];
  let cur: bigint[] = kind === "T" ? [0n, 1n] : [0n, 2n];
  for (let k = 2; k <= n; k++) {
    const shifted = [0n, ...cur.map((c) => c * 2n)]; // 2x · cur
    const len = Math.max(shifted.length, prev.length);
    const next: bigint[] = [];
    for (let i = 0; i < len; i++) next[i] = (shifted[i] ?? 0n) - (prev[i] ?? 0n);
    prev = cur;
    cur = next;
  }
  return cur;
}

/** The coefficient vector as a MathJSON polynomial in `x`. */
export function coeffsExpr(cs: readonly bigint[], x: Json): Json {
  const terms: Json[] = [];
  cs.forEach((c, k) => {
    if (c === 0n) return;
    if (k === 0) {
      terms.push(bigIntNode(c));
      return;
    }
    const xk: Json = k === 1 ? x : ["Power", x, k];
    if (c === 1n) terms.push(xk);
    else if (c === -1n) terms.push(["Negate", xk]);
    else terms.push(["Multiply", bigIntNode(c), xk]);
  });
  if (terms.length === 0) return 0;
  return terms.length === 1 ? terms[0] : ["Add", ...terms];
}

/** The same recurrence run directly in Cx, for a concrete (real or complex) x. */
function chebyshevAt(n: number, x: Cx, kind: "T" | "U"): Cx {
  if (n === 0) return cx(1);
  let prev = cx(1);
  let cur = kind === "T" ? x : scale(x, 2);
  for (let k = 2; k <= n; k++) {
    const next = sub(scale(mul(x, cur), 2), prev);
    prev = cur;
    cur = next;
  }
  return cur;
}

/** Fold a negative order into Wolfram's nonnegative-order identity, or a literal zero. */
function normalizeOrder(n: number, kind: "T" | "U"): { index: number; negate: boolean; zero: boolean } {
  if (n >= 0) return { index: n, negate: false, zero: false };
  const m = -n;
  if (kind === "T") return { index: m, negate: false, zero: false }; // T_{−n} = T_n
  if (m === 1) return { index: 0, negate: false, zero: true }; // U_{−1} = 0
  return { index: m - 2, negate: true, zero: false }; // U_{−n} = −U_{n−2}, n ≥ 2
}

/**
 * The highest order whose coefficient vector is built: the cost grows with its square (order 2000 takes
 * about half a second, 100000 never ends). Past it an exact or symbolic x stays unevaluated, except the
 * points with a closed value (`closedValue`).
 */
const MAX_EXPANDED_ORDER = 2000;

/** T_n and U_n at x = 1, −1, 0 for any order: T_n(±1) = (±1)^n, U_n(1) = n + 1, U_n(−1) = (−1)^n (n + 1), and
 * at 0 both are 0 for odd n and (−1)^(n/2) for even n. `undefined` at any other x. */
function closedValue(n: number, x: Expression, kind: "T" | "U"): number | undefined {
  if (!isExactReal(x) || !Number.isSafeInteger(n + 1)) return undefined;
  const parity = n % 2 === 0 ? 1 : -1;
  // exact points: 1 + 1e-20 is not 1 (T_n there is 1 + n²·1e-20), and 1e-400 is not 0
  if (reEquals(x, 1)) return kind === "T" ? 1 : n + 1;
  if (reEquals(x, -1)) return parity * (kind === "T" ? 1 : n + 1);
  if (reEquals(x, 0)) return n % 2 === 0 ? (n % 4 === 0 ? 1 : -1) : 0;
  return undefined;
}

function evaluate(
  ce: ComputeEngine,
  kind: "T" | "U",
  n: Expression,
  x: Expression,
  numeric: boolean,
  big = false,
): Expression | undefined {
  if (!isRealInt(n)) return undefined;
  const { index, negate, zero } = normalizeOrder(n.re, kind);
  const box = (expr: Json) => ce.box(expr as unknown as BoxInput);
  const finish = (expr: Expression) => (numeric ? expr.N() : expr.evaluate());
  if (zero) return finish(box(0));
  if (index === 0 && !negate && allExact([n])) return degreeZero(ce, [x]);
  // Past a double's digits the recurrence runs in bignums from the exact x, or declines.
  const wide = orthogonalBig(ce, big, kind, index, undefined, x);
  if (wide !== undefined) return negate ? wide.neg() : wide;
  if (numeric && isFiniteNum(x)) {
    if (index > MAX_COMPILED_ORDER) return undefined; // the loop's length: past it, decline
    const v = chebyshevAt(index, cx(x.re, x.im), kind);
    const value = numberResult(ce, negate ? { re: -v.re, im: -v.im } : v, vouchesWhenComplex([x]));
    // A 0 on exact operands is confirmed by the exact polynomial; on a float it is a double's and stays so.
    if (keepsKernelValue(value, [n, x], index <= MAX_EXPANDED_ORDER)) return value;
  }
  if (index > MAX_EXPANDED_ORDER) {
    const closed = closedValue(index, x, kind);
    return closed === undefined ? undefined : finish(box(negate ? -closed : closed));
  }
  const expr = coeffsExpr(coeffs(index, kind), x.json as unknown as Json);
  return finish(box(negate ? ["Negate", expr] : expr));
}

/** The highest order the compiled recurrence runs; past it the compiled value is NaN. */
const MAX_COMPILED_ORDER = 1_000_000;

/**
 * A `compile` handler: the three-term recurrence as a block and a loop, for a real x, with the
 * negative orders folded as in `normalizeOrder`; NaN past `MAX_COMPILED_ORDER`. Without it a compiled
 * integrand falls back to the interpreter and `N(Integrate(…))` to Monte Carlo, whose error bar is too
 * wide to check an orthogonality integral. The answer is an expression the compiler lowers in place of
 * the call (JavaScript and GLSL), since it takes no code text from a handler.
 */
const compileChebyshev =
  (kind: "T" | "U") =>
  (ce: ComputeEngine) =>
  ([n, x]: readonly Expression[]): Expression | undefined => {
    if (n === undefined || x === undefined) return undefined;
    // `_n` is the folded order and `_s` the sign of its fold: T(-n) = T(n); U(-1) = 0, U(-n) = -U(n - 2).
    const order = kind === "T" ? ["Abs", n] : ["If", ["Less", n, 0], ["Subtract", ["Negate", n], 2], n];
    const sign = kind === "T" ? 1 : ["If", ["Less", n, 0], -1, 1];
    const start = kind === "T" ? x : ["Multiply", 2, x];
    const recurrence = [
      "Block",
      local("_n", order),
      local("_s", sign),
      [
        "If",
        ["Equal", "_n", 0],
        "_s",
        [
          "Block",
          local("_p", 1),
          local("_c", start),
          [
            "If",
            ["Greater", "_n", 1],
            [
              "Loop",
              [
                "Block",
                local("_t", ["Subtract", ["Multiply", 2, x, "_c"], "_p"]),
                ["Assign", "_p", "_c"],
                ["Assign", "_c", "_t"],
              ],
              ["Element", "_k", ["Range", 2, "_n"]],
            ],
          ],
          ["Multiply", "_s", "_c"],
        ],
      ],
    ];
    const guarded = ["If", ["Greater", ["Abs", n], MAX_COMPILED_ORDER], "NaN", recurrence];
    return ce.box((kind === "U" ? ["If", ["Equal", n, -1], 0, guarded] : guarded) as never);
  };

export const compileChebyshevT = compileChebyshev("T");
export const compileChebyshevU = compileChebyshev("U");

export function evaluateChebyshevT(
  ce: ComputeEngine,
  n: Expression,
  x: Expression,
  numeric: boolean,
  big = false,
): Expression | undefined {
  return evaluate(ce, "T", n, x, numeric, big);
}

export function evaluateChebyshevU(
  ce: ComputeEngine,
  n: Expression,
  x: Expression,
  numeric: boolean,
  big = false,
): Expression | undefined {
  return evaluate(ce, "U", n, x, numeric, big);
}
