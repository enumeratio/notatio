import type { ComputeEngine } from "@cortex-js/compute-engine";
import { registerNotation } from "@notatio/boxes";
import { widenSignatureKeepingNative, wrapOperator } from "@notatio/engine";
import { applyNativeHeadPatches, applyPatch, lerchPhiPatch, valuesAtZero } from "@notatio/ce-patches";
import { evaluateIncompleteGamma } from "./incomplete-gamma.ts";
import { ANALYTIC_NOTATION } from "./notation.ts";
import { declareInverseOutsideDomain, declareWidened } from "./widened.ts";
import { declareBesselBig } from "./bessel-big.ts";
import { declareSpecialBig } from "./special-big.ts";
import { declareBetaContinuation } from "./beta-continuation.ts";
import { declareComplexArguments } from "./complex-arguments.ts";
import { declareDobinski } from "./dobinski.ts";
import { declareHugeArguments } from "./huge-arguments.ts";
import { declareInverseCompositions } from "./inverse-compositions.ts";
import { declareHyperbolicExact } from "./hyperbolic-exact.ts";
import { declareSimplifyIdentities } from "./simplify-identities.ts";
import { declareTrigPowerIntegrals } from "./trig-power-integrals.ts";
import { declareCarlson } from "./carlson.ts";
import { declareDerivatives } from "./derivatives.ts";
import { declareElliptic } from "./elliptic.ts";
import { declareJacobiElliptic } from "./jacobi-elliptic.ts";
import { declareEllipticTheta } from "./theta.ts";
import { declareModular } from "./modular.ts";
import { declareMatrixExp } from "./matrix-exp.ts";
import { declareSpecialFunctions } from "./special-functions.ts";
import { declareBesselJZero } from "./bessel-zeros.ts";
import { declareDigammaFunctionZero } from "./digamma-zero.ts";
import { declareHyperbolicHalfPeriod } from "./hyperbolic-half-period.ts";
import {
  declareComplexZeta,
  declareFloatInDoubleOut,
  declineHurwitzIndeterminate,
  declineMachineAnswers,
} from "./float-in.ts";
import { declareHypergeometricU, declareHypergeometricUStar } from "./hypergeometric-ustar.ts";
import { declareHypergeometric } from "./hypergeometric.ts";
import { declareLambertW } from "./lambert-w.ts";
import { declareInverseErfc } from "./inverse-erfc.ts";
import { declareUnderflowGuard } from "./underflow-guard.ts";
import { declareInverseGammaRegularized, declareInverseBetaRegularized } from "./inverse-regularized.ts";
import { declareNorlundB } from "./norlund.ts";
import { declarePrimeZetaP } from "./prime-zeta.ts";
import { declareExpIntegralE } from "./exp-integral-e.ts";
import { declareHypergeometricPFQ } from "./hypergeometric-pfq.ts";
import { declareBellY } from "./bell-y.ts";
import { declareMultiZetaValue } from "./multizeta.ts";
import { declareSloaneA } from "./sloane-a.ts";
import { declareTaggedArithmetic } from "./declare-tagged-arithmetic.ts";
import { declareComplexExpand } from "./complex-expand.ts";
import { declareExpToTrig } from "./exp-to-trig.ts";
import { declarePowerExpand } from "./power-expand.ts";
import { declareFunctionExpand } from "./function-expand.ts";
import { declareFullSimplify } from "./full-simplify.ts";
import { declareMatrixFunction } from "./matrix-function.ts";
import { declareCubeRoot } from "./cube-root.ts";
import { declareSolveInverseHeads } from "./solve-inverse-heads.ts";
import { declareIntegerFractionalPart } from "./integer-fractional-part.ts";
import { declareRealAbsSign } from "./real-abs-sign.ts";
import { declareUnitStep } from "./unit-step.ts";
import { declareGudermannian } from "./gudermannian.ts";
import { declareKhinchin } from "./khinchin.ts";
import { declareHyperfactorial } from "./hyperfactorial.ts";
import { declareKeiperLi } from "./keiper-li.ts";
import { declareQSeries } from "./q-series.ts";
import { declareRiemannSiegel } from "./riemann-siegel.ts";
import { declareIncompleteSymbolic } from "./incomplete-symbolic.ts";
import { declareGeneralizedSpecial } from "./generalized-special.ts";
import { declareConstantRounding } from "./constant-rounding.ts";
import { declareTrigNormalisation } from "./trig-normalisation.ts";
import { declareElementarySpecialValues } from "./elementary-special-values.ts";
import { declareElementaryRemaining } from "./elementary-remaining.ts";
import { declareThreading113 } from "./threading-113.ts";
import { declareClosedForms113 } from "./closed-forms-113.ts";
import { declarePrecision113 } from "./precision-113.ts";
import { declareLinearAlgebra113 } from "./linear-algebra-113.ts";
import { declareSpecialFunctionsRemaining } from "./special-functions-remaining.ts";
import { declareSpecialValues } from "./special-values.ts";
import { declareDedekindEtaBig } from "./dedekind-eta-big.ts";
import { declareRefineAssuming } from "./refine-assuming.ts";
import { declarePiecewise, declarePiecewiseExpand } from "./piecewise.ts";
import { declareSeriesCoefficient } from "./series-coefficient.ts";
import { declareSeriesInfinite } from "./series-infinite.ts";
import { declareSeriesJacobi } from "./series-jacobi.ts";
import { declareSeriesQBinomial } from "./series-q-binomial.ts";
import { declareSeriesSingular } from "./series-singular.ts";
import { declareFunctionProperties } from "./function-properties.ts";
import { restrictedFunctionRange } from "./restricted-range.ts";
import { declareTransforms } from "./transforms.ts";
import { declareMeijerG } from "./meijer-g.ts";
import { declareMeijerGReduce } from "./meijer-g-reduce.ts";
import { declareFourierTransform } from "./fourier-transform.ts";
import { declareFourierSeries } from "./fourier-series.ts";
import { declareDifferenceRoot } from "./difference-root.ts";
import { declareDifferentialRoot } from "./differential-root.ts";
import { declareCorrectlyRoundedN } from "./correctly-rounded.ts";
import { declareInequality } from "./inequality.ts";
import { declareFindInstance } from "./find-instance.ts";
import { declareSignals } from "./signals.ts";
import { declareMellinTransform } from "./mellin-transform.ts";
import { declareHankelTransform } from "./hankel-transform.ts";
import { declareCaputoD } from "./caputo-derivative.ts";
import { declareTrigFactor } from "./trig-factor.ts";
import { declareDSolveValue } from "./dsolve.ts";
import { declareOptimize } from "./optimize.ts";
import { declareNMinMax } from "./nminmax.ts";
import { declareNSum } from "./nsum.ts";

