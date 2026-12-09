import { isNumber, isSymbol, type Expression, type ComputeEngine } from "@cortex-js/compute-engine";
import { type Json, operandsOf, widenSignatureKeepingNative, wrapOperator } from "@notatio/engine";
import { type Knowledge, knowledgeOf, narrowPiecewise, withAssumed } from "./piecewise-assumptions.ts";
import { compose } from "./piecewise-compose.ts";
import { equation, type Relation, relation } from "./piecewise-linear.ts";
import { expandStep, STEP_HEADS } from "./piecewise-rewrites.ts";

// Piecewise({{v1, c1}, {v2, c2}, ...}, default) — Wolfram's conditional-value head. The
// conditions are tried in order; the value returned is the first one that's `True`,
// provided every condition before it is `False` (an undecided earlier condition means we
// can't know whether THIS one is really first, so the call declines rather than guess).
// `default` is 0 when omitted, matching Wolfram.
//
// PiecewiseExpand(expr, assumptions?) — rewrites Abs, Sign and the step heads
// (piecewise-rewrites.ts) into Piecewise, recursively; a sum, product or step head over
// Piecewise values becomes one Piecewise (piecewise-compose.ts). Abs and Sign fire once their
// argument is known real (Wolfram's own PiecewiseExpand[Abs[x]] likewise declines without a
// real assumption on `x` — Abs isn't piecewise-comparable over the complex plane); the step
// heads need no assumption on their arguments, as in Wolfram. `assumptions` is scoped
// exactly like Refine/Assuming: pushed for the rewrite and popped after, so it never leaks.
// Without an explicit `assumptions` argument, whatever the caller already has assumed (via
// `Assuming`) is what's consulted — same as Wolfram reading `$Assumptions`. The rewrites read
// the bounds those conditions state (piecewise-assumptions.ts), not only what `ce.assume` kept.

function pair(ce: ComputeEngine, value: Expression, cond: Expression): Expression {
  return ce.box(["List", value.json, cond.json] as never);
}

function evaluatePiecewise(ce: ComputeEngine, ops: readonly Expression[]): Expression | undefined {
  const [clauses, defaultArg] = ops;
  if (!clauses || clauses.operator !== "List") return undefined;
  const originalClauses = operandsOf(clauses);
  const fallback = defaultArg ?? ce.number(0);
  const kept: Expression[] = [];
  for (const clause of originalClauses) {
    if (clause.operator !== "List") return undefined;
    const [value, cond] = operandsOf(clause);
    if (!value || !cond) return undefined;
    const truth = ce.verify(cond).value;
    if (truth === false) continue; // eliminated — never reached
    if (truth === true && kept.length === 0) return value.evaluate(); // definitely first
    kept.push(pair(ce, value, cond)); // undecided, or certain but behind an undecided one
    if (truth === true) break; // nothing after a definite hit is ever reached
  }
  if (kept.length === originalClauses.length) return undefined; // nothing decided — stay symbolic
  if (kept.length === 0) return fallback.evaluate();
  return ce.box(["Piecewise", ["List", ...kept.map((k) => k.json)], fallback.json] as never);
}

export function declarePiecewise(ce: ComputeEngine): void {
  ce.declare("Piecewise", {
    signature: "(list, expression?) -> expression",
    evaluate: (ops: readonly Expression[]) => evaluatePiecewise(ce, ops),
  });
}

/** Is `v` known to be real-valued under whatever the caller (or PiecewiseExpand's own
 * `assumptions` argument) has already assumed? Concrete real number literals count too. */
function isKnownReal(ce: ComputeEngine, v: Expression): boolean {
  if (isNumber(v) && v.im === 0 && Number.isFinite(v.re)) return true;
  return ce.ask(["Element", v.json, "RealNumbers"] as never).length > 0;
}

const INEQUALITIES = new Set<string>(["Less", "LessEqual", "Greater", "GreaterEqual"]);

/** A condition as Wolfram writes it: a relation solved for its one unknown (`x > 1/2`), else as a difference against 0 (`x - y < 0`). */
function written(c: Expression): Json {
  const ops = operandsOf(c);
  if (c.operator === "And" || c.operator === "Or") return [c.operator, ...ops.map(written)] as Json;
  if (ops.length === 2 && INEQUALITIES.has(c.operator))
    return relation(c.operator as Relation, ops[0] as never, ops[1] as never) ?? c.json;
  if (c.operator === "Equal" && ops.length === 2) return equation(ops[0] as never, ops[1] as never) ?? c.json;
  return c.json;
}

/** Neighbouring arguments equal: `x == y && y == z`, a lone argument equal to 0. */
function equalChain(ce: ComputeEngine, ops: readonly Expression[]): Json {
  const zero = ce.number(0) as never;
  const pairs = ops.length === 1 ? [[ops[0], zero]] : ops.slice(1).map((o, i) => [ops[i], o]);
  const eqs = pairs.map(
    ([a, b]) => equation(a as never, b as never) ?? (["Equal", ["Subtract", a.json, b.json], 0] as Json),
  );
  return eqs.length === 1 ? eqs[0] : (["And", ...eqs] as Json);
}

