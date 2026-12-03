import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf } from "@notatio/engine";
import { withAssumed } from "./piecewise-assumptions.ts";
import { refineByAssumptions } from "./refine-rules.ts";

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
function evaluateInScope(ce: ComputeEngine, body: Expression): Expression {
  // compute-engine's Simplify reads the assumptions only as far as its own rules do; the rewrites
  // in refine-rules.ts that Refine applies are applied to its result here too.
  const result = body.operator === "Simplify" ? refined(ce, body.evaluate()) : body.evaluate();
  const count = result.isCollection ? (result as { count?: unknown }).count : undefined;
  return result.operator !== "List" && typeof count === "number" && Number.isFinite(count)
    ? result.evaluate({ materialization: true })
    : result;
}

/** `e` with the rewrites the assumptions in force justify, simplified again when one fired. */
export function refined(ce: ComputeEngine, e: Expression): Expression {
  const next = refineByAssumptions(ce, e);
  return next === e ? e : next.simplify();
}

function declareAssuming(ce: ComputeEngine): void {
  ce.declare("Assuming", {
    signature: "(expression, expression) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [cond, body] = ops;
      if (!cond || !body) return undefined;
      return withAssumptions(ce, flattenConditions(cond), () => evaluateInScope(ce, body));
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
      if (!cond) return refined(ce, expr.simplify());
      // A membership claim is decided by `evaluate` (which reads the assumptions), not `simplify`.
      // Only a `True` is taken: a `False` there may mean "not known", and Refine never refutes.
      return withAssumptions(ce, flattenConditions(cond), () => {
        const simplified = refined(ce, expr.simplify());
        if (simplified.operator !== "Element") return simplified;
        const decided = simplified.evaluate();
        return decided.json === "True" ? decided : simplified;
      });
    },
  });
}

export function declareRefineAssuming(ce: ComputeEngine): void {
  declareAssuming(ce);
  declareRefine(ce);
}
