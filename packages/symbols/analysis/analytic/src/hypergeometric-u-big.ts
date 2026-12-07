import { BigDecimal } from "@notatio/engine";
import { digammaBig, gammaBig, invGammaBig as invGamma, isNonPosInt } from "./gamma-big.ts";
import {
  atDigits,
  bigAdd as badd,
  bigCx,
  type BigCx,
  bigDiv as bdiv,
  bigLog as blog,
  bigMul as bmul,
  bigPow as bpow,
  bigScale as bscale,
  type Cx,
  exactDouble,
  MIN_NORMAL,
} from "@notatio/ce-patches";

// U(a, b, z) in BigDecimal, for the arguments where the double kernel (hypergeometric-ustar.ts)
// cannot answer: b an integer (the connection formula divides by a pole), b near one or z large
// (its two terms cancel by ~1/|b − n| and e^|z|), or a 1/Γ below the double range.
//
// Non-integer b: Kummer's connection formula (A&S 13.1.3) carried with enough digits for the
// cancellation. Integer b = n + 1 ≥ 1: the logarithmic series (DLMF 13.2.9),
//
//   U(a,n+1,z) = (−1)^{n+1}/(n! Γ(a−n)) Σ_{k≥0} (a)_k/((n+1)_k k!) z^k [ln z + ψ(a+k) − ψ(1+k) − ψ(n+k+1)]
//              + 1/Γ(a) Σ_{k=1}^{n} (k−1)! (1−a+k)_{n−k}/(n−k)! z^{−k},
//
// and b ≤ 0 goes through U(a,b,z) = z^{1−b} U(a−b+1, 2−b, z) (DLMF 13.2.12). A non-positive
// integer a makes U a polynomial, U(−m,b,z) = (−1)^m (b)_m M(−m,b,z) (DLMF 13.2.7).

/** Working digits tried in turn: the first whose rounding noise is below `TARGET` answers. */
const WORKING_DIGITS = [50, 120, 300] as const;

/** Largest relative rounding noise accepted, a margin under a double's 1e-16. */
const TARGET = 1e-18;

/** Series terms allowed at the first working precision, scaled down for the higher ones (a term costs
 * more in proportion to the digits). Past ~600 the cancellation e^|z| alone would need more digits than
 * the ladder reaches, so the kernel declines. */
const MAX_TERMS_AT_50 = 4000;

const bneg = (x: BigCx): BigCx => ({ re: x.re.neg(), im: x.im.neg() });
const bsub = (x: BigCx, y: BigCx): BigCx => badd(x, bneg(y));
const bmag = (x: BigCx): number => Math.hypot(x.re.toNumber(), x.im.toNumber());
const bint = (n: number): BigCx => bigCx(n);

const exactCx = (z: Cx): BigCx => bigCx(exactDouble(z.re), exactDouble(z.im));

/** A sum with the magnitude its rounding noise scales with (Σ|term|, as a double). */
interface Summed {
  readonly value: BigCx;
  readonly magnitude: number;
}

/**
 * The worst amplification of a derived argument's rounding in this attempt: x at distance δ from a
 * non-positive integer carries ~10^-digits (1+|x|) of rounding, which Γ(x), 1/Γ(x) or an M denominator
 * turns into 1/δ relative error (b = −1e-12 gives Γ(b−1) good to 38 of 50 digits). An exact integer
 * is a true zero of 1/Γ and has none. Reset by `attempt`.
 */
let amplification = 1;

function track(x: BigCx): void {
  if (x.re.isPositive() || isNonPosInt(x)) return;
  const delta = Math.hypot(x.re.sub(x.re.round()).abs().toNumber(), x.im.toNumber());
  amplification = Math.max(amplification, (1 + bmag(x)) / delta);
}

/**
 * M(a,b,z) by its series, stopped once a term is below the working precision at an index past which
 * every term ratio is at most 1/2 (|a+m| ≤ 3m/2 and |b+m| ≥ m/2 for m ≥ 2·max(|a|,|b|), and
 * 3|z|/(m+1) ≤ 1/2 for m + 1 ≥ 6|z|), so the tail is bounded by the last term. Stops early at an
 * exact 0 (a non-positive integer a). `undefined` if the term budget runs out or b + m hits 0.
 */
