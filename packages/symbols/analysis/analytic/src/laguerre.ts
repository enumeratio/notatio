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
  add,
  cx,
  mul,
  scale,
  sub,
  type Cx,
} from "@notatio/ce-patches";
import { allExact, degreeZero, keepsKernelValue } from "./degree-zero.ts";
import { orthogonalBig } from "./orthogonal-big.ts";

// LaguerreL(n, x) = L_n(x) and LaguerreL(n, a, x) = L_n^(a)(x), one head: the two-argument
// form is a = 0. Wolfram spells both the same way.
//
// Integer n ≥ 0 only. A negative or non-integer order is Wolfram's continuation through the
// confluent hypergeometric 1F1, which is not implemented, so the head stays unevaluated there.
//
// At a symbolic or exact x the result is the explicit sum Σ_k (−1)^k C(n+a, n−k) x^k / k!,
// built as MathJSON so that a symbolic a stays symbolic. A concrete x runs the three-term
// recurrence in Cx instead, which needs no binomials and so takes a complex a as well.

/** The highest order whose explicit sum is built; past it the head stays unevaluated. */
const MAX_EXACT_ORDER = 50;

/** The highest order the numeric recurrence runs; past it the head stays unevaluated. */
const MAX_NUMERIC_ORDER = 100_000;

/** (−1)^k C(n+a, m) x^k / k!, with m = n − k, where C(n+a, m) = (n+a)(n+a−1)⋯(n+a−m+1) / m!. */
function termJson(n: number, k: number, a: Json, x: Json): Json {
  const m = n - k;
  const numerator: Json[] = [k % 2 === 0 ? 1 : -1];
  for (let j = 0; j < m; j++) numerator.push(["Add", a, n - j]);
  if (k > 0) numerator.push(["Power", x, k]);
  return ["Divide", ["Multiply", ...numerator], ["Multiply", ["Factorial", m], ["Factorial", k]]];
}

/** The explicit sum over k from 0 to n, as MathJSON. */
function sumJson(n: number, a: Json, x: Json): Json {
  const terms: Json[] = [];
  for (let k = 0; k <= n; k++) terms.push(termJson(n, k, a, x));
  return terms.length === 1 ? terms[0]! : ["Add", ...terms];
}

/** L_n^(a)(x) by (k+1) L_{k+1} = (2k+1+a−x) L_k − (k+a) L_{k−1}, from L_0 = 1 and L_1 = 1+a−x. */
function laguerreAt(n: number, a: Cx, x: Cx): Cx {
  let prev = cx(1);
  if (n === 0) return prev;
  let cur = sub(add(cx(1), a), x);
  for (let k = 1; k < n; k++) {
    const next = scale(sub(mul(sub(add(cx(2 * k + 1), a), x), cur), mul(add(a, cx(k)), prev)), 1 / (k + 1));
    prev = cur;
    cur = next;
  }
  return cur;
}

/** `ops` is (n, x) or (n, a, x). */
export function evaluateLaguerreL(
  ce: ComputeEngine,
  ops: readonly Expression[],
  numeric: boolean,
  big = false,
): Expression | undefined {
  const n = ops[0];
  const a = ops.length === 3 ? ops[1] : undefined;
  const x = ops.length === 3 ? ops[2] : ops[1];
  if (n === undefined || x === undefined || !isRealInt(n) || n.re < 0) return undefined;
  const order = n.re;
  if (order === 0 && allExact([n])) return degreeZero(ce, a === undefined ? [x] : [a, x]);
  const wide = orthogonalBig(ce, big, "L", order, a, x);
  if (wide !== undefined) return wide;
  if (numeric && isFiniteNum(x) && (a === undefined || isFiniteNum(a))) {
    if (order > MAX_NUMERIC_ORDER) return undefined;
    const v = laguerreAt(order, a === undefined ? cx(0) : cx(a.re, a.im), cx(x.re, x.im));
    // The recurrence overflowing is not a value.
    if (!Number.isFinite(v.re) || !Number.isFinite(v.im)) return undefined;
    const value = numberResult(ce, v, vouchesWhenComplex([a, x]));
    // A 0 on exact operands is confirmed by the exact sum; on a float it is a double's and stays so.
    if (keepsKernelValue(value, [n, a ?? n, x], order <= MAX_EXACT_ORDER)) return value;
  }
  if (order > MAX_EXACT_ORDER) return undefined;
  const expr = ce.box(sumJson(order, (a?.json ?? 0) as Json, x.json as Json) as unknown as BoxInput);
  return numeric ? expr.N() : expr.evaluate();
}

/**
 * A `compile` handler: the recurrence as a block and a loop, for real n-, a- and x-values, NaN for
 * an order that is negative, non-integer or past `MAX_NUMERIC_ORDER`. The answer is an expression
 * the compiler lowers in place of the call (JavaScript and GLSL), since it takes no code text from
 * a handler.
 */
export const compileLaguerreL =
  (ce: ComputeEngine) =>
  (args: readonly Expression[]): Expression | undefined => {
    const n = args[0];
    const a = args.length === 3 ? args[1]! : 0;
    const x = args.length === 3 ? args[2] : args[1];
    if (n === undefined || x === undefined) return undefined;
    const outOfRange = ["Or", ["Less", n, 0], ["Greater", n, MAX_NUMERIC_ORDER], ["NotEqual", ["Floor", n], n]];
    const step = [
      "Divide",
      [
        "Subtract",
        ["Multiply", ["Subtract", ["Add", ["Multiply", 2, "_k"], 1, a], x], "_c"],
        ["Multiply", ["Add", "_k", a], "_p"],
      ],
      ["Add", "_k", 1],
    ];
    const recurrence = [
      "If",
      ["Equal", n, 0],
      1,
      [
        "Block",
        local("_p", 1),
        local("_c", ["Subtract", ["Add", 1, a], x]),
        [
          "If",
          ["Greater", n, 1],
          [
            "Loop",
            ["Block", local("_t", step), ["Assign", "_p", "_c"], ["Assign", "_c", "_t"]],
            ["Element", "_k", ["Range", 1, ["Subtract", n, 1]]],
          ],
        ],
        "_c",
      ],
    ];
    return ce.box(["If", outOfRange, "NaN", recurrence] as never);
  };
