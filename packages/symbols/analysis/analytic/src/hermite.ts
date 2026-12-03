// unstable: the Expression and ComputeEngine types, which the nucleus facade doesn't re-export
import type { Expression, ComputeEngine } from "@notatio/engine/unstable";
import type { Json } from "@notatio/ce-patches";
import {
  type BoxInput,
  isFiniteNum,
  isRealInt,
  local,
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
import { coeffsExpr } from "./chebyshev.ts";

// HermiteH(n, x): the physicists' Hermite polynomial, H_0 = 1, H_1 = 2x,
// H_{k+1} = 2x H_k − 2k H_{k−1}. Wolfram spells it the same way.
//
// Integer n ≥ 0 only. A negative or non-integer order is Wolfram's continuation through
// Hypergeometric1F1 / U (H_{−1} = √π/2 · e^{x²} erfc(x)), which is not implemented, so the
// head stays unevaluated there.
//
// The coefficients are integers, built once over bigints and emitted as a MathJSON polynomial
// (the shape ChebyshevT uses). A concrete numeric x runs the recurrence in Cx instead.

/** The highest order whose exact polynomial is built; past it the head stays unevaluated. */
const MAX_EXACT_ORDER = 2000;

/** The highest order the numeric recurrence runs; past it the head stays unevaluated. */
const MAX_NUMERIC_ORDER = 100_000;

/** Coefficient vector (index = power of x) of H_n, n ≥ 0. */
function coeffs(n: number): bigint[] {
  if (n === 0) return [1n];
  let prev: bigint[] = [1n];
  let cur: bigint[] = [0n, 2n];
  for (let k = 1; k < n; k++) {
    // H_{k+1} = 2x H_k − 2k H_{k−1}
    const shifted = [0n, ...cur.map((c) => c * 2n)];
    const next = shifted.map((c, i) => c - BigInt(2 * k) * (prev[i] ?? 0n));
    prev = cur;
    cur = next;
  }
  return cur;
}

/** The same recurrence run directly in Cx, for a concrete (real or complex) x. */
function hermiteAt(n: number, x: Cx): Cx {
  let prev = cx(1);
  if (n === 0) return prev;
  let cur = scale(x, 2);
  for (let k = 1; k < n; k++) {
    const next = sub(scale(mul(x, cur), 2), scale(prev, 2 * k));
    prev = cur;
    cur = next;
  }
  return cur;
}

export function evaluateHermiteH(
  ce: ComputeEngine,
  n: Expression,
  x: Expression,
  numeric: boolean,
  big = false,
): Expression | undefined {
  if (!isRealInt(n) || n.re < 0) return undefined;
  const order = n.re;
  if (order === 0 && allExact([n])) return degreeZero(ce, [x]);
  const wide = orthogonalBig(ce, big, "H", order, undefined, x);
  if (wide !== undefined) return wide;
  if (numeric && isFiniteNum(x)) {
    if (order > MAX_NUMERIC_ORDER) return undefined;
    const v = hermiteAt(order, cx(x.re, x.im));
    // The recurrence overflowing is not a value.
    if (!Number.isFinite(v.re) || !Number.isFinite(v.im)) return undefined;
    const value = numberResult(ce, v, vouchesWhenComplex([x]));
    // A 0 on exact operands is confirmed by the exact polynomial; on a float it is a double's and stays so.
    if (keepsKernelValue(value, [n, x], order <= MAX_EXACT_ORDER)) return value;
  }
  if (order > MAX_EXACT_ORDER) return undefined;
  const expr = ce.box(coeffsExpr(coeffs(order), x.json as unknown as Json) as unknown as BoxInput);
  return numeric ? expr.N() : expr.evaluate();
}

/**
 * A `compile` handler: the recurrence as a block and a loop, for a real x, NaN for an order that
 * is negative, non-integer or past `MAX_NUMERIC_ORDER`. The answer is an expression the compiler
 * lowers in place of the call (JavaScript and GLSL), since it takes no code text from a handler.
 */
export const compileHermiteH =
  (ce: ComputeEngine) =>
  ([n, x]: readonly Expression[]): Expression | undefined => {
    if (n === undefined || x === undefined) return undefined;
    const outOfRange = ["Or", ["Less", n, 0], ["Greater", n, MAX_NUMERIC_ORDER], ["NotEqual", ["Floor", n], n]];
    const recurrence = [
      "If",
      ["Equal", n, 0],
      1,
      [
        "Block",
        local("_p", 1),
        local("_c", ["Multiply", 2, x]),
        [
          "If",
          ["Greater", n, 1],
          [
            "Loop",
            [
              "Block",
              local("_t", ["Subtract", ["Multiply", 2, x, "_c"], ["Multiply", 2, "_k", "_p"]]),
              ["Assign", "_p", "_c"],
              ["Assign", "_c", "_t"],
            ],
            ["Element", "_k", ["Range", 1, ["Subtract", n, 1]]],
          ],
        ],
        "_c",
      ],
    ];
    return ce.box(["If", outOfRange, "NaN", recurrence] as never);
  };