function kummerM(a: BigCx, b: BigCx, z: BigCx, termCap: number): Summed | undefined {
  const start = Math.ceil(Math.max(2 * bmag(a), 2 * bmag(b), 6 * bmag(z))) + 1;
  if (start > termCap) return undefined;
  const tol = new BigDecimal(10).pow(-(BigDecimal.precision - 2)).toNumber();
  let term: BigCx = bint(1);
  let sum: BigCx = bint(1);
  let magnitude = 1;
  for (let m = 0; m < termCap; m++) {
    const den = bmul(badd(b, bint(m)), bint(m + 1));
    if (den.re.isZero() && den.im.isZero()) return undefined;
    term = bdiv(bmul(bmul(term, badd(a, bint(m))), z), den);
    if (term.re.isZero() && term.im.isZero()) return { value: sum, magnitude };
    sum = badd(sum, term);
    const size = bmag(term);
    magnitude += size;
    if (m >= start && size < tol * bmag(sum)) return { value: sum, magnitude };
  }
  return undefined;
}

/** Kummer's connection formula (A&S 13.1.3); b is not an integer. */
function connection(a: BigCx, b: BigCx, z: BigCx, termCap: number): Summed | undefined {
  const aMinusB1 = badd(bsub(a, b), bint(1));
  const oneMinusB = bsub(bint(1), b);
  const m1 = kummerM(a, b, z, termCap);
  const m2 = kummerM(aMinusB1, badd(bint(2), bneg(b)), z, termCap);
  if (m1 === undefined || m2 === undefined) return undefined;
  for (const x of [oneMinusB, bneg(oneMinusB), aMinusB1, badd(bint(2), bneg(b))]) track(x);
  const g1 = gammaBig(oneMinusB);
  const g2 = gammaBig(bneg(oneMinusB));
  const r1 = invGamma(aMinusB1);
  const r2 = invGamma(a);
  if (g1 === undefined || g2 === undefined || r1 === undefined || r2 === undefined) return undefined;
  const coeff1 = bmul(g1, r1);
  const coeff2 = bmul(bmul(g2, r2), bpow(z, oneMinusB));
  const t1 = bmul(coeff1, m1.value);
  const t2 = bmul(coeff2, m2.value);
  return { value: badd(t1, t2), magnitude: bmag(coeff1) * m1.magnitude + bmag(coeff2) * m2.magnitude };
}

/** The logarithmic series (DLMF 13.2.9) for b = n + 1, n ≥ 0; a is not a non-positive integer. */
function logCase(a: BigCx, n: number, z: BigCx, termCap: number): Summed | undefined {
  let value: BigCx = bint(0);
  let magnitude = 0;
  // 1/Γ(a−n) = 0 when a is an integer ≤ n: the whole logarithmic series drops out.
  track(badd(a, bint(-n)));
  const invGammaAN = invGamma(badd(a, bint(-n)));
  if (invGammaAN === undefined) return undefined;
  if (!(invGammaAN.re.isZero() && invGammaAN.im.isZero())) {
    const start = Math.ceil(Math.max(bmag(a), 4 * bmag(z))) + 1;
    if (start > termCap) return undefined;
    const psiA = digammaBig(a);
    const psiOne = digammaBig(bint(1));
    const psiN1 = digammaBig(bint(n + 1));
    if (psiA === undefined || psiOne === undefined || psiN1 === undefined) return undefined;
    const lnZ = blog(z);
    const tol = new BigDecimal(10).pow(-(BigDecimal.precision - 2)).toNumber();
    // ψ(a+k) − ψ(1+k) − ψ(n+k+1), stepped by 1/(a+k) − 1/(1+k) − 1/(n+k+1).
    let bracket = bsub(bsub(badd(lnZ, psiA), psiOne), psiN1);
    let term: BigCx = bint(1);
    let sum: BigCx = bmul(term, bracket);
    let sumMagnitude = bmag(sum);
    let converged = false;
    for (let k = 0; k < termCap; k++) {
      const ak = badd(a, bint(k));
      term = bdiv(bmul(bmul(term, ak), z), bmul(bint(n + 1 + k), bint(k + 1)));
      bracket = bsub(
        bsub(badd(bracket, bdiv(bint(1), ak)), bdiv(bint(1), bint(k + 1))),
        bdiv(bint(1), bint(n + k + 1)),
      );
      const contribution = bmul(term, bracket);
      sum = badd(sum, contribution);
      const size = bmag(contribution);
      sumMagnitude += size;
      // Past `start` the term ratio is ≤ 1/2 and the bracket grows by under 3 a step, so the tail is
      // under |term|·(|bracket| + 6).
      if (k >= start && bmag(term) * (bmag(bracket) + 6) < tol * bmag(sum)) {
        converged = true;
        break;
      }
    }
    if (!converged) return undefined;
    let factorial = 1n;
    for (let i = 2n; i <= BigInt(n); i++) factorial *= i;
    const coeff = bdiv(invGammaAN, bigCx(new BigDecimal(factorial.toString())));
    const signed = n % 2 === 0 ? bneg(coeff) : coeff; // (−1)^{n+1}
    value = bmul(signed, sum);
    magnitude = bmag(coeff) * sumMagnitude;
  }
  // 1/Γ(a) Σ_{k=1}^{n} (k−1)! (1−a+k)_{n−k}/(n−k)! z^{−k}
  const finite = invGamma(a);
  if (finite === undefined) return undefined;
  let finiteSum: BigCx = bint(0);
  let finiteMagnitude = 0;
  const zInv = bdiv(bint(1), z);
  let zPow: BigCx = bint(1);
  for (let k = 1; k <= n; k++) {
    zPow = bmul(zPow, zInv);
    let coefficient: BigCx = bint(1);
    for (let i = 1; i < k; i++) coefficient = bscale(coefficient, new BigDecimal(i));
    for (let j = 0; j < n - k; j++) coefficient = bmul(coefficient, badd(bsub(bint(1), a), bint(k + j)));
    for (let i = 2; i <= n - k; i++) coefficient = bdiv(coefficient, bint(i));
    const term = bmul(coefficient, zPow);
    finiteSum = badd(finiteSum, term);
    finiteMagnitude += bmag(term);
  }
  value = badd(value, bmul(finite, finiteSum));
  magnitude += bmag(finite) * finiteMagnitude;
  return { value, magnitude };
}

