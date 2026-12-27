import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import {
  type EvalOptions,
  isFiniteNum,
  isRealInt,
  numberResult,
  underflows,
  wantsNumber,
  add,
  cexp,
  cpow,
  cx,
  type Cx,
  div,
  mul,
  scale,
  sub,
  logGamma,
} from "@notatio/ce-patches";
import { invGammaUnderflows } from "./hypergeometric.ts";
import { tricomiUBig } from "./hypergeometric-u-big.ts";
import { exactTricomiU } from "./hypergeometric-u-exact.ts";

// HypergeometricUStar(a, b, z) — Fungrim's regularized Tricomi confluent
// hypergeometric function, U*(a, b, z) = z^a U(a, b, z) (fungrim:c8fcc7 is exactly
// this equation). compute-engine 0.128 declares `HypergeometricU` but does not
// evaluate it numerically (probed: `HypergeometricU(1,2,3).N()` stays symbolic), so
// U itself is supplied here via Kummer's connection formula (Abramowitz & Stegun
// 13.1.3, Kummer's M is the pure-series confluent hypergeometric ₁F₁):
//
//   U(a,b,z) = Γ(1−b)/Γ(a−b+1) · M(a,b,z) + Γ(b−1)/Γ(a) · z^{1−b} · M(a−b+1,2−b,z)
//
// M(a,b,z) = Σ_{m≥0} (a)_m/(b)_m · zᵐ/m! is entire and computed directly by its term
// ratio. The two Γ(1−b), Γ(b−1) factors blow up at integer b, and the two terms cancel near
// one and at a large z; those arguments go to hypergeometric-u-big.ts (DLMF 13.2.9 at an
// integer b, the connection formula with guard digits elsewhere).
//
// z^{1−b} and the closing z^a both take the principal branch (`cpow`), matching the
// convention Fungrim's own guards use (`part-cmp z re gt 0` on most of the identities
// that cite this head).

const MAX_TERMS = 400;
/** Rounding noise per unit of term magnitude, with room for the Γ factors' own error. */
const UNIT_ROUNDOFF = 4e-15;
/**
 * Largest relative error an argument near a pole of Γ may put into the answer: an argument at distance
 * δ from a non-positive integer carries ~ε(1+|x|) of rounding, which Γ (or 1/Γ, or the M denominator)
 * amplifies by 1/δ. The term-magnitude noise bound cannot see it
 * (a − b + 1 = 1e-12 computed from a = −2, b = −0.999999999999 is good to 4 digits).
 */
const MAX_POLE_CONDITION = 2e-15;
/** One double rounding per multiplication of the term recurrence. */
const STEP_ROUNDOFF = 2.3e-16;
/**
 * Worst relative rounding noise the double connection formula answers with. Its two terms are each
 * ~e^z/|b − n| against a U of order z^(−a), so near an integer b or at a large z they cancel
 * (measured against mpmath: relative error 1e-6 at b = 1.001, z = 8); past this bound the
 * arguments go to the BigDecimal kernel.
 */
const MAX_RELATIVE_ERROR = 1e-14;

interface Summed {
  readonly value: Cx;
  /** Σ|term|, the magnitude the roundoff scales with (cancellation in an alternating series). */
  readonly magnitude: number;
  /** Σ (m+1)|term m|: the weight of the roundings the running product accumulates. */
  readonly accumulated: number;
}

/** M(a,b,z), Kummer's confluent hypergeometric ₁F₁ — entire, by direct series. */
function kummerM(a: Cx, b: Cx, z: Cx): Summed {
  let term = cx(1, 0);
  let sum = cx(1, 0);
  let magnitude = 1;
  let accumulated = 0;
  for (let m = 0; m < MAX_TERMS; m++) {
    // t_{m+1} = t_m · (a+m)(z) / ((b+m)(m+1))
    const num = mul(add(a, cx(m)), z);
    const den = mul(add(b, cx(m)), cx(m + 1));
    term = div(mul(term, num), den);
    sum = add(sum, term);
    magnitude += Math.hypot(term.re, term.im);
    accumulated += (m + 1) * Math.hypot(term.re, term.im); // term m carries ~m roundings of the running product
    if (Math.hypot(term.re, term.im) < 1e-17 * (1 + Math.hypot(sum.re, sum.im)))
      return { value: sum, magnitude, accumulated };
  }
  return { value: sum, magnitude: Infinity, accumulated: Infinity }; // not converged in `MAX_TERMS`: the caller declines
}