/**
 * Declare the analytic special-function heads on `ce`, numerically aligned with Wolfram.
 *
 * `LerchPhi` is a cortex-js/compute-engine#340 candidate: it lives in
 * `@notatio/ce-patches` as a patch and is applied here. `BarnesG`, `LogBarnesG`, `LogGamma`,
 * `ClausenCl`, the Dirichlet family and `StieltjesGamma` landed natively in compute-engine
 * 0.146 and are no longer patches. `HurwitzZeta`, the two-argument `Zeta`, and `PolyLog`/`PolyGamma`'s
 * complex-argument widenings landed natively in compute-engine 0.141 and are no longer
 * patches; special-functions-remaining.ts and generalized-special.ts still call
 * `evaluateHurwitz`/`evaluateZeta`/`evaluatePolygamma` directly for certified-precision
 * evaluation.
 *
 * `Gamma` and `GammaRegularized` gain a third argument (Wolfram's generalized incomplete
 * gamma, and with it the lower incomplete gamma) while keeping the native one- and
 * two-argument behaviour. This one stays ours (no compute-engine issue yet).
 *
 * Also declares the heads in special-functions.ts still ours: `HarmonicNumber`,
 * `ChebyshevT`, `ChebyshevU`, `HermiteH`, `LaguerreL`, `LegendrePolynomial`, `RisingFactorial`, `BernoulliPolynomial`,
 * `FallingFactorial`, `XGCD`, `Csgn`, `CongruentMod`, and the `ConstGlaisher`
 * constant — the Carlson symmetric elliptic integrals in carlson.ts: `CarlsonRF`,
 * `CarlsonRC`, `CarlsonRD`, `CarlsonRJ`, `CarlsonRG` — and, in elliptic.ts,
 * `IncompleteEllipticF`/`IncompleteEllipticE` plus an in-place precision fix for native
 * `EllipticE` at complex modulus; the modular heads in modular.ts: `ModularJ`,
 * `ModularLambda`, `EisensteinG`; the Fungrim-frontier heads `BesselJZero`,
 * `DigammaFunctionZero`, `MultiZetaValue`, `SloaneA`, `HypergeometricUStar` and
 * `HypergeometricU` (bessel-zeros.ts, digamma-zero.ts, multizeta.ts, sloane-a.ts,
 * hypergeometric-ustar.ts), plus `Hypergeometric0F1`, `Hypergeometric0F1Regularized`,
 * `Hypergeometric1F1Regularized`, `Hypergeometric2F1Regularized` and
 * `Hypergeometric3F2Regularized` in hypergeometric.ts; and, in matrix-exp.ts, `MatrixExp`.
 *
 * Also: interval and uncertainty arithmetic — `Interval` (extended in place; interval.ts),
 * `CenteredInterval` (centered-interval.ts) and `Around` (around.ts) — the transformers
 * `ComplexExpand`, `ExpToTrig`, `PowerExpand`, `FunctionExpand` and `FullSimplify` (each in
 * its own file), and `MatrixFunction` (matrix-function.ts, reusing `MatrixExp`).
 *
 * Also declares, each in its own file: `CubeRoot` (cube-root.ts); `IntegerPart` and
 * `FractionalPart` (integer-fractional-part.ts); `RealAbs` and `RealSign`
 * (real-abs-sign.ts); `UnitStep` (unit-step.ts); `Gudermannian` (gudermannian.ts); the
 * `Khinchin` constant (khinchin.ts); and `Hyperfactorial` (hyperfactorial.ts).
 * Also, in q-series.ts, the q-analogues `QPochhammer`, `QFactorial`, `QBinomial`;
 * and, in riemann-siegel.ts, `RiemannSiegelTheta`, `RiemannSiegelZ`, `RiemannZetaZero`.
 */