/** U(−m, b, z) = (−1)^m (b)_m M(−m, b, z), b a positive integer (DLMF 13.2.7). */
function polynomialCase(m: number, b: BigCx, z: BigCx, termCap: number): Summed | undefined {
  const series = kummerM(bint(-m), b, z, termCap);
  if (series === undefined) return undefined;
  let pochhammer: BigCx = bint(1);
  for (let i = 0; i < m; i++) pochhammer = bmul(pochhammer, badd(b, bint(i)));
  const signed = m % 2 === 0 ? pochhammer : bneg(pochhammer);
  return { value: bmul(signed, series.value), magnitude: bmag(pochhammer) * series.magnitude };
}

/**
 * One try at the working precision. Integer b is reduced to b ≥ 1 (the factor z^{1−b} when b ≤ 0),
 * then a non-positive integer a is a polynomial and any other a takes the logarithmic series.
 */
function attempt(a: Cx, b: Cx, z: Cx, termCap: number): Summed | undefined {
  amplification = 1;
  const bz = exactCx(z);
  if (!(b.im === 0 && Number.isInteger(b.re))) return connection(exactCx(a), exactCx(b), bz, termCap);
  let order = b.re;
  let ba = exactCx(a);
  let prefactor: BigCx | undefined;
  if (order <= 0) {
    // U(a,b,z) = z^{1−b} U(a−b+1, 2−b, z)
    prefactor = bpow(bz, bint(1 - order));
    ba = badd(ba, bint(1 - order));
    order = 2 - order;
  }
  const n = order - 1;
  const aIsNonPosInt = isNonPosInt(ba);
  if (aIsNonPosInt && -ba.re.toNumber() > termCap) return undefined;
  const inner = aIsNonPosInt
    ? polynomialCase(-ba.re.toNumber(), bint(order), bz, termCap)
    : logCase(ba, n, bz, termCap);
  if (inner === undefined || prefactor === undefined) return inner;
  return { value: bmul(prefactor, inner.value), magnitude: bmag(prefactor) * inner.magnitude };
}

/**
 * U(a, b, z) to a double, or `undefined` (the call stays symbolic) when the series budget runs out
 * or the rounding noise exceeds `TARGET` even at the last working precision. Never called at z = 0.
 */
export function tricomiUBig(a: Cx, b: Cx, z: Cx): Cx | undefined {
  for (const digits of WORKING_DIGITS) {
    const termCap = Math.floor((MAX_TERMS_AT_50 * 50) / digits);
    const result = atDigits(digits, () => {
      const r = attempt(a, b, z, termCap);
      if (r === undefined) return undefined;
      const size = bmag(r.value);
      if (!Number.isFinite(r.magnitude) || !Number.isFinite(size)) return undefined;
      const noise = new BigDecimal(10).pow(-(digits - 4)).toNumber() * r.magnitude * amplification;
      return { re: r.value.re.toNumber(), im: r.value.im.toNumber(), trusted: noise <= TARGET * size };
    });
    if (result === undefined) continue;
    if (!result.trusted) continue;
    const tiny = Math.max(Math.abs(result.re), Math.abs(result.im));
    // A nonzero value past the double range would round to 0 or a subnormal.
    if (tiny < MIN_NORMAL && tiny !== 0) return undefined;
    return { re: result.re, im: result.im };
  }
  return undefined;
}
