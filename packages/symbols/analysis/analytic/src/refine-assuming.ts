import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf } from "@notatio/engine";
import { withAssumed } from "./piecewise-assumptions.ts";

// Assuming(cond, expr) and Refine(expr, cond?) — thin wrappers over compute-engine's own
// assumption system (`ce.assume`/`ce.pushScope`/`ce.popScope`), which already makes several
// heads assumption-aware:
//   - Abs, Sign, and Ln∘Exp resolve during plain `evaluate()` once the sign of their
//     argument is known (`Abs(x)` → `x` under `assume(x > 0)`).
//   - Sqrt(x^2)-style algebraic rewrites resolve during `simplify()` the same way
//     (`Sqrt(x^2)` → `x` under `x > 0`, → `-x` under `x < 0`).
// Neither head reimplements that reasoning — both just scope an assumption and call
// through to compute-engine's own evaluate/simplify, so they cover exactly what compute-engine
// itself can decide from a sign/domain assumption. A case compute-engine can't decide (no
// native rule consults the assumption) is left unevaluated, same as Wolfram would leave it
// short of a dedicated `Simplify`.
//
// Scoping: assumptions made here live in a `pushScope()`/`popScope()` bracket.
// compute-engine documents assumptions as scoped — "when exiting the current lexical scope,
// the previous assumptions will be restored" — so a `popScope()` after the body runs undoes
// exactly what this call assumed, even when Assuming/Refine nest, and even when this runs
// inside another expression's evaluation (unlike `ce.checkpoint()`, which refuses mid-eval).

/** The individual boolean conditions from a single condition, an `And` of conditions, or a
 * `List` of conditions — Wolfram's `Assuming`/`Refine` accept all three shapes for their
 * assumptions argument. */
function flattenConditions(cond: Expression): Expression[] {
  if (cond.operator === "And" || cond.operator === "List") {
    return operandsOf(cond).flatMap(flattenConditions);
  }
  return [cond];
}

/** Assume every condition in a fresh scope, run `body`, then restore no matter what
 * `body` does (including throwing). */
function withAssumptions<T>(ce: ComputeEngine, conds: readonly Expression[], body: () => T): T {
  ce.pushScope();
  try {
    for (const c of conds) ce.assume(c);
    return withAssumed(ce, conds, body);
  } finally {
    ce.popScope();
  }
}

/** A finite lazy collection (`Map(f, list)`) would run once the scope has closed, without the
 * assumptions; materialize it here. */
function evaluateInScope(body: Expression): Expression {
  const result = body.evaluate();
  const count = result.isCollection ? (result as { count?: unknown }).count : undefined;
  return result.operator !== "List" && typeof count === "number" && Number.isFinite(count)
    ? result.evaluate({ materialization: true })
    : result;
}

/** The signs only a real number has. Compute-engine 0.194.2 types a quotient of positive reals (`1/(x Gamma(x + 2))`
 * under `x > 0`) as `number`, not `real`, so `Element(…, RealNumbers)` is left undecided where its sign is still known. */
const REAL_SIGNS: ReadonlySet<string> = new Set(["positive", "negative", "zero", "non-negative", "non-positive"]);
const hasRealSign = (value: Expression): boolean => REAL_SIGNS.has(value.sgn ?? "");

function declareAssuming(ce: ComputeEngine): void {
  ce.declare("Assuming", {
    signature: "(expression, expression) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [cond, body] = ops;
      if (!cond || !body) return undefined;
      return withAssumptions(ce, flattenConditions(cond), () => evaluateInScope(body));
    },
  });
}

function declareRefine(ce: ComputeEngine): void {
  ce.declare("Refine", {
    signature: "(expression, expression?) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, cond] = ops;
      if (!expr) return undefined;
      if (!cond) return expr.simplify();
      // A membership claim is decided by `evaluate` (which reads the assumptions), not `simplify`.
      // Only a `True` is taken: a `False` there may mean "not known", and Refine never refutes.
      return withAssumptions(ce, flattenConditions(cond), () => {
        const refined = expr.simplify();
        if (refined.operator !== "Element") return refined;
        const decided = refined.evaluate();
        if (decided.json === "True") return decided;
        const [value, set] = operandsOf(refined);
        return set?.json === "RealNumbers" && value !== undefined && hasRealSign(value) ? ce.True : refined;
      });
    },
  });
}

export function declareRefineAssuming(ce: ComputeEngine): void {
  declareAssuming(ce);
  declareRefine(ce);
}
