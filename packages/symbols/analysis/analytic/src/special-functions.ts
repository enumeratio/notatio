import { type Expression, type ComputeEngine } from "@cortex-js/compute-engine";
import { type EvalOptions, evaluateBernoulliPolynomial, wantsBigDigits } from "@notatio/ce-patches";
import { widenSignatureKeepingNative, wrapOperator } from "@notatio/engine";
import { compileChebyshevT, compileChebyshevU, evaluateChebyshevT, evaluateChebyshevU } from "./chebyshev.ts";
import { evaluateCsgn } from "./csgn.ts";
import { evaluateCongruentMod } from "./congruent-mod.ts";
import { evaluateHarmonicNumber } from "./harmonic.ts";
import { compileHermiteH, evaluateHermiteH } from "./hermite.ts";
import { compileLaguerreL, evaluateLaguerreL } from "./laguerre.ts";
import { evaluateLegendreP } from "./legendre.ts";
import { evaluateRisingFactorial } from "./rising-factorial.ts";
import { evaluateFallingFactorial } from "./falling-factorial.ts";
import { evaluateXGCD } from "./xgcd.ts";
import { GLAISHER_VALUE } from "./const-glaisher.ts";

// The heads for what's still ours beyond the zeta family — HarmonicNumber, ChebyshevT,
// ChebyshevU, HermiteH, LaguerreL, LegendrePolynomial, RisingFactorial, BernoulliPolynomial, FallingFactorial,
// XGCD, Csgn, ConstGlaisher, CongruentMod. BarnesG, LogBarnesG, LogGamma, ClausenCl, the Dirichlet family
// and StieltjesGamma moved to ce-patches's patches;
// see barnes-g/, log-gamma/, clausen/, dirichlet/ and stieltjes/ there. Same shape as
// before: exact Wolfram reductions first, then the numeric kernel when a number is
// wanted, symbolic otherwise. Declared by `declareAnalytic` (declare.ts).

/** The evaluate option plus the float-operand rule, as one flag. */
const wants = (ops: readonly Expression[], options: EvalOptions): boolean =>
  (options.numericApproximation ?? false) || ops.some((o) => (o as Partial<{ isExact: boolean }>).isExact === false);

export function declareSpecialFunctions(ce: ComputeEngine): void {
  ce.declare("HarmonicNumber", {
    signature: "(number, number?) -> number",
    evaluate: (ops, options) => evaluateHarmonicNumber(ce, ops, wants(ops, options), options),
  });

  // ChebyshevT, ChebyshevU, HermiteH and LaguerreL are compute-engine's. Since 0.205 (#669) it takes a real degree
  // (HermiteH(2.5, x) stays unevaluated) and LaguerreL's third operand, so the widening is no longer for a call to
  // reach the handler (`orthogonal-native-signatures.test.ts` holds that); it is for the operand: native types x
  // `complex`, so a call over a free x lowers to complex code, and ours `number` keeps it real. Ours replaces native's
  // evaluate: the exact and arbitrary-digit kernels, and the compile lowering over a real degree.
  const orthogonal = {
    ChebyshevT: "(integer, number) -> number",
    ChebyshevU: "(integer, number) -> number",
    HermiteH: "(number, number) -> number",
    LaguerreL: "(number, number, number?) -> number",
  } as const;
  for (const [head, signature] of Object.entries(orthogonal)) widenSignatureKeepingNative(ce, head, signature);
  const evaluateOrthogonal =
    (
      evaluate: (
        ce: ComputeEngine,
        a: Expression,
        b: Expression,
        numeric: boolean,
        big: boolean,
      ) => Expression | undefined,
    ) =>
    (ops: readonly Expression[], options: EvalOptions): Expression | undefined =>
      ops[0] === undefined || ops[1] === undefined
        ? undefined
        : evaluate(
            ce,
            ops[0],
            ops[1],
            wants(ops, options),
            wantsBigDigits(ce, { numericApproximation: wants(ops, options) }, ops),
          );
  const stance = {
    ChebyshevT: compileChebyshevT(ce),
    ChebyshevU: compileChebyshevU(ce),
    HermiteH: compileHermiteH(ce),
    LaguerreL: compileLaguerreL(ce),
  };
  const handlers = {
    ChebyshevT: evaluateOrthogonal(evaluateChebyshevT),
    ChebyshevU: evaluateOrthogonal(evaluateChebyshevU),
    HermiteH: evaluateOrthogonal(evaluateHermiteH),
    LaguerreL: (ops: readonly Expression[], options: EvalOptions): Expression | undefined =>
      ops.length < 2
        ? undefined
        : evaluateLaguerreL(
            ce,
            ops,
            wants(ops, options),
            wantsBigDigits(ce, { numericApproximation: wants(ops, options) }, ops),
          ),
  };
  for (const head of Object.keys(orthogonal) as (keyof typeof orthogonal)[])
    wrapOperator(
      ce,
      [head],
      () => true,
      () => handlers[head],
      { compile: stance[head] },
    );

  ce.declare("LegendrePolynomial", {
    signature: "(integer, number) -> number",
    evaluate: (ops, options) =>
      ops[0] === undefined || ops[1] === undefined
        ? undefined
        : evaluateLegendreP(
            ce,
            ops[0],
            ops[1],
            wants(ops, options),
            wantsBigDigits(ce, { numericApproximation: wants(ops, options) }, ops),
          ),
  });

  ce.declare("RisingFactorial", {
    signature: "(number, number) -> number",
    evaluate: (ops, options) =>
      ops[0] === undefined || ops[1] === undefined
        ? undefined
        : evaluateRisingFactorial(ce, ops[0], ops[1], wants(ops, options)),
  });

  ce.declare("BernoulliPolynomial", {
    signature: "(integer, number) -> number",
    evaluate: (ops, options) =>
      ops[0] === undefined || ops[1] === undefined
        ? undefined
        : evaluateBernoulliPolynomial(ce, ops[0], ops[1], wants(ops, options)),
  });

  ce.declare("FallingFactorial", {
    signature: "(number, number) -> number",
    evaluate: (ops, options) =>
      ops[0] === undefined || ops[1] === undefined
        ? undefined
        : evaluateFallingFactorial(ce, ops[0], ops[1], wants(ops, options), options),
  });

  ce.declare("XGCD", {
    signature: "(integer, integer) -> tuple<integer, integer, integer>",
    evaluate: (ops) => (ops[0] === undefined || ops[1] === undefined ? undefined : evaluateXGCD(ce, ops[0], ops[1])),
  });

  ce.declare("Csgn", {
    signature: "(number) -> number",
    broadcastable: true,
    evaluate: (ops) => (ops[0] === undefined ? undefined : evaluateCsgn(ce, ops[0])),
  });

  if (ce.lookupDefinition("ConstGlaisher") === undefined) {
    ce.declare("ConstGlaisher", {
      type: "real",
      isConstant: true,
      holdUntil: "N",
      value: ce.number(GLAISHER_VALUE),
    });
  }

  ce.declare("CongruentMod", {
    signature: "(integer, integer, integer) -> boolean",
    evaluate: (ops) =>
      ops[0] === undefined || ops[1] === undefined || ops[2] === undefined
        ? undefined
        : evaluateCongruentMod(ce, ops[0], ops[1], ops[2]),
  });
}
