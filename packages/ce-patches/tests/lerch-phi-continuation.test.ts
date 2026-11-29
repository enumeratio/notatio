import { ComputeEngine } from "@cortex-js/compute-engine";
import { describe, expect, test } from "vite-plus/test";
import { type Cx, cx, applyAllPatches, lerchContinued } from "../src/index.ts";

// LerchPhi past |z| = 1, via the Hermite-type integral in lerch-phi-continuation.ts. The
// full oracle comparison against mpmath.lerchphi lives beside the reference entries, in
// packages/reference/tests/upstream-lerch-phi-continuation-golden.test.ts; this file covers
// the closed-form, branch-cut and decline behaviour directly.

const ce = new ComputeEngine();
applyAllPatches(ce);

/** compute-engine's own upper incomplete Γ, the same bridge hurwitz-zeta.ts uses. */
const upperGamma = (sigma: Cx, x: Cx): Cx | undefined => {
  const v = ce.box(["Gamma", ["Complex", sigma.re, sigma.im], ["Complex", x.re, x.im]]).N();
  return Number.isFinite(v.re) && Number.isFinite(v.im) ? { re: v.re, im: v.im } : undefined;
};

describe("LERCH PHI CONTINUATION", () => {
  // LerchPhi(0.5, 2, 3.5): an inexact argument (0.5, 3.5 are floats) should evaluate
  // numerically without an explicit N(), the same convention HurwitzZeta and Zeta already
  // follow through `wantsNumber` (see box.ts) — a float operand means a float answer.
  test("inexact arguments evaluate without N()", () => {
    const r = ce.box(["LerchPhi", 0.5, 2, 3.5]).evaluate();
    expect(r.re).toBeCloseTo(0.11938622686982046, 12);
  });

  // s = 1, a a positive integer: Φ(z, 1, a) reduces to −ln(1−z)/z minus the finite sum of the
  // first (a−1) terms; the simplest closed form used at a = 2: Φ(z,1,2) = (−ln(1−z) − z)/z².
  // Checked against the general Hermite-integral continuation itself, at several z outside the
  // disk (real and complex) and inside the region where compute-engine's Gamma(s, x) is
  // measured (|x| ≤ 10 for Re(x) < 0).
  function phiS1A2Closed(z: Cx): Cx {
    // On the real axis past the cut (z.im exactly 0, z.re > 1), take the side approached from
    // below, as lerchContinued does: 1 − z sits at −0i's negation, +0i, not −0i.
    const negIm = z.im === 0 && z.re > 1 ? 0 : -z.im;
    const oneMinusZ = cx(1 - z.re, negIm);
    const logAbs = 0.5 * Math.log(oneMinusZ.re * oneMinusZ.re + oneMinusZ.im * oneMinusZ.im);
    const theta = Math.atan2(oneMinusZ.im, oneMinusZ.re);
    const logRe = -logAbs;
    const logIm = -theta;
    const numRe = logRe - z.re;
    const numIm = logIm - z.im;
    const z2re = z.re * z.re - z.im * z.im;
    const z2im = 2 * z.re * z.im;
    const denom = z2re * z2re + z2im * z2im;
    return cx((numRe * z2re + numIm * z2im) / denom, (numIm * z2re - numRe * z2im) / denom);
  }

  for (const z of [cx(1.8, 1.2), cx(1.5, -1)] as const) {
    test(`s=1 closed form matches the general continuation at z=${z.re}+${z.im}i`, () => {
      const closed = phiS1A2Closed(z);
      const continued = lerchContinued(z, cx(1, 0), cx(2, 0), upperGamma);
      expect(continued).not.toBeUndefined();
      expect(continued!.re).toBeCloseTo(closed.re, 9);
      expect(continued!.im).toBeCloseTo(closed.im, 9);
    });
  }

  // Branch cut: mpmath and Wolfram take the side approached from below (z − i0) on the cut (real z > 1);
  // approaching from above must NOT match, only from below does.
  test("branch cut: the side approached from below is mpmath's, the one from above is not", () => {
    const fromBelow = lerchContinued(cx(3, -1e-8), cx(2, 0), cx(2, 0), upperGamma)!;
    const fromAbove = lerchContinued(cx(3, 1e-8), cx(2, 0), cx(2, 0), upperGamma)!;
    expect(Math.hypot(fromAbove.re - fromBelow.re, fromAbove.im - fromBelow.im)).toBeGreaterThan(1e-3);
    // mpmath.lerchphi(3, 2, 2) below the cut: -0.0755355085... - 0.3834880328...i
    expect(fromBelow.re).toBeCloseTo(-0.07553550852076683, 8);
    expect(fromBelow.im).toBeCloseTo(-0.3834880328025781, 8);
  });

  // compute-engine's Gamma(s, x) at a negative real x answers again since 0.204.5 (#667): a real z past 1 puts x on the
  // negative real axis, and the continuation matches the closed form there.
  test("answers on the cut itself, where Gamma(s, x) has x on the negative real axis", () => {
    const z = cx(2.5, 0);
    const closed = phiS1A2Closed(z);
    const continued = lerchContinued(z, cx(1, 0), cx(2, 0), upperGamma);
    expect(continued).not.toBeUndefined();
    expect(continued!.re).toBeCloseTo(closed.re, 9);
    expect(continued!.im).toBeCloseTo(closed.im, 9);
  });

  // Where the terms cancel far below double precision (Φ(10,10,10) ≈ 4e−11 built from terms
  // of order 1), the continuation declines rather than guess — through the full LerchPhi head.
  test("declines rather than guess where the continuation's terms cancel", () => {
    expect(lerchContinued(cx(10, 0), cx(10, 0), cx(10, 0), upperGamma)).toBeUndefined();
  });

  // Past |x| = 10 with Re(x) < 0 compute-engine's Gamma(s, x) is not measured, so the continuation declines (a z of
  // -1000 puts x at about 15 on arg 114 degrees).
  test("declines where Gamma(s, x) is past the measured radius", () => {
    expect(lerchContinued(cx(-1000, 0), cx(1, 0), cx(2, 0), upperGamma)).toBeUndefined();
  });
});
