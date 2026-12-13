// unstable: the Expression and ComputeEngine types, which the nucleus facade doesn't re-export
import type { Expression, ComputeEngine } from "@notatio/engine/unstable";
import { operandsOf } from "@notatio/engine";
import { optimizeRecognized, parseFeasibleSet, recognize } from "./optimize-core.ts";

// FunctionRange of `{f, cons}`: the values `f` takes while `x` satisfies `cons`. On one interval a function that is
// continuous there (what `optimizeRecognized` establishes, declining where a pole or a split domain breaks it)
// takes every value between its infimum and its supremum, so the range is that interval, closed at an end exactly
// when the extremum is attained. A constraint that leaves several intervals declines (the range would be a union
// of the pieces' ranges, which may overlap).

/** The condition on `y` for `lo (<|<=) y (<|<=) hi`, each end `{ value, attained }`. */
function between(
  ce: ComputeEngine,
  y: string,
  lo: { value: Expression; attained: boolean },
  hi: { value: Expression; attained: boolean },
): Expression {
  const [a, b] = [lo.value.N().re, hi.value.N().re];
  if (a === -Infinity && b === Infinity) return ce.symbol("True");
  if (a === -Infinity) return ce.function(hi.attained ? "LessEqual" : "Less", [y, hi.value]);
  if (b === Infinity) return ce.function(lo.attained ? "LessEqual" : "Less", [lo.value, y]);
  if (a === b && lo.attained && hi.attained) return ce.function("Equal", [y, lo.value]);
  if (lo.attained === hi.attained) return ce.function(lo.attained ? "LessEqual" : "Less", [lo.value, y, hi.value]);
  return ce.function("And", [
    ce.function(lo.attained ? "LessEqual" : "Less", [lo.value, y]),
    ce.function(hi.attained ? "LessEqual" : "Less", [y, hi.value]),
  ]);
}

/** `FunctionRange({f, cons}, x, y)`, or `undefined` to leave the call unevaluated. */
export function restrictedFunctionRange(
  ce: ComputeEngine,
  problem: Expression,
  x: string,
  y: string,
): Expression | undefined {
  if (problem.operator !== "List") return undefined;
  const ops = operandsOf(problem);
  if (ops.length !== 2) return undefined;
  const [f, cons] = ops as [Expression, Expression];
  const ivls = parseFeasibleSet(ce, cons, x);
  if (ivls === undefined || ivls.length !== 1) return undefined;
  const rec = recognize(f, x);
  if (rec === undefined || rec.tag === "trig") return undefined;
  const lo = optimizeRecognized(ce, rec, f, x, ivls[0]!, "min");
  const hi = optimizeRecognized(ce, rec, f, x, ivls[0]!, "max");
  if (lo === undefined || hi === undefined) return undefined;
  return between(ce, y, lo, hi);
}
