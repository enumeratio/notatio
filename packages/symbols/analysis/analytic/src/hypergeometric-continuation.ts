import { add, cx, type Cx, div, mul, scale, sub } from "@notatio/ce-patches";

// Analytic continuation of the regularized pFq with p = q + 1 (2F1, 3F2) past its unit disc, by
// Taylor stepping along the hypergeometric ODE (DLMF 16.8.3):
//
//   [θ ∏ⱼ(θ + bⱼ − 1) − z ∏ᵢ(θ + aᵢ)] F = 0,  θ = z d/dz,
//
// whose only singular points are 0, 1 and ∞. The regularized function F̃ = pFq/∏Γ(bⱼ) satisfies the
// same equation (also at a pole of Γ), and its derivatives are F̃⁽ᵏ⁾ = (∏ aᵢ)ₖ · F̃(a + k; b + k; z)
// (DLMF 16.3.1). From F̃, F̃′, … at a point inside the disc, each step expands about the current
// centre c, whose Taylor series has radius at least ρ = min(|c|, |c − 1|), and moves by at most ρ/2,
// so every series converges like 2⁻ⁿ. The path runs through the lower half plane for a real z > 1 (the
// cut [1, ∞) of pFq is continuous from below, as Wolfram and mpmath take it) and otherwise on the side
// z is on. It needs no connection formula, so integer parameter differences (the logarithmic cases of
// DLMF 15.8.8) need no special handling.

/** Most steps a path takes; a z this close to 1 (or to the cut's far end) declines. */
const MAX_STEPS = 120;
/** Most Taylor terms one step sums. */
const MAX_TERMS = 400;
/** Relative size under which a step's tail must fall. */
const TOL = 1e-17;
/** Consecutive shrinking blocks of p terms a step's sum needs before it settles. */
const SETTLED_BLOCKS = 3;
const EPS = Number.EPSILON;
/**
 * The most relative error an answer may carry. The running bound below tracks the rounding of
 * each step but runs low (against mpmath it was within a factor 8 of the measured error on a grid of
 * several hundred parameter sets, z from −40 to 50, complex z and z within 5e-4 of 1), so it is
 * scaled by `ERROR_SAFETY` before it is held to this.
 */
export const CONTINUATION_TOL = 1e-12;
const ERROR_SAFETY = 20;

const mag = (z: Cx): number => Math.hypot(z.re, z.im);

/** Product of (θ + r) over the given shifts, as ascending coefficients of θ. */
function thetaPolynomial(roots: readonly Cx[]): Cx[] {
  let poly: Cx[] = [cx(1)];
  for (const r of roots) {
    const next: Cx[] = Array.from({ length: poly.length + 1 }, () => cx(0));
    poly.forEach((c, i) => {
      next[i + 1] = add(next[i + 1]!, c);
      next[i] = add(next[i]!, mul(c, r));
    });
    poly = next;
  }
  return poly;
}

/** Stirling numbers of the second kind S(j, k): θʲ = Σₖ S(j, k) zᵏ Dᵏ. */
function stirling2(n: number): number[][] {
  const s = Array.from({ length: n + 1 }, () => new Array<number>(n + 1).fill(0));
  s[0]![0] = 1;
  for (let j = 1; j <= n; j++) for (let k = 1; k <= j; k++) s[j]![k] = k * s[j - 1]![k]! + s[j - 1]![k - 1]!;
  return s;
}

const binomial = (n: number, k: number): number => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};

const cpowInt = (c: Cx, n: number): Cx => {
  let r = cx(1);
  for (let i = 0; i < n; i++) r = mul(r, c);
  return r;
};

/** The operator L = Σₖ (P̂ₖ zᵏ − R̂ₖ zᵏ⁺¹) Dᵏ, as the coefficient lists P̂, R̂ (DLMF 16.8.3 in z, D = d/dz). */
function operator(upper: readonly Cx[], lower: readonly Cx[]): { P: Cx[]; R: Cx[] } {
  const p = upper.length;
  const stir = stirling2(p);
  const lowerPoly = thetaPolynomial(lower.map((b) => sub(b, cx(1))));
  const P0 = [cx(0), ...lowerPoly]; // θ ∏(θ + b − 1)
  const R0 = thetaPolynomial(upper);
  const toD = (poly: readonly Cx[]): Cx[] =>
    Array.from({ length: p + 1 }, (_, k) => poly.reduce((acc, c, j) => add(acc, scale(c, stir[j]![k]!)), cx(0)));
  return { P: toD(P0), R: toD(R0) };
}

/**
 * Taylor coefficients f₀…f_{N} about c of the solution with the given F̃⁽ᵏ⁾(c)/k! (k < p), and the
 * distance bound used: the series is summed at the step h until `|fₙ hⁿ|` settles.
 * Returns the derivative vector at c + h (F̃⁽ᵏ⁾/k!, k < p) and Σ|fₙhⁿ| (rounding scale), or undefined.
 */