const cGamma = (z: Cx): Cx => cexp(logGamma(z));

/** Is z a non-positive integer — a pole of Γ, and so a zero of 1/Γ? */
const isNonPositiveInt = (z: Cx): boolean => z.im === 0 && z.re <= 0 && Number.isInteger(z.re);

/**
 * 1/Γ(z), entire (zero at the non-positive integers rather than the NaN a naive
 * `1/Γ(z)` gets from `logGamma`'s pole there). `a − b + 1` lands on one of these
 * zeros whenever a and b differ by a non-negative integer, which is not an edge
 * case Fungrim's own identities avoid (e.g. a = ½, b = 3/2 ⇒ a − b + 1 = 0).
 */
const invGamma = (z: Cx): Cx => (isNonPositiveInt(z) ? cx(0) : cexp(scale(logGamma(z), -1)));

const norm = (z: Cx): number => Math.hypot(z.re, z.im);

/** How much a rounded argument is amplified at a Γ pole: ε(1+|x|)/δ, δ the distance to the nearest
 * non-positive integer (zero at one exactly — an exact zero of 1/Γ — and for Re x > 0, where there is none). */
function poleCondition(x: Cx): number {
  if (x.re > 0 || isNonPositiveInt(x)) return 0;
  const delta = Math.hypot(x.re - Math.round(x.re), x.im);
  return (2.2e-16 * (1 + norm(x))) / delta;
}

/** U(a,b,z), Tricomi's confluent hypergeometric — undefined only where the BigDecimal kernel declines too.
 * A real U (real a, b and z > 0) has no imaginary part. */
function tricomiU(a: Cx, b: Cx, z: Cx): Cx | undefined {
  const r = tricomiUDouble(a, b, z) ?? tricomiUBig(a, b, z);
  if (r === undefined) return undefined;
  const real = a.im === 0 && b.im === 0 && z.im === 0 && z.re > 0;
  return real ? cx(r.re, 0) : r;
}

/** The double connection formula, or `undefined` at an integer b, a 1/Γ that underflows, or where
 * the two terms cancel past `MAX_RELATIVE_ERROR`. */
function tricomiUDouble(a: Cx, b: Cx, z: Cx): Cx | undefined {
  if (b.im === 0 && Number.isInteger(b.re)) return undefined;
  const aMinusB1 = add(sub(a, b), cx(1)); // a − b + 1, the second M's first argument
  // A 1/Γ that underflows drops its term from the sum, and the noise bound below cannot see it.
  if (invGammaUnderflows(a) || invGammaUnderflows(aMinusB1)) return undefined;
  const oneMinusB = sub(cx(1), b);
  const twoMinusB = sub(cx(2), b);
  const bMinusOne = sub(b, cx(1));
  if ([a, b, oneMinusB, twoMinusB, bMinusOne, aMinusB1].some((x) => poleCondition(x) > MAX_POLE_CONDITION))
    return undefined;
  const coeff1 = mul(cGamma(oneMinusB), invGamma(aMinusB1));
  const m1 = kummerM(a, b, z);
  const zTo1MinusB = cpow(z, sub(cx(1), b));
  const m2 = kummerM(aMinusB1, twoMinusB, z); // M(a-b+1, 2-b, z)
  const coeff2 = mul(mul(cGamma(bMinusOne), invGamma(a)), zTo1MinusB);
  const value = add(mul(coeff1, m1.value), mul(coeff2, m2.value));
  const noise =
    UNIT_ROUNDOFF * (norm(coeff1) * m1.magnitude + norm(coeff2) * m2.magnitude) +
    STEP_ROUNDOFF * (norm(coeff1) * m1.accumulated + norm(coeff2) * m2.accumulated);
  if (!(noise <= MAX_RELATIVE_ERROR * norm(value))) return undefined;
  return value;
}

