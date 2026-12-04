import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf, wrapOperator } from "@notatio/engine";
import type { EvalOptions } from "@notatio/ce-patches";
import { isExactJson } from "./exact-json.ts";

// A few elementary special values Wolfram folds and compute-engine's native handlers
// leave symbolic: the hyperbolic functions at a purely imaginary argument (rewritten
// through the matching circular function), Ln(i), Arccot's special-angle table (it has
// none, unlike Arctan), and the two poles Arccsc(0)/Arcsec(0). Declared by
// `declareAnalytic`.
//
// Every handler below builds an exact symbolic expression and finishes with
// `options.numericApproximation ? expr.N() : expr.evaluate()` -- plain evaluate() would
// leave a Pi or a Sinh(rational) inside untouched, so N(Ln(i)) would come back as the
// exact ½iπ instead of a decimal (issue #107's bug, recurring here).

/** Build then finish an expression the way the caller asked: N() for N(...), else evaluate(). */
const finish = (expr: Expression, options: EvalOptions): Expression =>
  options.numericApproximation ? expr.N() : expr.evaluate();

// A Multiply with a real coefficient folds straight into the ImaginaryUnit literal --
// Multiply(ImaginaryUnit, Divide(Pi, 2)) boxes to Multiply(Complex(0, 1/2), Pi), not
// Multiply(Complex(0, 1), Multiply(1/2, Pi)) -- so "is this Multiply(i, t)" has to allow
// any nonzero purely-imaginary numeric factor, not just literal i.
const isImaginaryLiteral = (op: Expression): boolean => op.operator === "Complex" && op.re === 0 && op.im !== 0;

/** Cheap (O(operands), no allocation): does this Multiply carry a purely-imaginary factor? */
const hasImaginaryFactor = (op: Expression): boolean =>
  op.operator === "Multiply" && operandsOf(op).some(isImaginaryLiteral);

/** t, given op = i*t: dividing the whole product back out by i is exact and lets
 * compute-engine's own arithmetic re-fold the real coefficient, rather than this code
 * trying to reconstruct it. Only called after `hasImaginaryFactor` has said yes. */
const realPartOf = (ce: ComputeEngine, op: Expression): Expression =>
  ce.function("Divide", [op, "ImaginaryUnit"]).evaluate();

/**
 * Sinh(i*t) = i*sin(t), Cosh(i*t) = cos(t), Tanh(i*t) = i*tan(t), and their reciprocals
 * Csch(i*t) = -i*csc(t), Sech(i*t) = sec(t), Coth(i*t) = -i*cot(t).
 */
function declareHyperbolicAtImaginary(ce: ComputeEngine): void {
  const rewrites: Record<string, (t: Expression) => Expression> = {
    Sinh: (t) => ce.function("Multiply", ["ImaginaryUnit", ce.function("Sin", [t])]),
    Cosh: (t) => ce.function("Cos", [t]),
    Tanh: (t) => ce.function("Multiply", ["ImaginaryUnit", ce.function("Tan", [t])]),
    Csch: (t) => ce.function("Negate", [ce.function("Multiply", ["ImaginaryUnit", ce.function("Csc", [t])])]),
    Sech: (t) => ce.function("Sec", [t]),
    Coth: (t) => ce.function("Negate", [ce.function("Multiply", ["ImaginaryUnit", ce.function("Cot", [t])])]),
  };
  for (const [head, rewrite] of Object.entries(rewrites)) {
    // compile builtin: imaginary arguments, poles at i*k*pi and exact special values: the lowering is complex-aware
    wrapOperator(
      ce,
      [head, 1],
      (ops) => ops[0] !== undefined && hasImaginaryFactor(ops[0]),
      () => (ops, options) => finish(rewrite(realPartOf(ce, ops[0]!)), options),
      { arity: 1, compile: "builtin" },
    );
  }
}

