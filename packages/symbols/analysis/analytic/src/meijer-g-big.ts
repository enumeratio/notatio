import { BigDecimal } from "@cortex-js/compute-engine";
import type { Cx } from "@notatio/ce-patches";
import {
  bigAdd as badd,
  atDigits,
  bigCx,
  type BigCx,
  bigDiv as bdiv,
  bigMul as bmul,
  bigPow as bpow,
  MIN_NORMAL,
} from "@notatio/ce-patches";
import { gammaBig as gammaAt } from "./gamma-big.ts";

// The BigDecimal twin of meijer-g.ts's `meijerGSeries` — same DLMF 16.17.2 sum, same term
// structure, run at extended precision so a second cancellation this package's double kernels
// don't otherwise reach for gets covered too: the *outer* sum over poles b_h. Even with an
// exact Γ-prefactor, each h-term is only as accurate as a double lets it be
// multiplied out to, and the terms can be much larger than their sum — MeijerG({{},{}},
// {{0,1/2},{}}, 1.3) sums 8.758… and −8.577… to 0.181…, a ~48× cancellation that alone costs
// double about 1.7 digits, still short of a few ulps. Running the whole sum — Γ-prefactors,
// z^{b_h}, the pFq series, and the h-sum itself — in BigDecimal with guard digits fixes both
// cancellations (this one and the recurrence's, since Γ is carried to the working precision) in one pass;
// only the final total rounds back to a double.

/** Digits carried past a double's ~16-17, covering the outer sum's cancellation (and pFq's,
 * for the rare term that overshoots the final answer). Generous: this runs once per MeijerG
 * evaluation, not in a hot per-term loop. */
const DIGITS = 50;

// p = q makes the inner pFq exactly one upper parameter short of a lower one (DLMF 16.17.2:
// upper has p entries, lower has q−1), so its terms decay like |z|ᵏ for any parameters — near
// the unit circle that needs many terms to clear 40 digits (`z = 0.9` wants ~900). Generous
// since this only runs once per MeijerG evaluation, not per term of an outer loop.
const MAX_TERMS = 20_000;

const bneg = (x: BigCx): BigCx => ({ re: x.re.neg(), im: x.im.neg() });
const bmag = (x: BigCx): number => Math.hypot(x.re.toNumber(), x.im.toNumber());

/** Γ(z) in BigDecimal, `undefined` at the poles (matching `gammaC` in meijer-g.ts) and past the shift `gammaAt` allows. */
const gammaBig = (z: BigCx, _digits: number): BigCx | undefined => gammaAt(z);

/**
 * pFq(upper; lower; z) in BigDecimal — the same series as `pfqSeries` (hypergeometric.ts),
 * stopped once a term is provably below the working precision rather than a fixed `1e-16`.
 */
function pfqSeriesBig(upper: readonly BigCx[], lower: readonly BigCx[], z: BigCx): BigCx | undefined {
  const tol = 10 ** -(BigDecimal.precision - 2);
  let term: BigCx = bigCx(1);
  let sum: BigCx = bigCx(1);
  for (let k = 0; k < MAX_TERMS; k++) {
    if (term.re.isZero() && term.im.isZero()) return sum; // terminated (a polynomial case)
    let num = z;
    for (const a of upper) num = bmul(num, badd(a, bigCx(k)));
    let den: BigCx = bigCx(k + 1);
    let denPole = false;
    for (const b of lower) {
      const bk = badd(b, bigCx(k));
      if (bk.re.isZero() && bk.im.isZero()) {
        denPole = true;
        break;
      }
      den = bmul(den, bk);
    }
    if (denPole) {
      if (num.re.isZero() && num.im.isZero()) return sum; // 0/0 is 0
      return undefined; // a genuine pole
    }
    term = bdiv(bmul(term, num), den);
    sum = badd(sum, term);
    if (bmag(term) < tol * (1 + bmag(sum))) return sum;
  }
  return undefined; // did not converge inside the term budget
}

