import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf, symbolNameOf } from "@notatio/engine";
import { containsVar, polyOf, type Recognized, recognize, signShape } from "./function-properties.ts";

// Shared machinery behind Minimize/Maximize/MinValue/MaxValue/ArgMin/ArgMax: an exact
// global optimizer for a real expression in ONE variable, over an interval that is either
// the whole line or a simple constraint Wolfram would accept as `{f, cons}`.
//
// The design principle throughout: `recognize` (from function-properties.ts) and its plain
// `number` coefficients are used ONLY for STRUCTURAL decisions -- how many real zeros a
// denominator/radicand has, which side of an asymptote is unbounded, whether a shape is in
// scope at all. Every NUMBER this file actually returns -- a critical point, an extreme
// value, a domain edge -- comes back out of the ORIGINAL exact expression through
// compute-engine's own `D` (derivative), `Limit` (tail/edge behaviour) and `subs`+`evaluate`
// (the value at a point). Roots of an equation (critical points, poles, domain zeros) go
// through `exactRealRootsOf`: `Factor` first, then a linear or quadratic piece by our own
// textbook formula (applied to that piece's own exact coefficients -- still compute-engine
// arithmetic throughout, never a floating-point shortcut), anything left over via
// compute-engine's own `Solve`. None of it can silently drift from what compute-engine
// itself would say about the same expression, and one inexact piece declines the whole
// root set rather than return an incomplete one.
//
// Scope (see each declaring file's reference entry for the precise list):
//   - poly, rational (P/Q with a real denominator), sqrt/log of an affine-or-quadratic
//     argument, exp of an affine argument: full Minimize/Maximize/MinValue/MaxValue/
//     ArgMin/ArgMax, unconstrained or with a simple interval constraint.
//   - sin/cos of an affine argument: MinValue/MaxValue only (the exact amplitude +-1),
//     unconstrained. Minimize/Maximize/ArgMin/ArgMax decline -- Wolfram itself picks one
//     of infinitely many equally-valid minimizers via an internal search this file has no
//     way to reproduce or verify, and a WRONG "the" point is worse than declining.
//   - a rational function with a real pole strictly inside the interval being optimized
//     over, or a sqrt whose domain splits into two disjoint rays under the requested
//     interval, decline rather than silently pick one branch.
//   - more than one variable declines outright (left for later -- see the package's
//     Minimize.yaml `details`).

// ---- interval endpoints ---------------------------------------------------------------

/** One end of an interval. `expr === undefined` means unbounded (`approx` carries the
 * sign, +-Infinity); otherwise `expr` is the EXACT boundary value and `closed` says
 * whether it is included (attained) or open (a limit, not a value, at that end). */
export interface End {
  readonly expr: Expression | undefined;
  readonly approx: number;
  readonly closed: boolean;
}

export interface Ivl {
  readonly lo: End;
  readonly hi: End;
}

export const UNBOUNDED_LO: End = { expr: undefined, approx: -Infinity, closed: false };
export const UNBOUNDED_HI: End = { expr: undefined, approx: Infinity, closed: false };
export const UNBOUNDED_IVL: Ivl = { lo: UNBOUNDED_LO, hi: UNBOUNDED_HI };

const combineLo = (a: End, b: End): End => (a.approx !== b.approx ? (a.approx > b.approx ? a : b) : a.closed ? b : a);
const combineHi = (a: End, b: End): End => (a.approx !== b.approx ? (a.approx < b.approx ? a : b) : a.closed ? b : a);

/** Intersect two intervals -- the tighter bound wins on each side, an open end beating a
 * coincident closed one. */
export function intersectIvl(a: Ivl, b: Ivl): Ivl {
  return { lo: combineLo(a.lo, b.lo), hi: combineHi(a.hi, b.hi) };
}

/** `lo <= hi` (feasible) with equal open ends counted as infeasible (an empty interval). */
export function feasible(ivl: Ivl): boolean {
  if (ivl.lo.approx > ivl.hi.approx) return false;
  if (ivl.lo.approx === ivl.hi.approx && (!ivl.lo.closed || !ivl.hi.closed)) return false;
  return true;
}

// ---- parsing a simple interval constraint ----------------------------------------------

const RELATIONS = new Set(["Less", "LessEqual", "Greater", "GreaterEqual"]);
const FLIP: Record<string, string> = {
  Less: "Greater",
  Greater: "Less",
  LessEqual: "GreaterEqual",
  GreaterEqual: "LessEqual",
};