export function declareAnalytic(ce: ComputeEngine): void {
  registerNotation(ce, ANALYTIC_NOTATION);
  applyPatch(ce, lerchPhiPatch);

  // Gamma(s, z₀, z₁) and GammaRegularized(s, z₀, z₁): the generalized incomplete gamma,
  // whose z₀ = 0 case is the lower incomplete gamma. Native for one and two arguments.
  // The operand type follows each native definition — Gamma's second argument is optional,
  // GammaRegularized's is required — so that widening changes the arity and nothing else,
  // type errors included.
  for (const [head, secondRequired] of [
    ["Gamma", false],
    ["GammaRegularized", true],
  ] as const) {
    const z = "complex | infinity";
    widenSignatureKeepingNative(ce, head, `(${z}, (${z})${secondRequired ? "" : "?"}, (${z})?) -> number`);
    // compile builtin up to two operands: a third operand, or a complex or exact one native declines: a real call of up to two is native's
    wrapOperator(
      ce,
      [head, 2, 1],
      () => true,
      (native) => (ops, options) => evaluateIncompleteGamma(ce, head, native, ops, options),
      { compile: { upTo: 2 } },
    );
  }

  declareWidened(ce);
  declareInverseOutsideDomain(ce);

  // Minimize and the special functions lean on these; an engine declaring analytic alone has them too.
  applyNativeHeadPatches(ce);

  declareSpecialFunctions(ce);
  declareCarlson(ce);
  declareElliptic(ce);
  applyPatch(ce, valuesAtZero);
  declareModular(ce);
  declareDerivatives(ce);
  declareBesselJZero(ce);
  declareDigammaFunctionZero(ce);
  declareMultiZetaValue(ce);
  declareSloaneA(ce);
  declareHypergeometricUStar(ce);
  declareHypergeometricU(ce);
  declareHypergeometric(ce);
  declareMatrixExp(ce);
  declareTaggedArithmetic(ce);
  declareComplexExpand(ce);
  declareExpToTrig(ce);
  declarePowerExpand(ce);
  declareFunctionExpand(ce);
  declareFullSimplify(ce);
  declareMatrixFunction(ce);
  declareLambertW(ce);
  declareInverseErfc(ce);
  declareInverseGammaRegularized(ce);
  declareInverseBetaRegularized(ce);
  declareNorlundB(ce);
  declarePrimeZetaP(ce);
  declareExpIntegralE(ce);
  declareHypergeometricPFQ(ce);
  declareBellY(ce);
  declareCubeRoot(ce);
  declareSolveInverseHeads(ce);
  declareIntegerFractionalPart(ce);
  declareRealAbsSign(ce);
  declareUnitStep(ce);
  declareGudermannian(ce);
  declareKhinchin(ce);
  declareHyperfactorial(ce);
  declareKeiperLi(ce);
  declareQSeries(ce);
  declareRiemannSiegel(ce);
  declareIncompleteSymbolic(ce);
  declareGeneralizedSpecial(ce);
  declareConstantRounding(ce);
  declareTrigNormalisation(ce);
  declareElementarySpecialValues(ce);
  declareElementaryRemaining(ce);
  declareThreading113(ce);
  declareClosedForms113(ce);
  declarePrecision113(ce);
  declareLinearAlgebra113(ce);
  declareSpecialFunctionsRemaining(ce);
  declareSpecialValues(ce);
  declareDedekindEtaBig(ce);
  declareRefineAssuming(ce);
  declarePiecewise(ce);
  declarePiecewiseExpand(ce);
  declareSeriesCoefficient(ce);
  declareSeriesQBinomial(ce);
  declareSeriesJacobi(ce);
  declareSeriesInfinite(ce);
  declareSeriesSingular(ce);
  declareFunctionProperties(ce, restrictedFunctionRange);
  declareTransforms(ce);
  declareMeijerG(ce);
  declareMeijerGReduce(ce);
  declareHyperbolicExact(ce);
  declareComplexArguments(ce);
  declareBetaContinuation(ce);
  declareBesselBig(ce);
  declareSpecialBig(ce);
  declareSimplifyIdentities(ce);
  declareDobinski(ce);
  declareTrigPowerIntegrals(ce);
  declareHugeArguments(ce);
  declareInverseCompositions(ce);
  declareFourierTransform(ce);
  declareFourierSeries(ce);
  declareInequality(ce);
  declareFindInstance(ce);
  declareDifferenceRoot(ce);
  declareDifferentialRoot(ce);
  declareMellinTransform(ce);
  declareHankelTransform(ce);
  declareCaputoD(ce);
  declareTrigFactor(ce);
  declareDSolveValue(ce);
  declareJacobiElliptic(ce);
  declareEllipticTheta(ce);
  declareOptimize(ce);
  declareNMinMax(ce);
  declareNSum(ce);
  declareCorrectlyRoundedN(ce);
  declareSignals(ce);
  declareFloatInDoubleOut(ce);
  declareHyperbolicHalfPeriod(ce);
  declareComplexZeta(ce);
  declineHurwitzIndeterminate(ce);
  declareUnderflowGuard(ce);
  declineMachineAnswers(ce);
}