/** U*(a,b,z) = z^a U(a,b,z), Fungrim's `HypergeometricUStar`. */
export function hypergeometricUStar(a: Cx, b: Cx, z: Cx): Cx | undefined {
  const u = tricomiU(a, b, z);
  if (u === undefined) return undefined;
  // |z^a| = exp(Re a · ln|z| − Im a · arg z); past the double range cpow flushes to 0 (a = 100,
  // z = 1e-8 + 1e-8i is 1e-800) and the product would answer 0.
  const logMagnitude = a.re * Math.log(norm(z)) - a.im * Math.atan2(z.im, z.re) + Math.log(norm(u));
  if (underflows(logMagnitude)) return undefined;
  return mul(cpow(z, a), u);
}

const toCx = (x: Expression): Cx => cx(x.re, x.im);

export function declareHypergeometricUStar(ce: ComputeEngine): void {
  ce.declare("HypergeometricUStar", {
    signature: "(number, number, number) -> number",
    evaluate: (ops: readonly Expression[], options: EvalOptions) => {
      const [a, b, z] = ops;
      if (a === undefined || b === undefined || z === undefined) return undefined;
      if (!isFiniteNum(a) || !isFiniteNum(b) || !isFiniteNum(z)) return undefined;
      if (z.re === 0 && z.im === 0) return undefined; // pole/branch point, Fungrim guards z ≠ 0
      if (!wantsNumber(ops, options)) return undefined;
      const r = hypergeometricUStar(toCx(a), toCx(b), toCx(z));
      if (r === undefined) return undefined;
      return numberResult(ce, r);
    },
  });
}

// HypergeometricU(a, b, z) — Tricomi's confluent hypergeometric itself, U*'s z^{-a} factor
// undone. compute-engine 0.128 references the head only inside `identities.ts` (the rewrite
// rule fungrim:c8fcc7 that relates it to `HypergeometricUStar`) but never actually declares it
// as an operator — `ce.lookupDefinition("HypergeometricU")` is `undefined`, so there is nothing
// to widen with `wrapOperator`; it is declared outright here, the same way `HypergeometricUStar`
// above is, reusing `tricomiU` directly rather than dividing `HypergeometricUStar` by z^a (which
// would reintroduce the branch-cut/pole bookkeeping `tricomiU` already does correctly).
export function declareHypergeometricU(ce: ComputeEngine): void {
  ce.declare("HypergeometricU", {
    signature: "(broadcastable<number>, broadcastable<number>, broadcastable<number>) -> number",
    evaluate: (ops: readonly Expression[], options: EvalOptions) => {
      const [a, b, z] = ops;
      if (a === undefined || b === undefined || z === undefined) return undefined;
      if (!isFiniteNum(a) || !isFiniteNum(b) || !isFiniteNum(z)) return undefined;
      if (z.re === 0 && z.im === 0) return undefined; // pole/branch point
      if (!wantsNumber(ops, options)) {
        // Exact integers where U is a finite sum answer exactly (Wolfram's U(1, 2, 3) = 1/3).
        if (![a, b, z].every((x) => isRealInt(x) && Number.isSafeInteger(x.re))) return undefined;
        const exact = exactTricomiU(BigInt(a.re), BigInt(b.re), BigInt(z.re));
        if (exact === undefined) return undefined;
        const [num, den] = exact;
        const int = (v: bigint): unknown => (Number.isSafeInteger(Number(v)) ? Number(v) : { num: v.toString() });
        return ce.box(
          (den === 1n ? int(num) : ["Rational", int(num), int(den)]) as Parameters<ComputeEngine["box"]>[0],
        );
      }
      const r = tricomiU(toCx(a), toCx(b), toCx(z));
      if (r === undefined) return undefined;
      return numberResult(ce, r);
    },
  });
}