function expandOne(ce: ComputeEngine, e: Expression, allReal: boolean, kn: Knowledge): Expression | undefined {
  const op = e.operator;
  const ops = operandsOf(e);
  if (op === "Abs" && ops.length === 1 && (allReal || isKnownReal(ce, ops[0]))) {
    const v = ops[0];
    return ce.box(["Piecewise", ["List", ["List", ["Negate", v.json], ["Less", v.json, 0]]], v.json] as never);
  }
  if (op === "Sign" && ops.length === 1 && (allReal || isKnownReal(ce, ops[0]))) {
    const v = ops[0];
    return ce.box([
      "Piecewise",
      ["List", ["List", -1, ["Less", v.json, 0]], ["List", 1, ["Greater", v.json, 0]]],
      0,
    ] as never);
  }
  if (op === "Argument" && ops.length === 1 && (allReal || isKnownReal(ce, ops[0]))) {
    return ce.box(["Piecewise", ["List", ["List", "Pi", ["Less", ops[0].json, 0]]], 0] as never);
  }
  // Re(i·c·v) = −c·Im(v) for real c, whatever v is: Wolfram writes it so, with no assumption on v.
  if (op === "Real" && ops.length === 1 && ops[0].operator === "Multiply") {
    const factors = operandsOf(ops[0]);
    const k = factors.findIndex((f) => isNumber(f) && f.re === 0 && f.im !== 0 && Number.isFinite(f.im));
    if (k >= 0) {
      const c = (factors[k] as { im: number }).im;
      const rest = factors.filter((_, j) => j !== k).map((f) => f.json);
      const v = rest.length === 1 ? rest[0] : ["Multiply", ...rest];
      return ce.box(["Multiply", -c, ["Imaginary", v]] as never);
    }
  }
  // Wolfram's If, Boole and the deltas are conditional values already: no argument need be real.
  const clause = (value: unknown, cond: unknown) => ["List", value, cond];
  if (op === "If" && (ops.length === 2 || ops.length === 3)) {
    const branches = ce.box(["Piecewise", ["List", clause(ops[1].json, written(ops[0]))], ops[2]?.json ?? 0] as never);
    // Both branches are written, in Wolfram's order: the greater value the default.
    return compose(ce, kn, "Add", [branches]) ?? branches;
  }
  if (op === "Boole" && ops.length === 1) {
    return ce.box(["Piecewise", ["List", clause(1, written(ops[0]))], 0] as never);
  }
  if (op === "KroneckerDelta" && ops.length >= 1) {
    return ce.box(["Piecewise", ["List", clause(1, equalChain(ce, ops))], 0] as never);
  }
  if (op === "DiscreteDelta" && ops.length > 0) {
    const zero = ops.map((o) => equation(o as never, ce.number(0) as never) ?? ["Equal", o.json, 0]);
    return ce.box(["Piecewise", ["List", clause(1, zero.length === 1 ? zero[0] : ["And", ...zero])], 0] as never);
  }
  // The real cube root, which is negative below zero: Wolfram's `Piecewise[{{-(-x)^(1/3), x < 0}}, x^(1/3)]`.
  if (op === "Root" && ops.length === 2 && ops[1].is(3)) {
    const [u, third] = [ops[0].json, ["Rational", 1, 3]];
    const pw = [
      "Piecewise",
      ["List", clause(["Negate", ["Power", ["Negate", u], third]], ["Less", u, 0])],
      ["Power", u, third],
    ];
    return ce.box(narrowPiecewise(ce, kn, pw as never) as never);
  }
  return STEP_HEADS.has(op) ? expandStep(ce, e, kn) : undefined;
}

// A relation holds a Piecewise only as a boolean combination; that rewrite is not made here.
const RELATIONS = new Set(["Less", "LessEqual", "Greater", "GreaterEqual", "Equal", "NotEqual", "Inequality"]);

const holdsPiecewise = (e: Expression): boolean => e.operator === "Piecewise" || operandsOf(e).some(holdsPiecewise);

/** Recursively rewrite every eligible subexpression, innermost first. */
function expand(ce: ComputeEngine, e: Expression, allReal: boolean, kn: Knowledge): Expression {
  const ops = operandsOf(e);
  if (ops.length === 0 || RELATIONS.has(e.operator)) return e;
  const inner = ops.map((o) => expand(ce, o, allReal, kn));
  if (inner.some(holdsPiecewise)) {
    // A sum, product or step head over Piecewise values is one Piecewise; any other call stays as written.
    const composed = compose(ce, kn, e.operator, inner);
    if (composed) return composed;
    if (STEP_HEADS.has(e.operator)) return e;
  }
  const rebuilt = ce.box([e.operator, ...inner.map((o) => o.json)] as never);
  // A Piecewise given is written afresh: cut to the assumptions, its branches in Wolfram's order and default.
  if (rebuilt.operator === "Piecewise") return compose(ce, kn, "Add", [rebuilt]) ?? rebuilt;
  return expandOne(ce, rebuilt, allReal, kn) ?? rebuilt;
}

export function declarePiecewiseExpand(ce: ComputeEngine): void {
  // compute-engine declares `PiecewiseExpand(value) -> value` without a rewrite; the second
  // argument (the assumptions) and the rewrite are ours, on top of its head.
  widenSignatureKeepingNative(ce, "PiecewiseExpand", "(expression, expression?) -> expression");
  wrapOperator(
    ce,
    ["PiecewiseExpand"],
    () => true,
    () => (ops) => {
      const [expr, assumptions] = ops;
      if (!expr) return undefined;
      if (!assumptions) return expand(ce, expr.evaluate(), false, knowledgeOf(ce));
      // `RealNumbers` as the assumption is Wolfram's `Reals`: every variable is real.
      if (isSymbol(assumptions) && assumptions.symbol === "RealNumbers")
        return expand(ce, expr.evaluate(), true, knowledgeOf(ce));
      const conds =
        assumptions.operator === "And" || assumptions.operator === "List" ? operandsOf(assumptions) : [assumptions];
      ce.pushScope();
      try {
        for (const c of conds) ce.assume(c);
        return withAssumed(ce, conds, () => expand(ce, expr.evaluate(), false, knowledgeOf(ce)));
      } finally {
        ce.popScope();
      }
    },
  );
}