/**
 * Coth and Csch at i*k*pi (k an integer) are poles: sinh(i*k*pi) = 0. Folding them straight to
 * ComplexInfinity, as Cot and Csc already do at k*pi, is what tells `Series` to take its
 * Laurent path rather than expand with infinite Taylor coefficients, and keeps the pole from
 * being multiplied by -i on the way through Cot/Csc.
 */
function declareHyperbolicPoles(ce: ComputeEngine): void {
  for (const head of ["Coth", "Csch"] as const) {
    // compile builtin: imaginary arguments, poles at i*k*pi and exact special values: the lowering is complex-aware
    wrapOperator(
      ce,
      [head, 1],
      (ops) => {
        const [arg] = ops;
        if (arg === undefined || !hasImaginaryFactor(arg)) return false;
        return ce.function("Divide", [realPartOf(ce, arg), "Pi"]).evaluate().isInteger === true;
      },
      () => () => ce.symbol("ComplexInfinity"),
      { arity: 1, compile: "builtin" },
    );
  }
}

/** Ln(i) = i*pi/2, the principal value. */
function declareLnImaginaryUnit(ce: ComputeEngine): void {
  // compile builtin: imaginary arguments, poles at i*k*pi and exact special values: the lowering is complex-aware
  wrapOperator(
    ce,
    ["Ln", 1],
    (ops) => ops[0] !== undefined && ops[0].operator === "Complex" && ops[0].re === 0 && ops[0].im === 1,
    () => (_ops, options) =>
      finish(ce.function("Multiply", [ce.function("Complex", [0, ce.number([1, 2])]), "Pi"]), options),
    { arity: 1, compile: "builtin" },
  );
}

/**
 * Arccot's special-value table: compute-engine's own N(Arccot(x)) already answers on the
 * range (0, pi) -- continuous, Arccot(0) = pi/2 -- via Arccot(x) = pi/2 - Arctan(x). That
 * is also what our Wolfram mapping (PR #88) assumes when it emits `Pi/2 - ArcTan[x]` for
 * ArcCot. The exact table has to follow the same formula, or evaluate() and N() would
 * disagree on the very call that this table exists to fold (Wolfram's own convention,
 * ArcCot(x) = ArcTan(1/x) on (-pi/2, pi/2], is a real difference at a negative x -- see
 * the `divergence` notes on the negative-argument reference examples).
 *
 * Falls through to native first, so nothing native already answers (a float argument,
 * PositiveInfinity, ...) changes; only tried, and only kept, when Arctan's own table
 * gives an exact fold -- otherwise this declines exactly as native does.
 */
function declareArccotTable(ce: ComputeEngine): void {
  // compile builtin: imaginary arguments, poles at i*k*pi and exact special values: the lowering is complex-aware
  wrapOperator(
    ce,
    ["Arccot", 1],
    () => true,
    (native) => (ops, options) => {
      const nativeResult = native?.(ops, options);
      if (nativeResult !== undefined && nativeResult.operator !== "Arccot") return nativeResult;
      const arctanValue = ce.function("Arctan", [ops[0]!]).evaluate();
      if (arctanValue.operator === "Arctan") return nativeResult; // Arctan didn't fold either
      return finish(ce.function("Subtract", [ce.function("Divide", ["Pi", 2]), arctanValue]), options);
    },
    { arity: 1, compile: "builtin" },
  );
}

/** Arccsc(0) and Arcsec(0): a pole, ComplexInfinity -- both are reciprocal-of-Arcsin /
 * reciprocal-of-Arccos style inverses, undefined at their reciprocal's own 0. Infinity
 * has no separate decimal form, so N() and evaluate() agree without branching. */
function declareReciprocalInversePoles(ce: ComputeEngine): void {
  for (const head of ["Arccsc", "Arcsec"] as const) {
    // compile builtin: imaginary arguments, poles at i*k*pi and exact special values: the lowering is complex-aware
    wrapOperator(
      ce,
      [head, 1],
      (ops) => ops[0]?.is(0) === true,
      () => () => ce.symbol("ComplexInfinity"),
      { arity: 1, compile: "builtin" },
    );
  }
}