interface Atom {
  readonly rel: string;
  readonly lhs: Expression;
  readonly rhs: Expression;
}

/** Flatten `cons` into its ANDed atomic relations -- `And` flattened, an n-ary chain
 * (`LessEqual(a, x, b)`) decomposed into consecutive pairs. `undefined` for anything this
 * scope doesn't cover (`Or`, a non-relational head). */
function flattenAtoms(cons: Expression): Atom[] | undefined {
  const op = cons.operator;
  const ops = operandsOf(cons);
  if (op === "And") {
    const out: Atom[] = [];
    for (const o of ops) {
      const sub = flattenAtoms(o);
      if (sub === undefined) return undefined;
      out.push(...sub);
    }
    return out;
  }
  if (RELATIONS.has(op) && ops.length >= 2) {
    const out: Atom[] = [];
    for (let i = 0; i + 1 < ops.length; i++) out.push({ rel: op, lhs: ops[i]!, rhs: ops[i + 1]! });
    return out;
  }
  return undefined;
}

/**
 * `cons`, a Wolfram-style simple interval constraint on `x` (`x >= a`, `a <= x <= b`, an
 * `And` of two one-sided bounds, ...), as an `Ivl`. `undefined` when `cons` isn't built
 * from that small vocabulary, couples `x` to something other than a constant, or is
 * infeasible (`lo > hi`) -- every case declines rather than guess at Wolfram's intent.
 */
export function parseInterval(ce: ComputeEngine, cons: Expression, x: string): Ivl | undefined {
  const atoms = flattenAtoms(cons);
  if (atoms === undefined || atoms.length === 0) return undefined;
  let ivl = UNBOUNDED_IVL;
  for (const atom of atoms) {
    const lhsIsX = symbolNameOf(atom.lhs) === x;
    const rhsIsX = symbolNameOf(atom.rhs) === x;
    if (lhsIsX === rhsIsX) return undefined; // both sides (or neither) mention x -- not a simple bound
    const constExpr = lhsIsX ? atom.rhs : atom.lhs;
    if (containsVar(constExpr, x)) return undefined;
    const n = constExpr.N();
    if (n.im !== 0 || !Number.isFinite(n.re)) return undefined;
    const rel = lhsIsX ? atom.rel : FLIP[atom.rel]!;
    const end: End = { expr: constExpr, approx: n.re, closed: rel === "LessEqual" || rel === "GreaterEqual" };
    if (rel === "GreaterEqual" || rel === "Greater") ivl = { lo: combineLo(ivl.lo, end), hi: ivl.hi };
    else ivl = { lo: ivl.lo, hi: combineHi(ivl.hi, end) };
  }
  return feasible(ivl) ? ivl : undefined;
}

// ---- a polynomial constraint, as the union of intervals it allows ------------------------

/** Cap on the intervals a constraint may split the line into (a polynomial of degree d has at most d roots). */
const MAX_PIECES = 16;

/** `p(t)` by Horner's rule, ascending coefficients. */
const evalPoly = (coeffs: readonly number[], t: number): number => coeffs.reduceRight((acc, c) => acc * t + c, 0);

/**
 * `lhs rel rhs` with `lhs - rhs` a polynomial in `x`, as the intervals where it holds. The polynomial's real
 * roots (exact, `exactRealRootsOf`) cut the line into open pieces on each of which it has one sign, read at the
 * piece's midpoint; a root satisfies the relation iff it is non-strict. Adjacent pieces and roots that satisfy it
 * merge, so `x^2 >= 4` is `(-inf, -2] ∪ [2, inf)`. `undefined` declines (not a polynomial, roots not exact,
 * a sign too close to zero to read).
 */
