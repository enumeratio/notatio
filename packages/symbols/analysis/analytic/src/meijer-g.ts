import { BigDecimal, type Expression, type ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf } from "@notatio/engine";
import { type EvalOptions, isFiniteNum, numberResult, wantsNumber, cx, type Cx, div } from "@notatio/ce-patches";
import { meijerGLogCaseBig, meijerGSeriesBig } from "./meijer-g-big.ts";

// MeijerG[{{a1,…,an},{a(n+1),…,ap}}, {{b1,…,bm},{b(m+1),…,bq}}, z]: numeric evaluation
// via the standard reduction to a finite sum of ordinary pFq series (DLMF 16.17.2),
// one term per pole b_h (h = 1..m) of the defining contour integral's Γ(b_j − s)
// factors:
//
//   G(z) = Σ_h [∏_{j≠h}^m Γ(b_j−b_h)] [∏_{j≤n} Γ(1−a_j+b_h)]
//            / [∏_{j>m}^q Γ(1−b_j+b_h)] [∏_{j>n}^p Γ(a_j−b_h)]
//          × z^{b_h} × pFq(1+b_h−a_1,…,1+b_h−a_p ; 1+b_h−b_1,…[omit h]…,1+b_h−b_q ; (−1)^{p−m−n} z)
//
// valid when m ≥ 1, p ≤ q (so every term's pFq has upper-count ≤ lower-count + 1, which
// `pfqSeries` already requires to converge), and the b_h are pairwise non-congruent mod
// 1 (simple poles); lower parameters that differ by an integer take the log case, a limit of this
// sum (`meijerGLogCaseBig`). Declines rather than answering when: p > q, m = 0, or a Γ argument
// in the prefactor lands on a non-positive integer outside that cluster (a contour pinch). Verified against wolframscript's `MeijerG`
// at several parameter sets (see meijer-g.test.ts) including the exponential case
// (m=1,n=0,p=0,q=1) and a case with both a- and b-parameters.
//
// The actual sum runs in BigDecimal (`meijerGSeriesBig`, meijer-g-big.ts): a plain-double
// version of this sum was only accurate to ~1e-13 relative, not ~1e-16, from two stacked
// cancellations — the Γ-prefactor's own shift recurrence, and the outer sum over poles b_h,
// whose terms can be tens of times larger than their total. Only the cheap domain declines
// (below) stay in double.

function listPair(expr: Expression | undefined): [Cx[], Cx[]] | undefined {
  if (expr === undefined || expr.operator !== "List") return undefined;
  const parts = operandsOf(expr);
  if (parts.length !== 2) return undefined;
  const [block1, block2] = parts;
  if (block1.operator !== "List" || block2.operator !== "List") return undefined;
  const b1 = operandsOf(block1);
  const b2 = operandsOf(block2);
  if (b1.some((o) => !isFiniteNum(o)) || b2.some((o) => !isFiniteNum(o))) return undefined;
  return [b1.map((o) => cx(o.re, o.im)), b2.map((o) => cx(o.re, o.im))];
}

/**
 * Index sets of the lower parameters that collide with a pole b_h (h < m): another pole differing by an
 * integer, or a non-summed b_j at least one above it (1/Γ(1−b_j+b_h) then meets a pFq pole). Their sum
 * is the log case of DLMF 16.17.2.
 */
function collidingLowerParameters(b: readonly Cx[], m: number): number[][] {
  const parent = b.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const collides = (h: number, j: number): boolean => {
    if (b[h].im !== b[j].im) return false;
    // Differences are read in decimal, as typed: 2.2 − 1.2 is 1, not the double 1.0000000000000002.
    const d = new BigDecimal(b[h].re).sub(new BigDecimal(b[j].re));
    return d.isInteger() && (j < m || d.toNumber() <= -1);
  };
  let any = false;
  for (let h = 0; h < m; h++)
    for (let j = 0; j < b.length; j++)
      if (j !== h && collides(h, j)) {
        parent[find(j)] = find(h);
        any = true;
      }
  if (!any) return [];
  const groups = new Map<number, number[]>();
  b.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  return [...groups.values()].filter((g) => g.length > 1);
}

/**
 * The DLMF 16.17.2 sum. `a` is the p upper parameters (block1 ++ block2, in that order —
 * the split only matters for the prefactor); `b` is the q lower parameters, with the first
 * `m` (`bBlock1.length`) the ones the sum runs over. Declines the cheap domain checks in
 * double (m ≥ 1, p ≤ q) before handing the arithmetic itself to `meijerGSeriesBig`, or to
 * `meijerGLogCaseBig` when poles collide.
 */
function meijerGSeries(a: readonly Cx[], b: readonly Cx[], m: number, n: number, z: Cx): Cx | undefined {
  const p = a.length;
  const q = b.length;
  if (m < 1 || p > q) return undefined;
  // p = q: the pFq's lower list is one short, so it converges only inside the unit disc. Past it
  // the inversion G^{m,n}_{p,p}(z | a; b) = G^{n,m}_{p,p}(1/z | 1−b; 1−a) (DLMF 16.17, Luke 5.3.1)
  // trades the poles of Γ(b_j − s) for those of Γ(1 − a_j + s), and the sum runs in 1/z.
  if (p === q && Math.hypot(z.re, z.im) >= 1) {
    const size = Math.hypot(z.re, z.im);
    if (size === 1 || n < 1) return undefined;
    // On the cut, 1/z lands on the other side of it (arg −π against the principal π): real
    // parameters make G(z̄) = conj G(z), so the principal 1/z is conjugated back; complex ones decline.
    const onCut = z.im === 0 && z.re < 0;
    if (onCut && [...a, ...b].some((x) => x.im !== 0)) return undefined;
    const r = meijerGSeries(
      b.map((x) => cx(1 - x.re, -x.im)),
      a.map((x) => cx(1 - x.re, -x.im)),
      n,
      m,
      div(cx(1), z),
    );
    return r === undefined ? undefined : onCut ? cx(r.re, -r.im) : r;
  }
  const clusters = collidingLowerParameters(b, m);
  if (clusters.length > 0) return meijerGLogCaseBig(a, b, m, n, z, clusters);
  return meijerGSeriesBig(a, b, m, n, z);
}

export function declareMeijerG(ce: ComputeEngine): void {
  ce.declare("MeijerG", {
    signature: "(list, list, number) -> number",
    evaluate: (ops: readonly Expression[], options: EvalOptions) => {
      const [upperExpr, lowerExpr, zExpr] = ops;
      if (upperExpr === undefined || lowerExpr === undefined || zExpr === undefined) return undefined;
      if (!wantsNumber(ops, options) || !isFiniteNum(zExpr)) return undefined;
      const upper = listPair(upperExpr);
      const lower = listPair(lowerExpr);
      if (upper === undefined || lower === undefined) return undefined;
      const [aBlock1, aBlock2] = upper;
      const [bBlock1, bBlock2] = lower;
      const a = [...aBlock1, ...aBlock2];
      const b = [...bBlock1, ...bBlock2];
      const z = cx(zExpr.re, zExpr.im);
      const r = meijerGSeries(a, b, bBlock1.length, aBlock1.length, z);
      return r === undefined ? undefined : numberResult(ce, r);
    },
  });
}