/** t, given op = i*t, when t is an exact real number (no float anywhere in it); else undefined. */
function exactImaginaryPart(ce: ComputeEngine, op: Expression | undefined): Expression | undefined {
  if (op === undefined || op.isNumber !== true) return undefined;
  const t = ce.function("Divide", [op, "ImaginaryUnit"]).evaluate();
  return (t.isPositive === true || t.isNegative === true) && isExactJson(t.json) ? t : undefined;
}

/**
 * An exact purely imaginary argument i*y goes to the circular function of the real y (DLMF 4.37.14,
 * 4.37.16 with arsinh(1/z), artanh(1/z), and 4.37.1 with 4.23.x for arsinh, artanh):
 * Arcsch(i*y) = -i*Arccsc(y), Arcoth(i*y) = -i*Arctan(1/y), Arsinh(i*y) = i*Arcsin(y) for |y| <= 1
 * and Artanh(i*y) = i*Arctan(y). y is real, so no circular function is evaluated on a cut it is not
 * defined on (Arsinh leaves the identity at |y| > 1, where Arcsin leaves the real line); checked
 * against N on a grid of y of both signs. Each row is data: the head, the sign of i, the circular
 * function and the y it holds for.
 */
function declareInverseHyperbolicAtImaginary(ce: ComputeEngine): void {
  const rows: Record<
    string,
    { sign: 1 | -1; circular: (y: Expression) => Expression; holds?: (y: Expression) => boolean }
  > = {
    Arcsch: { sign: -1, circular: (y) => ce.function("Arccsc", [y]) },
    Arcoth: { sign: -1, circular: (y) => ce.function("Arctan", [ce.function("Divide", [1, y])]) },
    Arsinh: {
      sign: 1,
      circular: (y) => ce.function("Arcsin", [y]),
      holds: (y) => y.isLessEqual(1) === true && y.isGreaterEqual(-1) === true,
    },
    Artanh: { sign: 1, circular: (y) => ce.function("Arctan", [y]) },
  };
  for (const [head, { sign, circular, holds }] of Object.entries(rows)) {
    // compile builtin: exact imaginary arguments only; the lowering is complex-aware
    wrapOperator(
      ce,
      [head, 1],
      (ops) => {
        const y = exactImaginaryPart(ce, ops[0]);
        return y !== undefined && (holds === undefined || holds(y));
      },
      () => (ops, options) => {
        const turn = ce.function("Multiply", ["ImaginaryUnit", circular(exactImaginaryPart(ce, ops[0])!)]);
        return finish(sign === 1 ? turn : ce.function("Negate", [turn]), options);
      },
      { arity: 1, compile: "builtin" },
    );
  }
}

/** Arccsc(-x) = -Arccsc(x) for an exact negative real x (it is odd: Arcsin(1/x) is). Native first, so a fold stays. */
function declareArccscOdd(ce: ComputeEngine): void {
  // compile builtin: identities, exact folds and ComplexInfinity: the built-in lowering gives the same value
  wrapOperator(
    ce,
    ["Arccsc", 1],
    (ops) => ops[0]?.isNegative === true && isExactJson(ops[0].json),
    (native) => (ops, options) => {
      const nativeResult = native?.(ops, options);
      if (nativeResult !== undefined && nativeResult.operator !== "Arccsc") return nativeResult;
      return finish(
        ce.function("Negate", [ce.function("Arccsc", [ce.function("Negate", [ops[0]!]).evaluate()])]),
        options,
      );
    },
    { arity: 1, compile: "builtin" },
  );
}

export function declareElementarySpecialValues(ce: ComputeEngine): void {
  declareInverseHyperbolicAtImaginary(ce);
  declareArccscOdd(ce);
  declareHyperbolicAtImaginary(ce);
  declareHyperbolicPoles(ce);
  declareLnImaginaryUnit(ce);
  declareArccotTable(ce);
  declareReciprocalInversePoles(ce);
}