/**
 * `meijerGSeries` (meijer-g.ts), in BigDecimal at `DIGITS` significant digits — every Γ,
 * z^{b_h}, pFq term and the final h-sum computed with guard digits, rounded to a double only
 * at the very end. Same declines as the double version (non-simple poles, non-convergence);
 * the caller (`meijer-g.ts`) has already run the cheap domain checks (m ≥ 1, p ≤ q, pairwise
 * non-congruent bₕ) before calling this, so this only needs to decline on a Γ pole or a pFq
 * that doesn't converge.
 */
export function meijerGSeriesBig(a: readonly Cx[], b: readonly Cx[], m: number, n: number, z: Cx): Cx | undefined {
  return atDigits(DIGITS, () => {
    const sum = poleSum(
      a.map((c) => bigCx(c.re, c.im)),
      b.map((c) => bigCx(c.re, c.im)),
      m,
      n,
      z,
    );
    return sum === undefined ? undefined : toDouble(sum.total);
  });
}

/** A nonzero total past the double range would round to 0 (or a subnormal): decline. */
function toDouble(total: BigCx): Cx | undefined {
  const re = total.re.toNumber();
  const im = total.im.toNumber();
  if (Math.max(Math.abs(re), Math.abs(im)) < MIN_NORMAL && !(total.re.isZero() && total.im.isZero())) return undefined;
  return { re, im };
}

interface PoleSum {
  readonly total: BigCx;
  /** Σ|h-term|: what the rounding noise of the h-sum scales with. */
  readonly magnitude: number;
}

/** The DLMF 16.17.2 sum over the poles b_h at the working precision, parameters already BigDecimal. */
function poleSum(ba: readonly BigCx[], bb: readonly BigCx[], m: number, n: number, z: Cx): PoleSum | undefined {
  const p = ba.length;
  const q = bb.length;
  const sign = (p - m - n) % 2 === 0 ? 1 : -1;
  const bz = bigCx(z.re, z.im);
  let total: BigCx = bigCx(0);
  let magnitude = 0;
  for (let h = 0; h < m; h++) {
    const bh = bb[h];
    let pref: BigCx = bigCx(1);
    for (let j = 0; j < m; j++) {
      if (j === h) continue;
      const g = gammaBig(badd(bb[j], bneg(bh)), DIGITS);
      if (g === undefined) return undefined;
      pref = bmul(pref, g);
    }
    for (let j = 0; j < n; j++) {
      const arg = badd(bigCx(1), badd(bh, bneg(ba[j])));
      const g = gammaBig(arg, DIGITS);
      if (g === undefined) return undefined;
      pref = bmul(pref, g);
    }
    for (let j = m; j < q; j++) {
      const arg = badd(bigCx(1), badd(bh, bneg(bb[j])));
      const g = gammaBig(arg, DIGITS);
      if (g === undefined) return undefined;
      pref = bdiv(pref, g);
    }
    for (let j = n; j < p; j++) {
      const arg = badd(ba[j], bneg(bh));
      const g = gammaBig(arg, DIGITS);
      if (g === undefined) return undefined;
      pref = bdiv(pref, g);
    }
    const upper = ba.map((aj) => badd(bigCx(1), badd(bh, bneg(aj))));
    const lower = bb.filter((_, j) => j !== h).map((bj) => badd(bigCx(1), badd(bh, bneg(bj))));
    const argZ = sign > 0 ? bz : bneg(bz);
    const series = pfqSeriesBig(upper, lower, argZ);
    if (series === undefined) return undefined;
    const zPow = z.re === 0 && z.im === 0 && bh.re.isZero() && bh.im.isZero() ? bigCx(1) : bpow(bz, bh);
    const term = bmul(bmul(pref, zPow), series);
    total = badd(total, term);
    magnitude += bmag(term);
  }
  return { total, magnitude };
}