function step(
  P: readonly Cx[],
  R: readonly Cx[],
  c: Cx,
  h: Cx,
  rho: number,
  start: readonly Cx[],
): { next: Cx[]; scale: number } | undefined {
  const p = start.length;
  // C[k][i]: coefficient of wⁱ Dᵏ after z = c + w.
  const C: Cx[][] = [];
  for (let k = 0; k <= p; k++) {
    C.push(
      Array.from({ length: k + 2 }, (_, i) => {
        const a = i <= k ? scale(mul(P[k]!, cpowInt(c, k - i)), binomial(k, i)) : cx(0);
        const b = scale(mul(R[k]!, cpowInt(c, k + 1 - i)), binomial(k + 1, i));
        return sub(a, b);
      }),
    );
  }
  const lead = C[p]![0]!; // z^p (1 − z) at c, nonzero off the singular points
  if (mag(lead) === 0) return undefined;
  const falling = (n: number, k: number): number => {
    let r = 1;
    for (let j = 0; j < k; j++) r *= n - j;
    return r;
  };
  const f: Cx[] = start.map((x) => x);
  const hSize = mag(h);
  const terms: number[] = f.map((x, n) => mag(x) * hSize ** n);
  let sum = cx(0);
  let magnitude = 0;
  for (let n = 0; n < p; n++) {
    sum = add(sum, mul(f[n]!, cpowInt(h, n)));
    magnitude += terms[n]!;
  }
  let blocks = 0;
  let worst = 0;
  let previousBlock = Math.max(...terms);
  for (let m = 0; m < MAX_TERMS; m++) {
    const n = m + p;
    let acc = cx(0);
    for (let k = 0; k <= p; k++) {
      for (let i = 0; i <= k + 1; i++) {
        if (k === p && i === 0) continue;
        const index = m + k - i;
        if (index < k) continue;
        acc = add(acc, scale(mul(C[k]![i]!, f[index]!), falling(index, k)));
      }
    }
    f.push(scale(div(scale(acc, -1), lead), 1 / falling(n, p)));
    const t = mag(f[n]!) * hSize ** n;
    terms.push(t);
    sum = add(sum, mul(f[n]!, cpowInt(h, n)));
    magnitude += t;
    if (!Number.isFinite(t)) return undefined;
    if ((n + 1) % p === 0) {
      const block = Math.max(...terms.slice(n + 1 - p, n + 1));
      if (block < previousBlock) {
        blocks += 1;
        worst = blocks === 1 ? block / previousBlock : Math.max(worst, block / previousBlock);
      } else {
        blocks = 0;
      }
      previousBlock = block;
      // The tail's ratio per term is at most hSize/ρ asymptotically (the nearest singular point).
      const r = Math.max(worst ** (1 / p), hSize / rho);
      if (blocks >= SETTLED_BLOCKS && r < 1 && (p * block * r) / (1 - r) <= TOL * magnitude) {
        // F̃⁽ᵏ⁾(c + h)/k! = Σₙ fₙ C(n, k) h^(n−k)
        const next = Array.from({ length: p }, (_, k) => {
          let v = cx(0);
          for (let j = k; j < f.length; j++) v = add(v, scale(mul(f[j]!, cpowInt(h, j - k)), binomial(j, k)));
          return v;
        });
        return { next, scale: magnitude };
      }
    }
  }
  return undefined;
}

/**
 * F̃(upper; lower; z) = pFq/∏Γ(lower) for p = q + 1 ∈ {2, 3} at a z with |z| ≥ 1 (or anywhere off the
 * singular points 0 and 1), by Taylor stepping from a point inside the disc. `seed(k, point)` is the
 * k-th derivative divided by k! of F̃ at `point` (a series inside the unit disc, undefined where it
 * cannot answer). Undefined where the path needs more than `MAX_STEPS` steps (z within a tiny
 * distance of 1) or the rounding carried along it passes `CONTINUATION_TOL`.
 */
export function continueRegularized(
  upper: readonly Cx[],
  lower: readonly Cx[],
  z: Cx,
  seed: (k: number, at: Cx) => Cx | undefined,
): Cx | undefined {
  const p = upper.length;
  if (p !== lower.length + 1 || p < 2 || p > 3) return undefined;
  if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) return undefined;
  if ((z.re === 0 && z.im === 0) || (z.re === 1 && z.im === 0)) return undefined;
  const { P, R } = operator(upper, lower);
  // Start inside the disc on the side z is on; the cut [1, ∞) is reached from below.
  let c = cx(0, z.im > 0 ? 0.5 : -0.5);
  const start: Cx[] = [];
  for (let k = 0; k < p; k++) {
    const v = seed(k, c);
    if (v === undefined) return undefined;
    start.push(v);
  }
  // A z right of the start goes by way of 1 ∓ R i, so the path keeps R from the singular point 1
  // (a straight line can pass within a tenth of it, where F̃ is large and each step loses digits).
  const side = z.im > 0 ? 1 : -1;
  const waypoints: Cx[] = z.re > 0.5 ? [cx(1, 0.5 * side * Math.min(1, mag(sub(z, cx(1))) / 0.5))] : [];
  waypoints.push(z);
  let state = start;
  let error = 2 * EPS;
  let steps = 0;
  for (const target of waypoints) {
    for (;;) {
      if (steps++ >= MAX_STEPS) return undefined;
      const d = sub(target, c);
      const rho = Math.min(mag(c), mag(sub(c, cx(1))));
      const last = mag(d) <= rho / 2;
      const h = last ? d : scale(d, rho / 2 / mag(d));
      const out = step(P, R, c, h, rho, state);
      if (out === undefined) return undefined;
      const size = Math.max(mag(out.next[0]!), 1e-300);
      // Each step's rounding is at the scale of what it summed; it is carried on at that scale per unit of result.
      error = error * Math.max(1, out.scale / size) + (out.scale / size) * EPS;
      if (!(ERROR_SAFETY * error <= CONTINUATION_TOL)) return undefined;
      state = out.next;
      c = add(c, h);
      if (last) break;
    }
  }
  return state[0];
}
