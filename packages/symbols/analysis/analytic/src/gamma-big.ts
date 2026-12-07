import { BigDecimal } from "@notatio/engine";
import {
  bernoulliRational,
  bigAdd as badd,
  bigCx,
  type BigCx,
  bigDiv as bdiv,
  bigExp as bexp,
  bigLog as blog,
  bigMul as bmul,
  bigScale as bscale,
} from "@notatio/ce-patches";

// Γ, 1/Γ and ψ in BigDecimal, accurate to the working precision (`atDigits`): the argument is shifted
// up to Re w ≥ max(60, digits), where the asymptotic series (neglected term ~10^(−1.2·digits) at half
// as many terms as that) runs. `logGammaBig` in ce-patches stops at ~1e-31 whatever the precision,
// which a kernel summing terms that cancel by more than a few digits cannot afford.

/** The most recurrence steps to bring an argument up to the asymptotic range (a = −1e6 declines). */
const MAX_SHIFT = 10_000;

const bneg = (x: BigCx): BigCx => ({ re: x.re.neg(), im: x.im.neg() });
const bsub = (x: BigCx, y: BigCx): BigCx => badd(x, bneg(y));
const bint = (n: number): BigCx => bigCx(n);
export const isNonPosInt = (x: BigCx): boolean => x.im.isZero() && !x.re.isPositive() && x.re.isInteger();

const asymptoticFrom = (): number => Math.max(60, BigDecimal.precision);
const asymptoticTerms = (): number => Math.ceil(asymptoticFrom() / 2);

let digammaCoeffs: BigDecimal[] = [];
let digammaCoeffDigits = 0;

/** B₂ₖ/(2k) at the working precision. */
function digammaCoeff(k: number): BigDecimal {
  if (digammaCoeffDigits !== BigDecimal.precision) {
    digammaCoeffs = [];
    digammaCoeffDigits = BigDecimal.precision;
  }
  let c = digammaCoeffs[k];
  if (c === undefined) {
    const [num, den] = bernoulliRational(2 * k);
    c = new BigDecimal(num.toString()).div(new BigDecimal(den.toString())).div(2 * k);
    digammaCoeffs[k] = c;
  }
  return c;
}

/**
 * ψ(z) in BigDecimal: ψ(w) = ln w − 1/(2w) − Σ B₂ₖ/(2k w^{2k}) for Re w ≥ `asymptoticFrom()`, reached
 * from z by ψ(z) = ψ(z+n) − Σ_{k<n} 1/(z+k). Undefined at the poles and past `MAX_SHIFT`.
 */
export function digammaBig(z: BigCx): BigCx | undefined {
  if (isNonPosInt(z)) return undefined;
  const n = Math.max(0, Math.ceil(asymptoticFrom() - z.re.toNumber()));
  if (n > MAX_SHIFT) return undefined;
  let shift: BigCx = bint(0);
  for (let k = 0; k < n; k++) shift = badd(shift, bdiv(bint(1), badd(z, bint(k))));
  const terms = asymptoticTerms();
  const w = badd(z, bint(n));
  let r = bsub(blog(w), bdiv(bint(1), bscale(w, new BigDecimal(2))));
  const inv2 = bdiv(bint(1), bmul(w, w));
  let p = inv2;
  for (let k = 1; k <= terms; k++) {
    r = bsub(r, bscale(p, digammaCoeff(k)));
    p = bmul(p, inv2);
  }
  return bsub(r, shift);
}

/** The shift from z to Re w ≥ `asymptoticFrom()` as Π_{k<n}(z+k), and w = z + n. */
function shiftUp(z: BigCx): { product: BigCx; w: BigCx } | undefined {
  const n = Math.max(0, Math.ceil(asymptoticFrom() - z.re.toNumber()));
  if (n > MAX_SHIFT) return undefined;
  let product: BigCx = bint(1);
  for (let k = 0; k < n; k++) product = bmul(product, badd(z, bint(k)));
  return { product, w: badd(z, bint(n)) };
}

/** ln Γ(w) = (w−½) ln w − w + ½ ln 2π + Σ B₂ₖ/(2k(2k−1) w^{2k−1}), Re w ≥ `asymptoticFrom()`. */
function logGammaAsymptotic(w: BigCx): BigCx {
  let r = bsub(bmul(bsub(w, bigCx(0.5)), blog(w)), w);
  r = badd(r, bigCx(BigDecimal.PI.mul(2).ln().div(2)));
  const inv = bdiv(bint(1), w);
  const inv2 = bmul(inv, inv);
  const terms = asymptoticTerms();
  let p = inv;
  for (let k = 1; k <= terms; k++) {
    r = badd(r, bscale(p, digammaCoeff(k).div(2 * k - 1)));
    p = bmul(p, inv2);
  }
  return r;
}

/** Γ(z); undefined at the poles and past `MAX_SHIFT`. */
export function gammaBig(z: BigCx): BigCx | undefined {
  if (isNonPosInt(z)) return undefined;
  const s = shiftUp(z);
  return s === undefined ? undefined : bdiv(bexp(logGammaAsymptotic(s.w)), s.product);
}

/** 1/Γ(z), entire: zero at the non-positive integers (the shift product holds the factor 0). */
export function invGammaBig(z: BigCx): BigCx | undefined {
  const s = shiftUp(z);
  return s === undefined ? undefined : bmul(s.product, bexp(bneg(logGammaAsymptotic(s.w))));
}