// The log case: lower parameters that differ by an integer put two poles of Γ(b_j − s) on top of each
// other, and a Γ(b_j − b_h) in the sum above becomes a pole; the terms of the colliding poles blow up
// and cancel, leaving the logarithmic series of DLMF 16.17.2's degenerate form. G is analytic in its
// parameters, so the limit is the value: each parameter of a colliding cluster moves by t·s·δ (t = 0, 1, …
// within the cluster, s = ±1), the generic sum above runs for both signs, and their mean cancels the
// O(δ) term, leaving O(δ²). A second δ/2 pair measures that remainder, and the noise from the 1/δ^{k−1}
// cancellation is bounded from the terms' sizes; either past its limit and the call declines.

/** The parameter shift δ. Truncation is ~δ² times G″/G, rounding ~10^-`LOG_CASE_DIGITS`·δ^{1−k}. */
const LOG_CASE_SHIFT = 1e-13;

/** Working digits for the log case: δ^{-2} at the largest cluster still leaves 60 − 26 digits. */
const LOG_CASE_DIGITS = 60;

/** Most parameters in one colliding cluster (the cancellation grows by 1/δ per extra member). */
const MAX_CLUSTER = 3;

/** Largest relative gap between the δ and δ/2 means (≈ 3/4 of the δ remainder), and the rounding noise. */
const LOG_CASE_TOLERANCE = 1e-19;

/**
 * `meijerGSeriesBig` for lower parameters that differ by an integer. `clusters` are the index sets of the
 * lower parameters that collide (each of two or more). `undefined` when a cluster is too large, an
 * upper parameter pinches the contour (a_j − b_h a positive integer, j ≤ n) or zeroes a 1/Γ
 * (a_j − b_h a non-positive integer, j > n), or the accuracy checks fail.
 */
export function meijerGLogCaseBig(
  a: readonly Cx[],
  b: readonly Cx[],
  m: number,
  n: number,
  z: Cx,
  clusters: readonly (readonly number[])[],
): Cx | undefined {
  if (clusters.some((c) => c.length > MAX_CLUSTER)) return undefined;
  for (let h = 0; h < m; h++) {
    for (let j = 0; j < a.length; j++) {
      const d = new BigDecimal(a[j].re).sub(new BigDecimal(b[h].re));
      if (a[j].im !== b[h].im || !d.isInteger()) continue;
      if (j < n ? d.toNumber() >= 1 : d.toNumber() <= 0) return undefined;
    }
  }
  return atDigits(LOG_CASE_DIGITS, () => {
    const ba = a.map((c) => bigCx(c.re, c.im));
    const mean = (delta: number): { value: BigCx; magnitude: number } | undefined => {
      let sumValue: BigCx = bigCx(0);
      let magnitude = 0;
      for (const sgn of [1, -1]) {
        const bb = b.map((c) => bigCx(c.re, c.im));
        for (const cluster of clusters)
          cluster.forEach((index, t) => {
            bb[index] = badd(bb[index], bigCx(new BigDecimal(sgn * t).mul(new BigDecimal(delta))));
          });
        const s = poleSum(ba, bb, m, n, z);
        if (s === undefined) return undefined;
        sumValue = badd(sumValue, s.total);
        magnitude += s.magnitude;
      }
      return { value: bigCx(sumValue.re.div(2), sumValue.im.div(2)), magnitude };
    };
    const coarse = mean(LOG_CASE_SHIFT);
    const fine = mean(LOG_CASE_SHIFT / 2);
    if (coarse === undefined || fine === undefined) return undefined;
    const size = bmag(fine.value);
    const gap = bmag(badd(coarse.value, bneg(fine.value)));
    const noise = 10 ** -(LOG_CASE_DIGITS - 4) * fine.magnitude;
    if (!(gap <= LOG_CASE_TOLERANCE * size) || !(noise <= LOG_CASE_TOLERANCE * size)) return undefined;
    return toDouble(fine.value);
  });
}