function polynomialAtomIntervals(ce: ComputeEngine, atom: Atom, x: string): Ivl[] | undefined {
  const diff = ce.function("Subtract", [atom.lhs, atom.rhs]);
  const coeffs = polyOf(diff, x);
  if (coeffs === undefined || coeffs.length < 2) return undefined;
  const roots = exactRealRootsOf(ce, diff, x);
  if (roots === undefined) return undefined;
  const points = roots
    .map((r) => ({ expr: r, approx: r.N().re }))
    .filter((p, i, all) => i === 0 || p.approx !== all[i - 1]!.approx);
  const wantPositive = atom.rel === "Greater" || atom.rel === "GreaterEqual";
  const closedRoot = atom.rel === "LessEqual" || atom.rel === "GreaterEqual";
  const scale = Math.max(...coeffs.map(Math.abs));
  // Items alternate piece, root, piece, ..., piece: `holds[i]` says whether item i satisfies the relation.
  const holds: boolean[] = [];
  for (let i = 0; i <= points.length; i++) {
    const lo = i === 0 ? undefined : points[i - 1]!.approx;
    const hi = i === points.length ? undefined : points[i]!.approx;
    const probe = lo === undefined ? (hi ?? 0) - 1 : hi === undefined ? lo + 1 : (lo + hi) / 2;
    const v = evalPoly(coeffs, probe);
    if (!Number.isFinite(v) || Math.abs(v) <= 1e-9 * scale) return undefined;
    holds.push(v > 0 === wantPositive);
    if (i < points.length) holds.push(closedRoot);
  }
  const out: Ivl[] = [];
  for (let i = 0; i < holds.length;) {
    if (!holds[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < holds.length && holds[j + 1]) j++;
    // Item k is a root when odd (index 2m+1 is points[m]), else a piece between points[(k/2)-1] and points[k/2].
    const loEnd = (k: number): End =>
      k % 2 === 1
        ? { expr: points[(k - 1) / 2]!.expr, approx: points[(k - 1) / 2]!.approx, closed: true }
        : k === 0
          ? UNBOUNDED_LO
          : { expr: points[k / 2 - 1]!.expr, approx: points[k / 2 - 1]!.approx, closed: false };
    const hiEnd = (k: number): End =>
      k % 2 === 1
        ? { expr: points[(k - 1) / 2]!.expr, approx: points[(k - 1) / 2]!.approx, closed: true }
        : k === holds.length - 1
          ? UNBOUNDED_HI
          : { expr: points[k / 2]!.expr, approx: points[k / 2]!.approx, closed: false };
    out.push({ lo: loEnd(i), hi: hiEnd(j) });
    i = j + 1;
  }
  return out;
}

/**
 * `cons` as the union of the intervals of `x` it allows (ascending, disjoint), or `undefined` to decline. An `And`
 * of atoms each of which is a simple bound (`parseInterval`) or a polynomial relation (`x^2 >= 4`,
 * `x^3 - x < 2`) intersects them atom by atom. `[]` is an infeasible constraint.
 */
export function parseFeasibleSet(ce: ComputeEngine, cons: Expression, x: string): Ivl[] | undefined {
  const simple = parseInterval(ce, cons, x);
  if (simple !== undefined) return [simple];
  const atoms = flattenAtoms(cons);
  if (atoms === undefined || atoms.length === 0) return undefined;
  let pieces: Ivl[] = [UNBOUNDED_IVL];
  for (const atom of atoms) {
    const one = parseInterval(ce, ce.function(atom.rel, [atom.lhs, atom.rhs]), x);
    const allowed = one === undefined ? polynomialAtomIntervals(ce, atom, x) : [one];
    if (allowed === undefined) return undefined;
    pieces = pieces
      .flatMap((p) => allowed.map((q) => intersectIvl(p, q)))
      .filter(feasible)
      .toSorted((p, q) => p.lo.approx - q.lo.approx);
    if (pieces.length > MAX_PIECES) return undefined;
  }
  return pieces;
}

// ---- exact real solutions of an equation, via compute-engine's own Solve ---------------

/**
 * `lhs = 0`'s real roots via compute-engine's own `Solve`, EXACT and COMPLETE, or
 * `undefined` when `Solve` couldn't fully solve it (a numeric fallback root, or a
 * non-`List` result). Never used to conclude "no roots" from a decline -- only an actual
 * `[]` list means that. This is the fallback `exactRealRootsOf` reaches for once factoring
 * (below) has pulled out every linear/quadratic piece it can -- what's left is whatever
 * `Solve` itself can still do exactly (typically degree <= 2 already, occasionally a
 * cubic/quartic with a nice closed form; a `Root` object counts as exact here too).
 */
function realRootsViaSolve(ce: ComputeEngine, lhs: Expression, x: string): Expression[] | undefined {
  const solved = ce.function("Solve", [ce.function("Equal", [lhs, 0]), ce.symbol(x)]).evaluate();
  if (solved.operator !== "List") return undefined;
  const out: Expression[] = [];
  for (const r of operandsOf(solved)) {
    const n = r.N();
    if (n.im !== 0) continue;
    // `Solve` answers an equation like `1/x = 0` with `[PositiveInfinity,
    // ComplexInfinity]` -- an asymptotic "root at infinity", not a finite one. Not a
    // genuine critical point (nothing to `subs` a finite `x` with), so it's skipped, not
    // treated as a reason to decline the whole computation. Checked BEFORE `isExact`:
    // `ComplexInfinity` itself reports `isExact === false` (an "undirected infinity" isn't
    // exact in compute-engine's own numeric-literal sense), which is a different question
    // from the one `isExact` is asked below -- did `Solve` fall back to a float for a
    // otherwise-finite root -- and would wrongly decline the whole computation over a
    // candidate this file was always going to throw away.
    if (!Number.isFinite(n.re)) continue;
    if ((r as { isExact?: unknown }).isExact === false) return undefined;
    out.push(r);
  }
  return out;
}

// ---- exact real roots of a LINEAR or QUADRATIC factor, by our own formula -------------
//
// `Solve` falls back to a float for a cubic-or-higher equation even when it FACTORS into
// pieces `Solve` would happily do exactly on their own (`4x^3 - 8x = 4x(x^2-2)`, from
// Minimize(x^4-4x^2)'s derivative -- `Solve` alone gives +-1.41421...; factored first, the
// quadratic piece `x^2-2` is just the textbook formula, exactly). `exactRealRootsOf` below
// runs `Factor` first and solves each piece this way before ever falling back to `Solve`.

/** One `Add` term of a LINEAR/QUADRATIC-in-`x` factor, as `(coeff, power)` -- `coeff` an
 * x-free `Expression`, `power` the exponent of `x` it scales (0, 1, or 2 -- anything
 * else, or a shape not built from `Negate`/`Multiply`/`Power`/bare `x`/a constant,
 * `undefined`s the whole parse). Terms straight out of `Factor` are already this simple
 * within each irreducible piece -- this does not attempt to expand a nested product. */
function termOf(
  ce: ComputeEngine,
  term: Expression,
  x: string,
): { readonly coeff: Expression; readonly power: number } | undefined {
  if (!containsVar(term, x)) return { coeff: term, power: 0 };
  if (symbolNameOf(term) === x) return { coeff: ce.One, power: 1 };
  if (term.operator === "Negate" && operandsOf(term).length === 1) {
    const inner = termOf(ce, operandsOf(term)[0]!, x);
    return inner === undefined
      ? undefined
      : { coeff: ce.function("Negate", [inner.coeff]).evaluate(), power: inner.power };
  }
  if (term.operator === "Power" && operandsOf(term).length === 2) {
    const [base, exp] = operandsOf(term) as [Expression, Expression];
    if (symbolNameOf(base) !== x) return undefined;
    const n = exp.N();
    if (n.im !== 0 || !Number.isInteger(n.re) || n.re < 0) return undefined;
    return { coeff: ce.One, power: n.re };
  }
  if (term.operator === "Multiply") {
    const ops = operandsOf(term);
    const xOps = ops.filter((o) => containsVar(o, x));
    const consts = ops.filter((o) => !containsVar(o, x));
    if (xOps.length !== 1) return undefined; // two x-dependent factors: not this simple a term
    const inner = termOf(ce, xOps[0]!, x);
    if (inner === undefined) return undefined;
    const coeff = consts.length === 0 ? inner.coeff : ce.function("Multiply", [...consts, inner.coeff]).evaluate();
    return { coeff, power: inner.power };
  }
  return undefined;
}

/**
 * `factor`'s exact coefficients of `x^0`, `x^1`, `x^2` -- summing every `Add` term that
 * lands on each power -- or `undefined` when `factor` isn't built entirely from powers of
 * `x` up to 2 (a genuine higher-degree or otherwise-unrecognized factor: the caller falls
 * back to `Solve` on it instead).
 */
function quadraticCoeffsOf(
  ce: ComputeEngine,
  factor: Expression,
  x: string,
): { readonly c0: Expression; readonly c1: Expression; readonly c2: Expression } | undefined {
  const terms = factor.operator === "Add" ? operandsOf(factor) : [factor];
  const byPower: Expression[][] = [[], [], []];
  for (const term of terms) {
    const parsed = termOf(ce, term, x);
    if (parsed === undefined || parsed.power > 2) return undefined;
    byPower[parsed.power]!.push(parsed.coeff);
  }
  const sum = (parts: Expression[]): Expression =>
    parts.length === 0 ? ce.Zero : parts.length === 1 ? parts[0]! : ce.function("Add", parts).evaluate();
  return { c0: sum(byPower[0]!), c1: sum(byPower[1]!), c2: sum(byPower[2]!) };
}

/**
 * The real roots of `factor = 0`, EXACT, via the linear or quadratic formula applied
 * directly to `factor`'s own coefficients -- or `undefined` when `factor` isn't linear or
 * quadratic in `x` (the caller falls back to `Solve`). `[]` is a proven "no real roots"
 * (a quadratic with negative discriminant), same contract as `realRootsViaSolve`.
 */
function realRootsOfLinearOrQuadratic(ce: ComputeEngine, factor: Expression, x: string): Expression[] | undefined {
  const coeffs = quadraticCoeffsOf(ce, factor, x);
  if (coeffs === undefined) return undefined;
  const { c0, c1, c2 } = coeffs;
  const a = c2.N();
  if (a.im !== 0) return undefined;
  if (a.re === 0) {
    // Linear: c1*x + c0 = 0.
    const b = c1.N();
    if (b.im !== 0 || b.re === 0) return undefined; // no x term at all -- not an equation in x
    return [ce.function("Divide", [ce.function("Negate", [c0]), c1]).evaluate()];
  }
  // Quadratic: c2*x^2 + c1*x + c0 = 0.
  const disc = ce
    .function("Subtract", [ce.function("Power", [c1, 2]), ce.function("Multiply", [4, c2, c0])])
    .evaluate();
  const discN = disc.N();
  if (discN.im !== 0) return undefined;
  if (discN.re < 0) return []; // proven no real roots, not a decline
  const twoA = ce.function("Multiply", [2, c2]).evaluate();
  if (discN.re === 0) return [ce.function("Divide", [ce.function("Negate", [c1]), twoA]).evaluate()];
  const sq = ce.function("Sqrt", [disc]).evaluate();
  return [
    ce.function("Divide", [ce.function("Subtract", [ce.function("Negate", [c1]), sq]), twoA]).evaluate(),
    ce.function("Divide", [ce.function("Add", [ce.function("Negate", [c1]), sq]), twoA]).evaluate(),
  ];
}

/**
 * `lhs`'s multiplicative factors that still depend on `x`, from `Factor`'s own output --
 * `Multiply` split into its operands, a repeated `Power(base, k)` unwrapped to `base`
 * (same real roots), an x-free factor (a leading constant) dropped, everything else kept
 * as one factor. `[lhs]` itself when `Factor` didn't decompose it at all (already
 * irreducible, or `Factor` declined to run) -- the same shape `realRootsOfLinearOrQuadratic`/
 * `realRootsViaSolve` would see without any factoring.
 */
function factorsOf(ce: ComputeEngine, lhs: Expression, x: string): Expression[] {
  const factored = ce.function("Factor", [lhs]).evaluate();
  const raw = factored.operator === "Multiply" ? operandsOf(factored) : [factored];
  const out: Expression[] = [];
  for (const f0 of raw) {
    const f = f0.operator === "Negate" && operandsOf(f0).length === 1 ? operandsOf(f0)[0]! : f0;
    if (!containsVar(f, x)) continue; // a constant factor (incl. an overall sign) has no roots
    if (f.operator === "Power" && operandsOf(f).length === 2) {
      const n = operandsOf(f)[1]!.N();
      if (n.im === 0 && Number.isInteger(n.re) && n.re > 0) {
        out.push(operandsOf(f)[0]!);
        continue;
      }
    }
    out.push(f);
  }
  return out.length === 0 ? [lhs] : out;
}

/**
 * The real roots of `lhs = 0` in `x`, EXACT and COMPLETE, or `undefined` when they can't
 * all be produced exactly. `lhs` is factored first (`Factor`), and each factor is solved
 * on its own: exactly by our own formula when it's linear or quadratic in `x`, else via
 * `Solve`. Declines (returns `undefined`) the moment ANY factor can't be solved exactly --
 * one inexact piece means the overall root set isn't complete, so nothing is used. This is
 * what lets a quartic's cubic derivative (`4x^3-8x = 4x(x^2-2)`) answer exactly: `Solve`
 * alone gives a float for `x^2 = 2`, but factored, that piece is just the quadratic
 * formula.
 *
 * Sorted ascending before returning: `Solve` itself always answered this way (every
 * caller, notably `extremize`'s tie-break between equally-good critical points, was built
 * against that order), and factoring collects roots piece by piece, not ascending.
 */
export function exactRealRootsOf(ce: ComputeEngine, lhs: Expression, x: string): Expression[] | undefined {
  const factors = factorsOf(ce, lhs, x);
  const out: Expression[] = [];
  for (const factor of factors) {
    const roots = realRootsOfLinearOrQuadratic(ce, factor, x) ?? realRootsViaSolve(ce, factor, x);
    if (roots === undefined) return undefined;
    out.push(...roots);
  }
  return out.toSorted((p, q) => p.N().re - q.N().re);
}

// ---- tail/edge behaviour, via compute-engine's own Limit -------------------------------

export type Tail =
  | { readonly kind: "pos-inf"; readonly atPoint: Expression }
  | { readonly kind: "neg-inf"; readonly atPoint: Expression }
  | {
      readonly kind: "finite";
      readonly value: Expression;
      readonly approx: number;
      readonly atPoint: Expression;
    };

/** The behaviour of `expr` as `x` approaches an open end of the interval -- `end.expr`
 * itself (from the domain side, directionally) when finite, or +-Infinity when unbounded.
 * `undefined` when `Limit` can't determine it (declines, or a complex/indeterminate
 * result) -- the caller declines the whole optimization rather than guess. */
export function limitAt(ce: ComputeEngine, expr: Expression, x: string, end: End, side: "lo" | "hi"): Tail | undefined {
  const point: Expression =
    end.expr === undefined ? ce.symbol(end.approx < 0 ? "NegativeInfinity" : "PositiveInfinity") : end.expr;
  const args: Expression[] =
    end.expr === undefined
      ? [expr, ce.symbol(x), point]
      : [expr, ce.symbol(x), point, ce.number(side === "lo" ? 1 : -1)];
  const r = ce.function("Limit", args).evaluate();
  if (r.operator === "Limit") return undefined;
  const n = r.N();
  if (n.im !== 0) return undefined;
  if (n.re === Infinity) return { kind: "pos-inf", atPoint: point };
  if (n.re === -Infinity) return { kind: "neg-inf", atPoint: point };
  if (!Number.isFinite(n.re)) return undefined;
  return { kind: "finite", value: r, approx: n.re, atPoint: point };
}

// ---- the extremizer ---------------------------------------------------------------------

export interface Extreme {
  readonly value: Expression;
  readonly point: Expression;
  readonly attained: boolean;
}

/**
 * Global min/max of `expr` (a single real variable `x`) over `ivl`, given that `ivl`
 * already accounts for `expr`'s own natural domain (see each shape's caller in
 * `optimize.ts`) -- `undefined` declines. Candidates are: every critical point of `D(expr,
 * x)` strictly inside `ivl` (via `Solve`, exact real roots only, or decline), plus `ivl`'s
 * own closed finite ends; each open end (finite or +-Infinity) contributes its `Limit`
 * instead, as a value that may or may not be attained. The winner is chosen by comparing
 * NUMERIC approximations (`.N()`), but the returned value/point is always the ORIGINAL
 * exact expression -- comparing approximations to pick a winner is safe (it only has to
 * order two real numbers), returning one is not (see the file header).
 */
export function extremize(
  ce: ComputeEngine,
  expr: Expression,
  x: string,
  ivl: Ivl,
  direction: "min" | "max",
): Extreme | undefined {
  const deriv = ce.function("D", [expr, ce.symbol(x)]).evaluate();
  // An identically-zero derivative means expr is constant on ivl -- Wolfram's own answer
  // there picks one arbitrary point among infinitely many correct ones (verified against
  // wolframscript: `Minimize[5, x]` names a "random"-looking rational), which this file
  // has no principled way to reproduce. Decline rather than invent a different one. Checked
  // exactly (does `deriv` still mention `x`, and is what's left exactly zero), not by
  // sampling -- a symmetric non-constant function (`x^2` on `[-1, 1]`) can give equal
  // samples at two points without being constant.
  if (!containsVar(deriv, x)) {
    const d = deriv.N();
    if (d.im === 0 && d.re === 0) return undefined;
  }

  const critical = exactRealRootsOf(ce, deriv, x);
  if (critical === undefined) return undefined;

  const strictlyInside = (pt: Expression): boolean => {
    const a = pt.N().re;
    return a > ivl.lo.approx && a < ivl.hi.approx;
  };
  const candidates: Expression[] = critical.filter(strictlyInside);
  if (ivl.lo.expr !== undefined && ivl.lo.closed) candidates.push(ivl.lo.expr);
  if (ivl.hi.expr !== undefined && ivl.hi.closed) candidates.push(ivl.hi.expr);

  let best: Extreme | undefined;
  const consider = (value: Expression, point: Expression, attained: boolean): void => {
    const n = value.N();
    // +-Infinity is a legitimate candidate (an unbounded tail) -- only NaN/complex are
    // rejected here. `Number.isFinite` would also reject +-Infinity, which is exactly the
    // value an unbounded direction needs to report.
    if (n.im !== 0 || Number.isNaN(n.re)) return;
    if (best === undefined) {
      best = { value, point, attained };
      return;
    }
    const bn = best.value.N().re;
    const better = direction === "min" ? n.re < bn : n.re > bn;
    // On a tie, an ATTAINED candidate beats an unattained one (a true minimizer beats a
    // mere infimum at the same value).
    const tie = n.re === bn;
    if (better || (tie && attained && !best.attained)) best = { value, point, attained };
  };

  for (const c of candidates) consider(expr.subs({ [x]: c }).evaluate(), c, true);

  const openEnds: Array<{ end: End; side: "lo" | "hi" }> = [];
  if (ivl.lo.expr === undefined || !ivl.lo.closed) openEnds.push({ end: ivl.lo, side: "lo" });
  if (ivl.hi.expr === undefined || !ivl.hi.closed) openEnds.push({ end: ivl.hi, side: "hi" });

  for (const { end, side } of openEnds) {
    const tail = limitAt(ce, expr, x, end, side);
    if (tail === undefined) return undefined;
    if (tail.kind === "pos-inf") {
      if (direction === "max") consider(ce.symbol("PositiveInfinity"), tail.atPoint, false);
    } else if (tail.kind === "neg-inf") {
      if (direction === "min") consider(ce.symbol("NegativeInfinity"), tail.atPoint, false);
    } else {
      consider(tail.value, tail.atPoint, false);
    }
  }

  return best;
}

// ---- pulling the exact sub-expression a Recognized shape's tag names out of `expr` -----

/** The one operand `rec`'s shape is built from, read directly off the ORIGINAL `expr` --
 * exact, unlike `Recognized`'s own (structural-only) float coefficients. `undefined` when
 * `expr`'s top-level shape doesn't match what a `recognize` tag promises (kept narrow on
 * purpose: this file only ever calls it right after `recognize` returned that same tag). */
export function exactPart(expr: Expression, tag: Recognized["tag"]): Expression | undefined {
  const op = expr.operator;
  const ops = operandsOf(expr);
  switch (tag) {
    case "rational":
      return op === "Divide" && ops.length === 2 ? ops[1] : undefined;
    case "sqrt":
      if (op === "Sqrt" && ops.length === 1) return ops[0];
      if (op === "Power" && ops.length === 2) return ops[0];
      return undefined;
    case "log":
      return (op === "Ln" || op === "Log") && ops.length === 1 ? ops[0] : undefined;
    case "exp":
      return op === "Exp" && ops.length === 1 ? ops[0] : undefined;
    case "trig":
      return (op === "Sin" || op === "Cos" || op === "Tan") && ops.length === 1 ? ops[0] : undefined;
    case "poly":
      return undefined;
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

/** `rec`'s natural domain, as an `Ivl` -- `undefined` declines, `"empty"` when the domain
 * is provably empty (e.g. `Sqrt` of an always-negative quadratic). Built from EXACT zeros
 * of the exact sub-expression (`exactPart`), with only the SHAPE (how many zeros, which
 * side is which) read off `rec`'s float reconstruction. */
export function naturalDomain(
  ce: ComputeEngine,
  rec: Recognized,
  expr: Expression,
  x: string,
): Ivl | "empty" | undefined {
  switch (rec.tag) {
    case "poly":
    case "exp":
    case "rational": // a rational's poles are handled as a separate post-check, not a domain restriction
      return UNBOUNDED_IVL;
    case "sqrt": {
      const shape = signShape(rec.radicand);
      if (shape === undefined) return undefined;
      if (shape.sign === "neg") return "empty";
      // "nonpos" is a downward quadratic touching zero only at its vertex -- a single-
      // point domain, degenerate enough to decline rather than special-case.
      if (shape.sign === "nonpos") return undefined;
      if (shape.sign === "pos" || shape.sign === "nonneg" || shape.zeros.length === 0) return UNBOUNDED_IVL;
      const radicand = exactPart(expr, "sqrt");
      if (radicand === undefined) return undefined;
      const zeros = exactRealRootsOf(ce, radicand, x);
      if (zeros === undefined || zeros.length === 0 || zeros.length > 2) return undefined;
      if (zeros.length === 1) {
        const z = zeros[0]!;
        const end: End = { expr: z, approx: z.N().re, closed: true };
        // A degree-1 radicand (`shape.sign === "mixed"`, one zero): `outsideSign` says
        // which side of it is nonnegative. A degree-2 double root (`shape.sign ===
        // "nonneg"`) touches zero at its vertex and is nonnegative everywhere -- already
        // routed to the `sign === "nonneg"` branch above, so this is always the degree-1
        // case, and `outsideSign` is always defined here.
        return shape.outsideSign === 1 ? { lo: end, hi: UNBOUNDED_HI } : { lo: UNBOUNDED_LO, hi: end };
      }
      // Two distinct real zeros (shape.sign === "mixed" -- the "nonneg"/"nonpos" double-
      // root cases were already routed away above): nonneg BETWEEN them (downward
      // quadratic) is the only single-interval case; nonneg OUTSIDE them (upward) is two
      // disjoint rays -- decline.
      const [a, b] = zeros.toSorted((p, q) => p.N().re - q.N().re) as [Expression, Expression];
      const leadPositive = rec.radicand[rec.radicand.length - 1]! > 0;
      if (leadPositive) return undefined; // outside the roots: two disjoint rays
      return { lo: { expr: a, approx: a.N().re, closed: true }, hi: { expr: b, approx: b.N().re, closed: true } };
    }
    case "log": {
      const arg = exactPart(expr, "log");
      if (arg === undefined) return undefined;
      const zeros = exactRealRootsOf(ce, arg, x);
      if (zeros === undefined || zeros.length !== 1) return undefined;
      const z = zeros[0]!;
      const end: End = { expr: z, approx: z.N().re, closed: false };
      return rec.a > 0 ? { lo: end, hi: UNBOUNDED_HI } : { lo: UNBOUNDED_LO, hi: end };
    }
    case "trig":
      return undefined; // handled separately -- see optimize.ts
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

/** For `rational` only: `expr`'s exact real poles, or `undefined` to decline (`Solve`
 * wasn't exact/complete). `[]` is a proven "no real poles". */
export function realPolesOf(ce: ComputeEngine, expr: Expression, x: string): Expression[] | undefined {
  const den = exactPart(expr, "rational");
  if (den === undefined) return undefined;
  return exactRealRootsOf(ce, den, x);
}

/** Does any of `poles` sit strictly inside, or exactly on a CLOSED end of, `ivl`? Either
 * way the interval isn't cleanly `expr`'s domain, so the caller should decline. */
export function polesConflict(poles: readonly Expression[], ivl: Ivl): boolean {
  for (const p of poles) {
    const a = p.N().re;
    if (a > ivl.lo.approx && a < ivl.hi.approx) return true;
    if (ivl.lo.closed && a === ivl.lo.approx) return true;
    if (ivl.hi.closed && a === ivl.hi.approx) return true;
  }
  return false;
}

/**
 * The full pipeline for one recognized, in-scope shape: natural domain -> intersect with
 * the caller's interval -> (rational only) pole check -> `extremize`. `undefined` declines
 * at any step. Trig is EXCLUDED here on purpose (see the file header) -- callers route it
 * to their own MinValue/MaxValue-only handling instead.
 */
export function optimizeRecognized(
  ce: ComputeEngine,
  rec: Recognized,
  expr: Expression,
  x: string,
  given: Ivl,
  direction: "min" | "max",
): Extreme | undefined {
  if (rec.tag === "trig") return undefined;
  const natural = naturalDomain(ce, rec, expr, x);
  if (natural === undefined || natural === "empty") return undefined;
  const ivl = intersectIvl(natural, given);
  if (!feasible(ivl)) return undefined;
  if (rec.tag === "rational") {
    const poles = realPolesOf(ce, expr, x);
    if (poles === undefined) return undefined;
    if (poles.length > 0) {
      // Unconstrained (still the whole line on both sides): a real pole splits the domain
      // into more than one interval -- out of scope. Constrained: fine, as long as none
      // falls inside (or on a closed end of) the interval actually being optimized over.
      const unconstrained = given.lo.expr === undefined && given.hi.expr === undefined;
      if (unconstrained || polesConflict(poles, ivl)) return undefined;
    }
  }
  return extremize(ce, expr, x, ivl, direction);
}

// Re-exported so `optimize.ts` and `nminmax.ts` can classify a call's expression without a
// second import of function-properties.ts.
export { recognize, type Recognized };
