import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf, symbolNameOf } from "@notatio/engine";
import { specialFunctionRange } from "./function-range.ts";
import { quadraticCurvature } from "./quadratic-optimum.ts";
import { symbolicFrequencyPeriod, trigSumPeriod } from "./trig-period.ts";

// The Wolfram `Function*` property family (FunctionDomain, FunctionRange,
// FunctionMonotonicity, FunctionConvexity, FunctionSign, FunctionInjective,
// FunctionSurjective, FunctionSingularities, FunctionDiscontinuities,
// FunctionAnalytic, FunctionMeromorphic, FunctionPeriod), for an ELEMENTARY
// expression in one real variable.
//
// Every head is built on ONE shared classifier (`recognize`, below): it walks the
// expression and, when it can, reduces it to one of a small closed set of shapes --
// a polynomial, a rational function P/Q, sqrt/log of an affine-or-quadratic argument,
// exp of an affine argument, or sin/cos/tan of an affine argument. Each shape carries
// exact, real coefficients, so every fact this file states about it (domain, sign,
// monotonicity, ...) is a closed-form calculus fact about that shape, not a heuristic.
//
// Anything the classifier does not recognize -- another symbol (multivariate),
// a transcendental composed with something other than an affine/quadratic argument,
// a denominator or radicand of degree > 2 that is not a bare monomial, a non-affine
// Log argument, complex domains -- makes `recognize` return `undefined`, and every
// head declined below leaves the call unevaluated rather than guess. See each
// head's reference entry for the precise list of what is and isn't covered.

const MAX_DEGREE = 8;

// ---- plain-number polynomial arithmetic (ascending coefficients) -------------------

/** Drop trailing zero coefficients so `coeffs.length - 1` is the true degree
 * (`[0]` for the identically-zero polynomial, `.length === 0` never occurs). */
function trim(coeffs: readonly number[]): number[] {
  const c = coeffs.slice();
  while (c.length > 1 && c[c.length - 1] === 0) c.pop();
  return c;
}

function addPoly(a: readonly number[], b: readonly number[]): number[] {
  const n = Math.max(a.length, b.length);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push((a[i] ?? 0) + (b[i] ?? 0));
  return trim(out);
}

function mulPoly(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = Array.from({ length: a.length + b.length - 1 }, () => 0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j]! += a[i]! * b[j]!;
  return trim(out);
}

function derivPoly(coeffs: readonly number[]): number[] {
  if (coeffs.length <= 1) return [0];
  return trim(coeffs.slice(1).map((c, i) => c * (i + 1)));
}

function degreeOf(coeffs: readonly number[]): number {
  const t = trim(coeffs);
  return t.length === 1 && t[0] === 0 ? -1 : t.length - 1;
}

// ---- reading a real coefficient polynomial in `x` out of a boxed expression --------

/** Is `expr` exactly the bare symbol named `x`? */
const isSym = (expr: Expression, x: string): boolean => symbolNameOf(expr) === x;

/** Does `expr` mention the symbol named `x` anywhere in its tree? Exported for
 * `optimize-core.ts`, which needs the same free-variable test when parsing an interval
 * constraint's endpoints. */
export function containsVar(expr: Expression, x: string): boolean {
  if (symbolNameOf(expr) === x) return true;
  return operandsOf(expr).some((o) => containsVar(o, x));
}

/** Does `expr` mention any symbol OTHER than `x`? A guard: our whole approach is
 * built and verified for one real variable, closed-form numeric coefficients --
 * anything with a second symbol (another variable, or a named constant like `Pi`
 * we do not special-case) declines rather than risk a wrong answer. */
function hasForeignSymbol(expr: Expression, x: string): boolean {
  const name = symbolNameOf(expr);
  if (name !== undefined) return name !== x;
  return operandsOf(expr).some((o) => hasForeignSymbol(o, x));
}

/**
 * `isNumberLiteral` lives on compute-engine's NARROWED expression interface (like
 * `.ops`/`.symbol` — see `@notatio/engine`'s header comment); `Expression` is
 * an alias for the public `Expression` union, which doesn't carry it. Read it
 * structurally rather than casting to the internal type.
 */
const isNumberLiteral = (expr: Expression): boolean => (expr as { isNumberLiteral?: unknown }).isNumberLiteral === true;

/** A subtree with no occurrence of `x` reduces to a plain number by construction
 * (no foreign symbols reach here — `hasForeignSymbol` gates the caller), so a
 * numeric evaluation is exact rather than a guess. */
function constantValue(expr: Expression): number | undefined {
  try {
    const v = expr.N();
    return isNumberLiteral(v) && v.im === 0 && Number.isFinite(v.re) ? v.re : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Coefficients of `expr` as a polynomial in `x` (ascending, `coeffs[i]` is the
 * coefficient of `x^i`), built from `Add`/`Subtract`/`Negate`/`Multiply`/integer
 * `Power`/a constant `Divide`. `undefined` when `expr` is not recognizably such a
 * polynomial (an unsupported head, a non-integer or negative exponent, a
 * denominator that itself depends on `x`, or a degree above `MAX_DEGREE`).
 */
export function polyOf(expr: Expression, x: string, depth = 0): number[] | undefined {
  if (depth > 64) return undefined;
  if (!containsVar(expr, x)) {
    const c = constantValue(expr);
    return c === undefined ? undefined : [c];
  }
  if (symbolNameOf(expr) === x) return [0, 1];
  const op = expr.operator;
  const ops = operandsOf(expr);
  if (op === "Negate" && ops.length === 1) {
    const p = polyOf(ops[0]!, x, depth + 1);
    return p?.map((c) => -c);
  }
  if (op === "Add") {
    let acc: number[] = [0];
    for (const o of ops) {
      const p = polyOf(o, x, depth + 1);
      if (p === undefined) return undefined;
      acc = addPoly(acc, p);
    }
    return acc;
  }
  if (op === "Subtract" && ops.length === 2) {
    const a = polyOf(ops[0]!, x, depth + 1);
    const b = polyOf(ops[1]!, x, depth + 1);
    if (a === undefined || b === undefined) return undefined;
    return addPoly(
      a,
      b.map((c) => -c),
    );
  }
  if (op === "Multiply") {
    let acc: number[] = [1];
    for (const o of ops) {
      const p = polyOf(o, x, depth + 1);
      if (p === undefined) return undefined;
      acc = mulPoly(acc, p);
      if (degreeOf(acc) > MAX_DEGREE) return undefined;
    }
    return acc;
  }
  if (op === "Power" && ops.length === 2) {
    const n = ops[1]!;
    if (!isNumberLiteral(n) || n.im !== 0 || !Number.isInteger(n.re) || n.re < 0) return undefined;
    if (n.re > MAX_DEGREE) return undefined;
    const base = polyOf(ops[0]!, x, depth + 1);
    if (base === undefined) return undefined;
    let acc: number[] = [1];
    for (let i = 0; i < n.re; i++) {
      acc = mulPoly(acc, base);
      if (degreeOf(acc) > MAX_DEGREE) return undefined;
    }
    return acc;
  }
  if (op === "Divide" && ops.length === 2) {
    if (containsVar(ops[1]!, x)) return undefined; // a genuine rational, not a polynomial
    const denomC = constantValue(ops[1]!);
    const num = polyOf(ops[0]!, x, depth + 1);
    if (denomC === undefined || denomC === 0 || num === undefined) return undefined;
    return num.map((c) => c / denomC);
  }
  return undefined;
}

// ---- the recognizer -----------------------------------------------------------------

export type Recognized =
  | { readonly tag: "poly"; readonly coeffs: readonly number[] }
  | { readonly tag: "rational"; readonly num: readonly number[]; readonly den: readonly number[] }
  | { readonly tag: "sqrt"; readonly radicand: readonly number[] }
  | { readonly tag: "log"; readonly a: number; readonly b: number }
  | { readonly tag: "exp"; readonly a: number; readonly b: number }
  | {
      readonly tag: "trig";
      readonly fn: "Sin" | "Cos" | "Tan";
      readonly a: number;
      readonly b: number;
    };

/** Classify `expr` as a function of `x` into one of the shapes above, or decline
 * (`undefined`) when it is multivariate, or built from anything outside the small
 * vocabulary this file understands. This is the single entry point every head below
 * calls before doing anything else. */
export function recognize(expr: Expression, x: string): Recognized | undefined {
  if (hasForeignSymbol(expr, x) || !containsVar(expr, x)) return undefined;

  const poly = polyOf(expr, x);
  if (poly !== undefined) return { tag: "poly", coeffs: poly };

  const op = expr.operator;
  const ops = operandsOf(expr);

  if (op === "Divide" && ops.length === 2) {
    const num = polyOf(ops[0]!, x);
    const den = polyOf(ops[1]!, x);
    if (num !== undefined && den !== undefined && degreeOf(den) >= 1) return { tag: "rational", num, den };
    return undefined;
  }
  if (op === "Power" && ops.length === 2) {
    const n = ops[1]!;
    if (isNumberLiteral(n) && n.im === 0 && Number.isInteger(n.re) && n.re < 0) {
      const base = polyOf(ops[0]!, x);
      if (base !== undefined && degreeOf(base) >= 1 && -n.re <= MAX_DEGREE) {
        let den: number[] = [1];
        for (let i = 0; i < -n.re; i++) den = mulPoly(den, base);
        return { tag: "rational", num: [1], den };
      }
      return undefined;
    }
    // Even root: Power(base, 1/2), a Sqrt spelled out.
    if (isNumberLiteral(n) && n.im === 0 && n.re === 0.5) {
      const radicand = polyOf(ops[0]!, x);
      if (radicand !== undefined && degreeOf(radicand) >= 1 && degreeOf(radicand) <= 2)
        return { tag: "sqrt", radicand };
    }
    return undefined;
  }
  if (op === "Sqrt" && ops.length === 1) {
    const radicand = polyOf(ops[0]!, x);
    if (radicand !== undefined && degreeOf(radicand) >= 1 && degreeOf(radicand) <= 2) return { tag: "sqrt", radicand };
    return undefined;
  }
  if ((op === "Ln" || op === "Log") && ops.length === 1) {
    const arg = polyOf(ops[0]!, x);
    if (arg !== undefined && degreeOf(arg) === 1) return { tag: "log", a: arg[1]!, b: arg[0]! };
    return undefined;
  }
  if (op === "Exp" && ops.length === 1) {
    const arg = polyOf(ops[0]!, x);
    if (arg !== undefined && degreeOf(arg) === 1) return { tag: "exp", a: arg[1]!, b: arg[0]! };
    return undefined;
  }
  if ((op === "Sin" || op === "Cos" || op === "Tan") && ops.length === 1) {
    const arg = polyOf(ops[0]!, x);
    if (arg !== undefined && degreeOf(arg) === 1) return { tag: "trig", fn: op, a: arg[1]!, b: arg[0]! };
    return undefined;
  }
  return undefined;
}

// ---- sign/root shape of a degree <= 2 polynomial (or a bare monomial) -------------

/**
 * The real zero set and sign shape of a polynomial the classifier above can produce
 * as a denominator or a sqrt/log argument: degree 0, 1, 2, or a bare monomial `c*x^n`
 * of any degree (only the `Power` path in `recognize`/`polyOf` produces those, and
 * their sign is elementary). `undefined` for anything else (a genuine higher-degree
 * polynomial with more than one term) — the caller declines rather than guess.
 *
 * `sign` is the shape ignoring the finite zero set already reported:
 *  - "pos"/"neg": never zero, one constant sign (0 or 2 conjugate-complex roots).
 *  - "nonneg"/"nonpos": one double real root where it touches zero, constant sign elsewhere.
 *  - "mixed": `zeros` splits the line into regions of opposite sign; `outsideSign` is
 *    the sign for x beyond the LAST zero (and, symmetrically, its negation for x
 *    below the FIRST zero when there are two zeros — see `signAt` below).
 */
export interface SignShape {
  readonly zeros: readonly number[]; // ascending, deduplicated
  readonly sign: "pos" | "neg" | "nonneg" | "nonpos" | "mixed";
  readonly outsideSign?: 1 | -1;
  /** Each zero in closed form, aligned with `zeros`, when the polynomial's coefficients are
   * rational (`zeros` itself is the double, for ordering and interval tests). */
  readonly exact?: readonly ExactZero[];
}

/** The zero `(p + s * Sqrt(rad)) / q`, with `p`, `rad` and `q` integers and `s` one of -1, 0, 1. */
interface ExactZero {
  readonly p: number;
  readonly s: -1 | 0 | 1;
  readonly rad: number;
  readonly q: number;
}

/** Largest denominator tried when reading a coefficient list as rationals (`x^2/2 - 1`). */
const MAX_COEFFICIENT_DENOMINATOR = 1000;
/** Integer coefficients up to this keep the discriminant exact in a double. */
const MAX_EXACT_COEFFICIENT = 2 ** 20;

/** `coeffs` scaled by the smallest `q` that makes them all integers (the zeros do not
 * change), or `undefined` when no `q` up to `MAX_COEFFICIENT_DENOMINATOR` does. */
function integerCoefficients(coeffs: readonly number[]): number[] | undefined {
  for (let q = 1; q <= MAX_COEFFICIENT_DENOMINATOR; q++) {
    const scaled = coeffs.map((c) => c * q);
    if (scaled.every((c) => Math.abs(c - Math.round(c)) < 1e-9 * Math.max(1, Math.abs(c)))) {
      const ints = scaled.map(Math.round);
      return ints.every((c) => Math.abs(c) <= MAX_EXACT_COEFFICIENT) ? ints : undefined;
    }
  }
  return undefined;
}

/** The exact zeros of a degree 1 or 2 polynomial (ascending, as `signShape`'s `zeros`), or
 * `undefined` when its coefficients are not rational. Zeros of a quadratic beyond the
 * discriminant `b^2 - 4ac` stay symbolic: `x^2 - 2` has zeros `+-Sqrt(2)`, not `+-1.4142...`. */
function exactZerosOf(coeffs: readonly number[]): ExactZero[] | undefined {
  const ints = integerCoefficients(coeffs);
  if (ints === undefined) return undefined;
  if (ints.length === 2) return [{ p: -ints[0]!, s: 0, rad: 0, q: ints[1]! }];
  const [c, b, a] = ints as [number, number, number];
  const rad = b * b - 4 * a * c;
  if (rad < 0) return [];
  if (rad === 0) return [{ p: -b, s: 0, rad: 0, q: 2 * a }];
  // `(-b - Sqrt(rad)) / 2a` is the smaller zero when `a > 0`, the larger when `a < 0`.
  const lowSign = a > 0 ? -1 : 1;
  return [
    { p: -b, s: lowSign, rad, q: 2 * a },
    { p: -b, s: -lowSign as -1 | 1, rad, q: 2 * a },
  ];
}

/** Zero `i` of `shape` as an exact expression (an integer, a `Rational`, or a quadratic
 * surd such as `-Sqrt(2)`), or its double when the shape has no closed form. */
function zeroExpr(ce: ComputeEngine, shape: SignShape, i: number): Expression | number {
  // A double discriminant of exactly 0 can differ from the rational one by rounding: then no closed form.
  const e = shape.exact?.length === shape.zeros.length ? shape.exact[i] : undefined;
  if (e === undefined) return shape.zeros[i]!;
  const root = Math.sqrt(e.rad);
  const surd = e.s === 0 || Number.isInteger(root) ? undefined : ce.function("Sqrt", [e.rad]);
  const numerator: Expression =
    surd === undefined
      ? ce.number(e.p + e.s * (e.s === 0 ? 0 : root))
      : ce.function("Add", [e.p, ce.function("Multiply", [e.s, surd])]);
  return ce.function("Divide", [numerator, e.q]).evaluate();
}

/** Exported for `optimize-core.ts`: the same degree <= 2 (or bare monomial) sign/root
 * shape, used there ONLY for structural decisions (how many real zeros, which side is
 * unbounded) -- never for the numeric VALUE of an answer, which always comes back out of
 * the original exact expression via compute-engine's own `D`/`Solve`/`Limit`/`subs`. */
export function signShape(coeffs: readonly number[]): SignShape | undefined {
  const c = trim(coeffs);
  const d = degreeOf(c);
  if (d < 0) return undefined; // identically zero: not a meaningful denominator/radicand
  if (d === 0) return { zeros: [], sign: c[0]! > 0 ? "pos" : "neg" };
  if (d === 1) {
    const [b, a] = c as [number, number];
    return { zeros: [-b / a], sign: "mixed", outsideSign: a > 0 ? 1 : -1, exact: exactZerosOf(c) };
  }
  if (d === 2) {
    const [cc, b, a] = c as [number, number, number];
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return { zeros: [], sign: a > 0 ? "pos" : "neg" };
    const sq = Math.sqrt(disc);
    const r1 = (-b - sq) / (2 * a);
    const r2 = (-b + sq) / (2 * a);
    const lo = Math.min(r1, r2);
    const hi = Math.max(r1, r2);
    const exact = exactZerosOf(c);
    if (disc === 0) return { zeros: [lo], sign: a > 0 ? "nonneg" : "nonpos", exact };
    return { zeros: [lo, hi], sign: "mixed", outsideSign: a > 0 ? 1 : -1, exact };
  }
  // Higher degree: only a bare monomial c*x^d (everything below the top coefficient
  // zero) has elementary, provable sign behaviour.
  if (c.slice(0, d).every((v) => v === 0)) {
    const lead = c[d]!;
    if (d % 2 === 0) return { zeros: [0], sign: lead > 0 ? "nonneg" : "nonpos" };
    return { zeros: [0], sign: "mixed", outsideSign: lead > 0 ? 1 : -1 };
  }
  return undefined;
}

/** The vertex value (extremum) of a genuine (degree-2) quadratic `a*x^2+b*x+c`. */
function vertexValue(coeffs: readonly number[]): number {
  const [c, b, a] = trim(coeffs) as [number, number, number];
  return c - (b * b) / (4 * a);
}

// ---- building boxed conditions from a sign shape ----------------------------------

/** `x` restricted to where `shape`'s polynomial is nonzero: `Or` of the open
 * intervals between (and beyond) its zeros. `undefined`/no zeros renders `True`. */
function conditionNonzero(ce: ComputeEngine, x: string, shape: SignShape): Expression {
  if (shape.zeros.length === 0) return ce.symbol("True");
  const zs = shape.zeros.map((_, i) => zeroExpr(ce, shape, i));
  const parts: Expression[] = [ce.function("Less", [x, zs[0]!])];
  for (let i = 0; i + 1 < zs.length; i++) parts.push(ce.function("Less", [zs[i]!, x, zs[i + 1]!]));
  parts.push(ce.function("Less", [zs[zs.length - 1]!, x]));
  return ce.function("Or", parts);
}

/**
 * `x` restricted to where `shape`'s polynomial has the wanted sign — `>= 0` (sqrt's
 * domain) or `> 0` (log's), or their complements (`<= 0` / `< 0`, for singularities).
 * Built directly from the closed-form shape, so every branch is a provable fact
 * about that specific quadratic/monomial rather than a numeric search.
 */
function conditionSign(
  ce: ComputeEngine,
  x: string,
  shape: SignShape,
  want: "nonneg" | "pos" | "nonpos" | "neg",
): Expression {
  const strict = want === "pos" || want === "neg";
  const positive = want === "nonneg" || want === "pos";
  if (shape.sign === "pos") return ce.symbol(positive ? "True" : "False");
  if (shape.sign === "neg") return ce.symbol(positive ? "False" : "True");
  if (shape.sign === "nonneg" || shape.sign === "nonpos") {
    const matches = (shape.sign === "nonneg") === positive;
    // The wanted sign is the opposite one: the polynomial reaches it only at its touch point
    // (`Sqrt(-x^2)` is real only at 0, so its domain is `x == 0`), and never strictly.
    if (!strict) return matches ? ce.symbol("True") : ce.function("Equal", [x, zeroExpr(ce, shape, 0)]);
    // Strict: everywhere except the single touch point.
    return matches ? conditionNonzero(ce, x, shape) : ce.symbol("False");
  }
  // "mixed": one or two zeros, with a known sign on the outermost region(s).
  const wantOutside = shape.outsideSign === (positive ? 1 : -1);
  const le = strict ? "Less" : "LessEqual";
  if (shape.zeros.length === 1) {
    const z = zeroExpr(ce, shape, 0);
    return wantOutside ? ce.function(le, [z, x]) : ce.function(le, [x, z]);
  }
  const lo = zeroExpr(ce, shape, 0);
  const hi = zeroExpr(ce, shape, 1);
  return wantOutside
    ? ce.function("Or", [ce.function(le, [x, lo]), ce.function(le, [hi, x])])
    : ce.function(le, [lo, x, hi]);
}

// ---- domain -------------------------------------------------------------------------

/** `undefined` = decline. `isAll` = the domain is every real (needed by monotonicity,
 * convexity and sign, which Wolfram only answers definitively over the whole line). */
export function domainOf(
  ce: ComputeEngine,
  rec: Recognized,
  x: string,
): { readonly expr: Expression; readonly isAll: boolean } | undefined {
  switch (rec.tag) {
    case "poly":
      return { expr: ce.symbol("True"), isAll: true };
    case "rational": {
      const shape = signShape(rec.den);
      if (shape === undefined) return undefined;
      if (shape.zeros.length === 0) return { expr: ce.symbol("True"), isAll: true };
      return { expr: conditionNonzero(ce, x, shape), isAll: false };
    }
    case "sqrt": {
      const shape = signShape(rec.radicand);
      if (shape === undefined) return undefined;
      const expr = conditionSign(ce, x, shape, "nonneg");
      return { expr, isAll: shape.sign === "pos" || shape.sign === "nonneg" };
    }
    case "log": {
      const shape = signShape([rec.b, rec.a]);
      if (shape === undefined) return undefined;
      return { expr: conditionSign(ce, x, shape, "pos"), isAll: false };
    }
    case "exp":
      return { expr: ce.symbol("True"), isAll: true };
    case "trig":
      if (rec.fn !== "Tan") return { expr: ce.symbol("True"), isAll: true };
      // Tan(a x + b) excludes a x + b = pi/2 + k*pi — a countable set, not a finite
      // union of intervals, so this is genuinely outside FunctionDomain's interval
      // vocabulary; decline rather than approximate it as "True".
      return undefined;
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

// ---- range --------------------------------------------------------------------------

/**
 * Range of `k / (A x² + B x + C)` over its real domain, from the denominator's range:
 * with A > 0 (else negate k and the denominator) it is [v, ∞) minus 0, v = (4AC − B²)/(4A), so
 *   D = B² − 4AC > 0 (v < 0):  k > 0 gives y ≤ k/v or y > 0;  k < 0 gives y < 0 or y ≥ k/v;
 *   D = 0:                     y has the sign of k;
 *   D < 0 (v > 0):             k > 0 gives 0 < y ≤ k/v;  k < 0 gives k/v ≤ y < 0.
 * The coefficients must be rational so D and k/v are exact integers over integers.
 */
function reciprocalQuadraticRange(
  ce: ComputeEngine,
  k: number,
  den: readonly number[],
  y: string,
): Expression | undefined {
  const scaled = integerCoefficients([k, ...trim(den)]);
  if (scaled === undefined || scaled.length !== 4) return undefined;
  let [K, C, B, A] = scaled as [number, number, number, number];
  if (A < 0) [K, C, B, A] = [-K, -C, -B, -A];
  const D = B * B - 4 * A * C;
  if (Math.abs(D) > Number.MAX_SAFE_INTEGER || Math.abs(4 * A * K) > Number.MAX_SAFE_INTEGER) return undefined;
  if (D === 0) return ce.function("Less", K > 0 ? [0, y] : [y, 0]);
  // k / v = 4 A K / (4 A C − B²) = −4 A K / D
  const g = ce.function("Divide", [-4 * A * K, D]).evaluate();
  if (D > 0) {
    return K > 0
      ? ce.function("Or", [ce.function("LessEqual", [y, g]), ce.function("Less", [0, y])])
      : ce.function("Or", [ce.function("Less", [y, 0]), ce.function("LessEqual", [g, y])]);
  }
  return K > 0
    ? ce.function("And", [ce.function("Less", [0, y]), ce.function("LessEqual", [y, g])])
    : ce.function("And", [ce.function("LessEqual", [g, y]), ce.function("Less", [y, 0])]);
}

export function rangeOf(ce: ComputeEngine, rec: Recognized, y: string): Expression | undefined {
  switch (rec.tag) {
    case "poly": {
      const d = degreeOf(rec.coeffs);
      if (d <= 0) return undefined; // a constant function's "range" isn't worth guessing at
      if (d % 2 === 1) return ce.symbol("True"); // odd degree: unbounded both ways, onto R
      if (d === 2) {
        const [, , a] = trim(rec.coeffs) as [number, number, number];
        const v = vertexValue(rec.coeffs);
        return a > 0 ? ce.function("LessEqual", [v, y]) : ce.function("LessEqual", [y, v]);
      }
      return undefined; // even degree > 2: no general closed-form extremum here
    }
    case "rational": {
      if (degreeOf(rec.num) !== 0) return undefined; // only a constant numerator
      const k = rec.num[0]!;
      if (k === 0) return undefined;
      if (degreeOf(rec.den) === 1) return ce.function("Or", [ce.function("Less", [y, 0]), ce.function("Less", [0, y])]);
      return degreeOf(rec.den) === 2 ? reciprocalQuadraticRange(ce, k, rec.den, y) : undefined;
    }
    case "sqrt": {
      const d = degreeOf(rec.radicand);
      if (d === 1) return ce.function("LessEqual", [0, y]);
      const [, , a] = trim(rec.radicand) as [number, number, number];
      const shape = signShape(rec.radicand);
      if (shape === undefined) return undefined;
      const v = vertexValue(rec.radicand);
      if (shape.zeros.length === 2) {
        // Two real roots: a > 0 gives two unbounded rays (range [0, ∞)); a < 0 gives
        // a bounded interval between them, peaking at the vertex (range [0, sqrt(v)]).
        return a > 0 ? ce.function("LessEqual", [0, y]) : ce.function("LessEqual", [0, y, ce.function("Sqrt", [v])]);
      }
      // No real roots (disc < 0): defined on all of R, a > 0 forced (else nowhere
      // real), minimum at the vertex.
      return ce.function("LessEqual", [ce.function("Sqrt", [v]), y]);
    }
    case "log":
      return ce.symbol("True");
    case "exp":
      return ce.function("Less", [0, y]);
    case "trig":
      if (rec.fn === "Tan") return ce.symbol("True");
      return ce.function("LessEqual", [-1, y, 1]);
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

// ---- monotonicity / convexity / sign: a value, a proven failure, or a decline ---------

/** `1`/`-1`/`0`: the property holds over all of R. `"indeterminate"`: PROVEN to fail (or the
 * function is not defined on all of R). `undefined`: neither is provable here -- decline. */
export type Trend = 1 | -1 | 0 | "indeterminate";

/** Whether the function is defined at every real: `false` is a proof (a real pole, a real
 * point outside a sqrt or log, a tangent pole), `undefined` is a decline. */
export function definedEverywhere(rec: Recognized): boolean | undefined {
  switch (rec.tag) {
    case "poly":
    case "exp":
      return true;
    case "trig":
      return rec.fn !== "Tan"; // Tan has poles at pi/2 + k pi
    case "rational": {
      const shape = provenShape(rec.den);
      return shape === undefined ? undefined : shape.zeros.length === 0;
    }
    case "sqrt": {
      const shape = provenShape(rec.radicand);
      return shape === undefined ? undefined : shape.sign === "pos" || shape.sign === "nonneg";
    }
    case "log":
      return provenShape([rec.b, rec.a]) === undefined ? undefined : false; // a linear argument is negative somewhere
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

/** `signShape` when its zero set is certified: the coefficients are rational, so the discriminant
 * and every sign are exact integers (a double discriminant a rounding away from 0 proves nothing). */
function provenShape(coeffs: readonly number[]): SignShape | undefined {
  const t = trim(coeffs);
  const d = degreeOf(t);
  if (d < 0) return undefined;
  if (d >= 1 && integerCoefficients(t) === undefined) return undefined;
  const shape = signShape(t);
  if (shape === undefined || d !== 2) return shape;
  const [c, b, a] = integerCoefficients(t) as [number, number, number];
  const disc = b * b - 4 * a * c;
  const zeros = disc < 0 ? 0 : disc === 0 ? 1 : 2;
  return shape.zeros.length === zeros ? shape : undefined;
}

/** The trend of `coeffs`' sign over all of R, by what `provenShape` certifies: a constant sign
 * gives it, a sign change at a simple root (or an odd degree, whose ends differ in sign) gives
 * `"indeterminate"`, anything else (an even-degree polynomial with several terms) declines. */
function polySignTrend(coeffs: readonly number[]): Trend | undefined {
  const t = trim(coeffs);
  const d = degreeOf(t);
  if (d < 0) return 0;
  if (d >= 1 && integerCoefficients(t) === undefined) return undefined;
  if (d % 2 === 1) return "indeterminate";
  // An even polynomial whose terms all share a sign (x⁴ + 3x²) keeps it: every power is ≥ 0.
  const nonzero = t.filter((c) => c !== 0);
  if (
    d > 2 &&
    t.every((c, i) => i % 2 === 0 || c === 0) &&
    (nonzero.every((c) => c > 0) || nonzero.every((c) => c < 0))
  ) {
    return t[d]! > 0 ? 1 : -1;
  }
  const shape = provenShape(t);
  if (shape === undefined) return undefined;
  if (shape.sign === "pos" || shape.sign === "nonneg") return 1;
  if (shape.sign === "neg" || shape.sign === "nonpos") return -1;
  return "indeterminate"; // "mixed": the sign flips at a simple root
}

export function monotonicityOf(rec: Recognized, domainIsAll: boolean): Trend | undefined {
  if (!domainIsAll) return "indeterminate";
  switch (rec.tag) {
    case "poly": {
      const d = derivPoly(rec.coeffs);
      return degreeOf(d) < 0 ? 0 : polySignTrend(d);
    }
    case "exp":
      return rec.a > 0 ? 1 : -1;
    case "rational": {
      // f' = (N' D - N D') / D^2 and D^2 > 0 on R: f' has the sign of the numerator.
      const p = addPoly(
        mulPoly(derivPoly(rec.num), rec.den),
        mulPoly(rec.num, derivPoly(rec.den)).map((c) => -c),
      );
      return polySignTrend(p);
    }
    case "trig":
      return "indeterminate"; // Sin and Cos turn around at every extremum
    case "sqrt":
    case "log":
      return undefined; // nothing proven beyond the domain
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

export function convexityOf(rec: Recognized, domainIsAll: boolean): Trend | undefined {
  if (!domainIsAll) return "indeterminate";
  switch (rec.tag) {
    case "poly":
      return polySignTrend(derivPoly(derivPoly(rec.coeffs)));
    case "exp":
      return 1; // a^2 * exp(...) > 0 always
    case "trig":
      return "indeterminate"; // Sin and Cos are concave and convex in turn
    case "rational":
    case "sqrt":
    case "log":
      return undefined;
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

export function signOf(rec: Recognized, domainIsAll: boolean): Trend | undefined {
  if (!domainIsAll) return "indeterminate";
  switch (rec.tag) {
    case "poly":
      return polySignTrend(rec.coeffs);
    case "exp":
      return 1;
    case "sqrt":
      return 1; // the radicand is nonnegative on all of R, so the root is never negative
    case "rational": {
      // The denominator has no real zero, so one sign; the numerator's sign gives the rest.
      const n = polySignTrend(rec.num);
      const dd = polySignTrend(rec.den);
      if (n === undefined || dd === undefined || dd === "indeterminate" || dd === 0) return undefined;
      if (n === "indeterminate" || n === 0) return n;
      return (n * dd) as 1 | -1;
    }
    case "trig":
      return "indeterminate"; // Sin and Cos take both signs
    case "log":
      return undefined;
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

// ---- injective ------------------------------------------------------------------------

export function injectiveOf(rec: Recognized): boolean | undefined {
  switch (rec.tag) {
    case "poly": {
      const trend = monotonicityOf(rec, true);
      if (trend === 1 || trend === -1) return true;
      if (trend === 0) return false; // constant
      if (trend === "indeterminate") return degreeOf(rec.coeffs) >= 1 ? false : undefined;
      return undefined;
    }
    case "exp":
      return true;
    case "log":
      return true; // strictly increasing/decreasing on its whole (half-line) domain
    case "sqrt":
      return degreeOf(rec.radicand) === 1 ? true : undefined; // quadratic radicand: decline
    case "rational":
      // c / (a x + b): a Möbius-type map, injective wherever it's defined.
      return degreeOf(rec.num) === 0 && rec.num[0] !== 0 && degreeOf(rec.den) === 1 ? true : undefined;
    case "trig":
      return false; // periodic: many-to-one over the whole domain
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

// ---- surjective (onto Reals only — the one codomain these heads support) -------------

export function surjectiveOntoRealsOf(rec: Recognized): boolean | undefined {
  switch (rec.tag) {
    case "poly": {
      const d = degreeOf(rec.coeffs);
      if (d % 2 === 1) return true; // odd degree: onto R
      return d >= 0 ? false : undefined; // even degree (incl. constant): bounded below or above
    }
    case "log":
      return true;
    case "exp":
      return false; // range (0, ∞)
    case "sqrt":
      return false; // range bounded below by 0
    case "rational":
      return degreeOf(rec.num) === 0 && rec.num[0] !== 0 && degreeOf(rec.den) === 1
        ? false // never hits 0
        : undefined;
    case "trig":
      return rec.fn === "Tan" ? true : false;
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

// ---- singularities / discontinuities -------------------------------------------------

/** Where the expression fails to be (finitely) defined, as a condition in `x` —
 * `undefined` when this file can't characterise it. */
export function singularitiesOf(ce: ComputeEngine, rec: Recognized, x: string): Expression | undefined {
  switch (rec.tag) {
    case "poly":
    case "exp":
      return ce.symbol("False"); // entire: no singularities
    case "rational": {
      const shape = signShape(rec.den);
      if (shape === undefined || shape.zeros.length === 0) return ce.symbol("False");
      const equalities = shape.zeros.map((_, i) => ce.function("Equal", [x, zeroExpr(ce, shape, i)]));
      return equalities.length === 1 ? equalities[0]! : ce.function("Or", equalities);
    }
    case "sqrt": {
      const shape = signShape(rec.radicand);
      if (shape === undefined) return undefined;
      // Non-strict: Sqrt is singular not just where the radicand is negative, but
      // AT its boundary zero too (a branch point, even though the real value there
      // is defined) — confirmed against Wolfram (`FunctionSingularities[Sqrt[x],x]`
      // is `x <= 0`, not `x < 0`).
      return conditionSign(ce, x, shape, "nonpos");
    }
    case "log": {
      const shape = signShape([rec.b, rec.a]);
      if (shape === undefined) return undefined;
      return conditionSign(ce, x, shape, "nonpos");
    }
    case "trig":
      if (rec.fn === "Tan") return ce.function("Equal", [ce.function("Cos", [x]), 0]);
      return ce.symbol("False");
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

/** Same set for these shapes (no removable discontinuities arise from anything the
 * classifier recognizes — a pole is a pole, a branch cut is a branch cut). */
export const discontinuitiesOf = singularitiesOf;

// ---- analytic / meromorphic (real classifier's provable, not a full complex study) --

export function analyticOf(rec: Recognized): boolean {
  switch (rec.tag) {
    case "poly":
    case "exp":
      return true; // entire
    case "trig":
      return rec.fn !== "Tan"; // Sin/Cos entire; Tan has poles
    case "rational":
    case "sqrt":
    case "log":
      return false; // a nonconstant rational function always has a complex pole;
    // sqrt/log have a branch point — neither is entire
    default:
      return false; // Recognized's tags are exhaustive above; unreachable
  }
}

export function meromorphicOf(rec: Recognized): boolean {
  switch (rec.tag) {
    case "poly":
    case "exp":
    case "rational":
      return true;
    case "trig":
      return true; // Sin, Cos entire; Tan = Sin/Cos, a ratio of entire functions
    case "sqrt":
    case "log":
      return false; // a branch point is not a pole
    default:
      return false; // Recognized's tags are exhaustive above; unreachable
  }
}

/** Entire functions of an entire argument. */
const ENTIRE_HEADS = new Set(["Exp", "Sin", "Cos", "Sinh", "Cosh"]);
/** Each is entire / entire, so meromorphic wherever its argument is entire. */
const RATIO_HEADS = new Set(["Tan", "Cot", "Sec", "Csc", "Tanh", "Coth", "Sech", "Csch"]);

/**
 * Whether `expr` is entire, or meromorphic, in `x`, by closure: sums, products and integer
 * powers of entire functions are entire; a quotient (or negative power) of meromorphic ones is
 * meromorphic; and `Sin`, `Exp`, … of an entire argument is entire, `Tan`, `Sec`, … meromorphic.
 * `undefined` where the closure says nothing (a branch point, an essential singularity such as
 * `Exp(1/x)`, an unlisted head).
 */
function meromorphicClass(expr: Expression, x: string): "entire" | "meromorphic" | undefined {
  if (isSym(expr, x) || (isNumberLiteral(expr) && expr.im === 0)) return "entire";
  const ops = operandsOf(expr);
  const classes = ops.map((op) => meromorphicClass(op, x));
  if (classes.some((c) => c === undefined)) return undefined;
  const allEntire = classes.every((c) => c === "entire");
  const op = expr.operator;
  if (op === "Add" || op === "Subtract" || op === "Negate" || op === "Multiply")
    return allEntire ? "entire" : "meromorphic";
  if (op === "Divide" && ops.length === 2) return ops[1]!.is(0) ? undefined : "meromorphic";
  if (op === "Power" && ops.length === 2) {
    const [base, exponent] = ops as [Expression, Expression];
    // `Exp(a)` canonicalizes to `Power(E, a)`.
    if (symbolNameOf(base) === "ExponentialE" && classes[1] === "entire") return "entire";
    if (!isNumberLiteral(exponent) || exponent.im !== 0 || !Number.isInteger(exponent.re)) return undefined;
    return exponent.re >= 0 && classes[0] === "entire" ? "entire" : "meromorphic";
  }
  if (ops.length === 1 && classes[0] === "entire") {
    if (ENTIRE_HEADS.has(op)) return "entire";
    if (RATIO_HEADS.has(op)) return "meromorphic";
  }
  return undefined;
}

// ---- period -------------------------------------------------------------------------

/** `0` = provably non-periodic. `undefined` = decline. */
export function periodOf(ce: ComputeEngine, rec: Recognized): Expression | undefined {
  switch (rec.tag) {
    case "poly":
      return degreeOf(rec.coeffs) >= 1 ? ce.number(0) : undefined;
    case "rational":
    case "sqrt":
    case "log":
    case "exp":
      return ce.number(0); // monotonic-or-unbounded: a periodic function can't be
    case "trig": {
      // Exact: `Pi` (or `2*Pi`) over `|a|`, not a floating-point multiple of it.
      const basePi: Expression = rec.fn === "Tan" ? ce.symbol("Pi") : ce.function("Multiply", [2, "Pi"]);
      return ce.function("Divide", [basePi, Math.abs(rec.a)]);
    }
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

// ---- continuous (2-arg: over all of R; 3-arg: over a stated domain restriction) -----

/** A half-open-or-closed real interval; `lo`/`hi` may be `+/-Infinity` (their own
 * closedness flag is then irrelevant). Used only to decide whether a stated domain
 * restriction sits entirely inside where a recognized shape is defined AND continuous —
 * never surfaced as a MathJSON condition itself. */
interface RealInterval {
  readonly lo: number;
  readonly loClosed: boolean;
  readonly hi: number;
  readonly hiClosed: boolean;
}

const ALL_REALS: RealInterval = { lo: -Infinity, loClosed: false, hi: Infinity, hiClosed: false };

/**
 * The maximal intervals where `rec`'s shape is BOTH defined and continuous — distinct
 * from `domainOf`'s condition because a boundary can be closed-and-fine (`Sqrt`'s zero:
 * defined, one-sided-continuous there) or closed-and-broken (`Log`'s zero: undefined
 * there even though it borders the domain). `undefined` = decline (an unbounded
 * discrete exclusion set, e.g. `Tan`, or a degenerate sqrt/log shape this file doesn't
 * characterise elsewhere either).
 */
function continuousIntervalsOf(rec: Recognized): readonly RealInterval[] | undefined {
  switch (rec.tag) {
    case "poly":
    case "exp":
      return [ALL_REALS];
    case "trig":
      return rec.fn === "Tan" ? undefined : [ALL_REALS];
    case "rational": {
      const shape = signShape(rec.den);
      if (shape === undefined) return undefined;
      if (shape.zeros.length === 0) return [ALL_REALS];
      // R minus each zero: open at every zero (a pole is never included).
      const zs = shape.zeros;
      const out: RealInterval[] = [{ lo: -Infinity, loClosed: false, hi: zs[0]!, hiClosed: false }];
      for (let i = 0; i + 1 < zs.length; i++) {
        out.push({ lo: zs[i]!, loClosed: false, hi: zs[i + 1]!, hiClosed: false });
      }
      out.push({ lo: zs[zs.length - 1]!, loClosed: false, hi: Infinity, hiClosed: false });
      return out;
    }
    case "sqrt": {
      const shape = signShape(rec.radicand);
      if (shape === undefined) return undefined;
      if (shape.sign === "pos" || shape.sign === "nonneg") return [ALL_REALS];
      if (shape.sign === "neg" || shape.sign === "nonpos") return undefined; // domain empty or a single point
      // "mixed": the boundary zero(s) are CLOSED — Sqrt is defined and (one-sided)
      // continuous exactly there, only strictly beyond it is it undefined.
      if (shape.zeros.length === 1) {
        const [z] = shape.zeros;
        return shape.outsideSign === 1
          ? [{ lo: z!, loClosed: true, hi: Infinity, hiClosed: false }]
          : [{ lo: -Infinity, loClosed: false, hi: z!, hiClosed: true }];
      }
      const [lo, hi] = shape.zeros as [number, number];
      return shape.outsideSign === 1
        ? [
            { lo: -Infinity, loClosed: false, hi, hiClosed: true },
            { lo, loClosed: true, hi: Infinity, hiClosed: false },
          ]
        : [{ lo, loClosed: true, hi, hiClosed: true }];
    }
    case "log": {
      const shape = signShape([rec.b, rec.a]);
      if (shape === undefined) return undefined;
      // Always "mixed", one zero (a log's argument is linear): OPEN at the boundary —
      // Log(0) itself is undefined, unlike Sqrt's touch point.
      const [z] = shape.zeros;
      return shape.outsideSign === 1
        ? [{ lo: z!, loClosed: false, hi: Infinity, hiClosed: false }]
        : [{ lo: -Infinity, loClosed: false, hi: z!, hiClosed: false }];
    }
    default:
      return undefined; // Recognized's tags are exhaustive above; unreachable
  }
}

/** A concrete finite real value read off a subtree with no occurrence of `x` — the
 * domain restriction's bound. Mirrors `constantValue` above (not exported from here). */
function boundValue(expr: Expression, x: string): number | undefined {
  if (containsVar(expr, x)) return undefined;
  return constantValue(expr);
}

/** One relation `x <op> c` or `c <op> x`, read as a half-open-or-unbounded interval —
 * `Less`/`LessEqual`/`Greater`/`GreaterEqual`, 2-ary, or 3-ary chained (`a < x < b`). */
function oneSidedInterval(cond: Expression, x: string): Partial<RealInterval> | undefined {
  const ops = operandsOf(cond);
  const op = cond.operator;
  if (ops.length === 3 && (op === "Less" || op === "LessEqual")) {
    const [p0, p1, p2] = ops as [Expression, Expression, Expression];
    if (!isSym(p1, x)) return undefined;
    const lo = boundValue(p0, x);
    const hi = boundValue(p2, x);
    if (lo === undefined || hi === undefined) return undefined;
    const closed = op === "LessEqual";
    return { lo, loClosed: closed, hi, hiClosed: closed };
  }
  if (ops.length !== 2 || (op !== "Less" && op !== "LessEqual" && op !== "Greater" && op !== "GreaterEqual")) {
    return undefined;
  }
  const [p0, p1] = ops as [Expression, Expression];
  if (isSym(p0, x)) {
    // x <op> c
    const c = boundValue(p1, x);
    if (c === undefined) return undefined;
    if (op === "Less") return { hi: c, hiClosed: false };
    if (op === "LessEqual") return { hi: c, hiClosed: true };
    if (op === "Greater") return { lo: c, loClosed: false };
    return { lo: c, loClosed: true }; // GreaterEqual
  }
  if (isSym(p1, x)) {
    // c <op> x
    const c = boundValue(p0, x);
    if (c === undefined) return undefined;
    if (op === "Less") return { lo: c, loClosed: false };
    if (op === "LessEqual") return { lo: c, loClosed: true };
    if (op === "Greater") return { hi: c, hiClosed: false };
    return { hi: c, hiClosed: true }; // GreaterEqual
  }
  return undefined;
}

/** The domain restriction as ONE real interval — a bare relation, a 3-ary chain, or
 * `And` of two one-sided relations that together bound both sides. `undefined` =
 * decline (anything else: `Or`, `NotEqual`, a relation not in `x`, ...). */
function domainRestrictionInterval(domain: Expression, x: string): RealInterval | undefined {
  let parts: Partial<RealInterval>[];
  if (domain.operator === "And") {
    const ops = operandsOf(domain);
    if (ops.length !== 2) return undefined;
    const a = oneSidedInterval(ops[0]!, x);
    const b = oneSidedInterval(ops[1]!, x);
    if (a === undefined || b === undefined) return undefined;
    parts = [a, b];
  } else {
    const one = oneSidedInterval(domain, x);
    if (one === undefined) return undefined;
    parts = [one];
  }
  let lo = -Infinity;
  let loClosed = false;
  let hi = Infinity;
  let hiClosed = false;
  for (const p of parts) {
    if (p.lo !== undefined) {
      lo = p.lo;
      loClosed = p.loClosed ?? false;
    }
    if (p.hi !== undefined) {
      hi = p.hi;
      hiClosed = p.hiClosed ?? false;
    }
  }
  return { lo, loClosed, hi, hiClosed };
}

/** Does `outer` entirely contain `inner`, boundary-aware (an open `outer` boundary only
 * covers a matching open `inner` boundary at the same point)? */
function intervalContains(outer: RealInterval, inner: RealInterval): boolean {
  const loOk = outer.lo < inner.lo || (outer.lo === inner.lo && (outer.loClosed || !inner.loClosed));
  const hiOk = outer.hi > inner.hi || (outer.hi === inner.hi && (outer.hiClosed || !inner.hiClosed));
  return loOk && hiOk;
}

/** `FunctionContinuous(f, x)`: True iff `f` has no singularity anywhere on the reals.
 * `FunctionContinuous(f, x, domain)`: True iff the stated restriction sits entirely
 * inside one of `f`'s continuous intervals. Declines whenever the classifier, the
 * singularity set, or (3-arg) the restriction itself can't be characterised. */
function continuousOf(
  ce: ComputeEngine,
  rec: Recognized,
  x: string,
  domain: Expression | undefined,
): Expression | undefined {
  if (domain === undefined) {
    const sing = singularitiesOf(ce, rec, x);
    if (sing === undefined) return undefined;
    const isFalse = symbolNameOf(sing) === "False";
    return ce.symbol(isFalse ? "True" : "False");
  }
  const intervals = continuousIntervalsOf(rec);
  if (intervals === undefined) return undefined;
  const restriction = domainRestrictionInterval(domain, x);
  if (restriction === undefined) return undefined;
  const covered = intervals.some((iv) => intervalContains(iv, restriction));
  return ce.symbol(covered ? "True" : "False");
}

// ---- several variables, and Ramp ----------------------------------------------------------

/** The variables a property call names: a bare symbol, or a `List` of symbols. */
function variablesOf(arg: Expression | undefined): string[] | undefined {
  if (arg === undefined) return undefined;
  const bare = symbolNameOf(arg);
  if (bare !== undefined) return [bare];
  if (arg.operator !== "List") return undefined;
  const names = operandsOf(arg).map((v) => symbolNameOf(v));
  return names.length > 0 && names.every((n) => n !== undefined) ? (names as string[]) : undefined;
}

function containsAnySymbol(expr: Expression): boolean {
  return symbolNameOf(expr) !== undefined || operandsOf(expr).some(containsAnySymbol);
}

/** Is `expr` a polynomial in all of its symbols (sums, products, nonnegative integer powers, a division by a
 * nonzero number)? Such an expression is defined at every real point whatever its symbols are. */
function isPolynomialExpr(expr: Expression, depth = 0): boolean {
  if (depth > 64) return false;
  const ops = operandsOf(expr);
  if (symbolNameOf(expr) !== undefined) return true;
  if (ops.length === 0) return isNumberLiteral(expr) && expr.im === 0 && Number.isFinite(expr.re);
  const op = expr.operator;
  if (op === "Add" || op === "Subtract" || op === "Negate" || op === "Multiply") {
    return ops.every((o) => isPolynomialExpr(o, depth + 1));
  }
  if (op === "Power" && ops.length === 2) {
    const n = ops[1]!;
    return (
      isNumberLiteral(n) && n.im === 0 && Number.isInteger(n.re) && n.re >= 0 && isPolynomialExpr(ops[0]!, depth + 1)
    );
  }
  if (op === "Divide" && ops.length === 2) {
    return isPolynomialExpr(ops[0]!, depth + 1) && !containsAnySymbol(ops[1]!) && (constantValue(ops[1]!) ?? 0) !== 0;
  }
  return false;
}

// ---- several variables: a domain that is a plain condition ----------------------------------

/** Cap on the nodes read while collecting a several-variable domain's conditions. */
const MAX_DOMAIN_NODES = 256;

type Requirement = "nonzero" | "nonnegative" | "positive";

interface DomainWalk {
  readonly vars: ReadonlySet<string>;
  readonly needs: { kind: Requirement; arg: Expression }[];
  nodes: number;
}

/** Does `expr` mention one of the variables? */
function mentionsVariable(expr: Expression, vars: ReadonlySet<string>): boolean {
  const name = symbolNameOf(expr);
  if (name !== undefined) return vars.has(name);
  return operandsOf(expr).some((o) => mentionsVariable(o, vars));
}

/** Record that `arg` must be nonzero / nonnegative / positive. A constant argument is decided on the spot (a
 * satisfied one adds nothing, a violated one declines). A parameter (any other symbol) is generic, so the condition
 * is stated on the argument as written; one with no variable at all declines. */
function requireThat(walk: DomainWalk, kind: Requirement, arg: Expression): boolean {
  if (!containsAnySymbol(arg)) {
    const c = constantValue(arg);
    return c !== undefined && (kind === "nonzero" ? c !== 0 : kind === "nonnegative" ? c >= 0 : c > 0);
  }
  if (!mentionsVariable(arg, walk.vars)) return false;
  walk.needs.push({ kind, arg });
  return true;
}

/** Collect what makes `expr` defined at a real point; `false` when it is not of a form read here.
 *  - division and a negative integer power need a nonzero denominator;
 *  - `Sqrt(g)` and `g^(p/2)` need `g >= 0` (`g > 0` under a negative exponent, where `g` is also a denominator);
 *  - `Ln(g)` needs `g > 0`;
 *  - sums, products, `Negate`, `Exp`, `Sin`, `Cos` and nonnegative integer powers add their operands' needs. */
function collectNeeds(walk: DomainWalk, expr: Expression, depth = 0): boolean {
  if (depth > 32 || ++walk.nodes > MAX_DOMAIN_NODES) return false;
  const name = symbolNameOf(expr);
  if (name !== undefined) return walk.vars.has(name) || constantValue(expr) === undefined;
  const ops = operandsOf(expr);
  if (ops.length === 0) return isNumberLiteral(expr) && expr.im === 0 && Number.isFinite(expr.re);
  const inner = () => ops.every((o) => collectNeeds(walk, o, depth + 1));
  switch (expr.operator) {
    case "Add":
    case "Subtract":
    case "Negate":
    case "Multiply":
      return inner();
    case "Exp":
    case "Sin":
    case "Cos":
      return ops.length === 1 && inner();
    case "Divide":
      return ops.length === 2 && inner() && requireThat(walk, "nonzero", ops[1]!);
    case "Sqrt":
      return ops.length === 1 && inner() && requireThat(walk, "nonnegative", ops[0]!);
    case "Ln":
      return ops.length === 1 && inner() && requireThat(walk, "positive", ops[0]!);
    case "Power": {
      if (ops.length !== 2 || !collectNeeds(walk, ops[0]!, depth + 1)) return false;
      const p = containsAnySymbol(ops[1]!) ? undefined : constantValue(ops[1]!);
      if (p === undefined) return false;
      if (Number.isInteger(p)) return p >= 0 || requireThat(walk, "nonzero", ops[0]!);
      // A half-integer power is a square root; other fractional powers decline (odd roots, branch choices).
      return Number.isInteger(2 * p) && requireThat(walk, p > 0 ? "nonnegative" : "positive", ops[0]!);
    }
    default:
      return false;
  }
}

/** The factors of `arg` that must each be nonzero for the product to be: Wolfram writes `x y != 0` as
 * `x != 0 && y != 0`, and a sum or a power as one condition on itself. */
function nonzeroFactors(arg: Expression, vars: ReadonlySet<string>): Expression[] {
  if (arg.operator === "Multiply" || arg.operator === "Negate") {
    return operandsOf(arg).flatMap((o) => (mentionsVariable(o, vars) ? nonzeroFactors(o, vars) : []));
  }
  if (arg.operator === "Power") {
    const [base, exponent] = operandsOf(arg);
    const n = exponent === undefined || containsAnySymbol(exponent) ? undefined : constantValue(exponent);
    if (base !== undefined && n !== undefined && Number.isInteger(n) && n > 0) return nonzeroFactors(base, vars);
  }
  return [arg];
}

/**
 * `FunctionDomain` over several variables: the conjunction of what every division, root and logarithm in `expr`
 * needs, each stated on the argument as written (no solving for a variable), in Wolfram's shape: `!= 0` per factor, `>= 0`, `> 0`. `undefined` declines.
 */
function multivariateDomain(ce: ComputeEngine, expr: Expression, vars: readonly string[]): Expression | undefined {
  const walk: DomainWalk = { vars: new Set(vars), needs: [], nodes: 0 };
  if (!collectNeeds(walk, expr)) return undefined;
  const seen = new Set<string>();
  const conditions: Expression[] = [];
  const add = (key: string, make: () => Expression) => {
    if (seen.has(key)) return;
    seen.add(key);
    conditions.push(make());
  };
  for (const { kind, arg } of walk.needs) {
    if (kind === "nonzero") {
      for (const factor of nonzeroFactors(arg, walk.vars)) {
        add(`nonzero ${JSON.stringify(factor.json)}`, () => ce.function("NotEqual", [factor, 0]));
      }
    } else {
      add(`${kind} ${JSON.stringify(arg.json)}`, () =>
        ce.function(kind === "positive" ? "Greater" : "GreaterEqual", [arg, 0]),
      );
    }
  }
  if (conditions.length === 0) return ce.symbol("True");
  return conditions.length === 1 ? conditions[0]! : ce.function("And", conditions);
}

/** `Tan(arg)` is undefined where `arg = Pi/2 + k Pi`, so its domain is `1/2 + arg/Pi` not an integer, the form
 * Wolfram writes. `arg` is read off the expression, so its coefficients stay exact. */
function tanDomain(ce: ComputeEngine, expr: Expression): Expression {
  const arg = operandsOf(expr)[0]!;
  const shifted = ce.function("Add", [ce.function("Rational", [1, 2]), ce.function("Divide", [arg, ce.symbol("Pi")])]);
  return ce.function("NotElement", [shifted, ce.symbol("Integers")]);
}

/** One term of a sum that is `c * Ramp(a x + b)`: `Ramp(x) = max(0, x)` is zero for `x <= 0` and `x` after. */
interface RampTerm {
  readonly c: number;
  readonly a: number;
  readonly b: number;
}

/** Cap on the terms of a `Ramp` sum read for monotonicity (each adds one breakpoint). */
const MAX_RAMP_TERMS = 8;

function rampTermOf(term: Expression, x: string): RampTerm | undefined {
  const ops = operandsOf(term);
  let c = 1;
  let ramp: Expression | undefined;
  if (term.operator === "Ramp") ramp = term;
  else if (term.operator === "Negate" && ops.length === 1 && ops[0]!.operator === "Ramp") {
    c = -1;
    ramp = ops[0]!;
  } else if (term.operator === "Multiply") {
    const ramps = ops.filter((o) => o.operator === "Ramp");
    if (ramps.length !== 1) return undefined;
    ramp = ramps[0]!;
    for (const o of ops) {
      if (o === ramp) continue;
      const v = containsVar(o, x) ? undefined : constantValue(o);
      if (v === undefined) return undefined;
      c *= v;
    }
  }
  if (ramp === undefined || operandsOf(ramp).length !== 1) return undefined;
  const arg = polyOf(operandsOf(ramp)[0]!, x);
  return arg !== undefined && degreeOf(arg) === 1 ? { c, a: arg[1]!, b: arg[0]! } : undefined;
}

/** The summands of `expr` (through `Add`, `Subtract` and `Negate`, which a lazy head's operands leave as written),
 * each with the sign it carries. */
function signedTerms(expr: Expression, sign: 1 | -1 = 1, depth = 0): { term: Expression; sign: 1 | -1 }[] {
  const ops = operandsOf(expr);
  if (depth > 16) return [{ term: expr, sign }];
  if (expr.operator === "Add") return ops.flatMap((o) => signedTerms(o, sign, depth + 1));
  if (expr.operator === "Subtract" && ops.length === 2) {
    return [...signedTerms(ops[0]!, sign, depth + 1), ...signedTerms(ops[1]!, -sign as 1 | -1, depth + 1)];
  }
  if (expr.operator === "Negate" && ops.length === 1) return signedTerms(ops[0]!, -sign as 1 | -1, depth + 1);
  return [{ term: expr, sign }];
}

/** `p(x) + sum c_i Ramp(a_i x + b_i)` with `p` of degree at most 1 and at least one `Ramp`, within `MAX_RAMP_TERMS`. */
function rampSum(expr: Expression, x: string): { linear: number[]; ramps: RampTerm[] } | undefined {
  const ramps: RampTerm[] = [];
  let linear: number[] = [0];
  for (const { term, sign } of signedTerms(expr)) {
    const r = rampTermOf(term, x);
    if (r !== undefined) {
      ramps.push({ ...r, c: sign * r.c });
      continue;
    }
    const p = polyOf(term, x);
    if (p === undefined || degreeOf(p) > 1) return undefined;
    linear = addPoly(
      linear,
      p.map((c) => sign * c),
    );
  }
  return ramps.length === 0 || ramps.length > MAX_RAMP_TERMS ? undefined : { linear, ramps };
}

/**
 * Convexity of a `Ramp` sum. `Ramp(a x + b)` is linear except at `t = -b/a`, where its slope rises by `|a|`
 * (from 0 to `a` for `a > 0`, from `a` to 0 for `a < 0`), so `c Ramp(a x + b)` adds the kink `c |a|` there and
 * the sum's slope jumps by the total kink at each `t`. Kinks at one `t` are added first (`Ramp(x) - Ramp(x)`
 * has none). All effective kinks `>= 0` is convex (`1`), all `<= 0` concave (`-1`), none linear (`0`), both
 * signs `"indeterminate"`. The coefficients are read as exact integers, or the call declines.
 */
function rampConvexity(expr: Expression, x: string): Trend | undefined {
  const sum = rampSum(expr, x);
  if (sum === undefined) return undefined;
  const { ramps } = sum;
  const scaled = integerCoefficients(ramps.flatMap((r) => [r.c, r.a, r.b]));
  if (scaled === undefined) return undefined;
  const kinks: { a: number; b: number; k: number }[] = [];
  for (let i = 0; i < ramps.length; i++) {
    const [c, a, b] = [scaled[3 * i]!, scaled[3 * i + 1]!, scaled[3 * i + 2]!];
    // The same breakpoint, -b/a = -b'/a': integers, so the cross products are exact.
    const at = kinks.find((q) => q.b * a === b * q.a);
    if (at === undefined) kinks.push({ a, b, k: c * Math.abs(a) });
    else at.k += c * Math.abs(a);
  }
  const up = kinks.some((q) => q.k > 0);
  const down = kinks.some((q) => q.k < 0);
  return up && down ? "indeterminate" : up ? 1 : down ? -1 : 0;
}

/**
 * Monotonicity of `p(x) + sum c_i Ramp(a_i x + b_i)` with `p` of degree at most 1: the function is piecewise
 * linear, with slope `p' + sum c_i a_i` over the `Ramp`s active on a piece (`a_i x + b_i > 0`). When every
 * piece's slope has one sign the answer is `1` (nondecreasing, as Wolfram answers), `-1` or `0`; slopes of both
 * signs prove it is not monotone (`"indeterminate"`). The slopes are read as exact integers over a common
 * denominator, or the call declines. `undefined` when `expr` has no `Ramp` or is not of this shape.
 */
function rampMonotonicity(expr: Expression, x: string): Trend | undefined {
  const sum = rampSum(expr, x);
  if (sum === undefined) return undefined;
  const { linear, ramps } = sum;
  const scaled = integerCoefficients([linear[1] ?? 0, ...ramps.map((r) => r.c * r.a)]);
  if (scaled === undefined) return undefined;
  const [base, ...steps] = scaled as [number, ...number[]];
  const sorted = [...new Set(ramps.map((r) => -r.b / r.a))].toSorted((p, q) => p - q);
  const probes = [
    sorted[0]! - 1,
    ...sorted.slice(1).map((t, i) => (t + sorted[i]!) / 2),
    sorted[sorted.length - 1]! + 1,
  ];
  let up = false;
  let down = false;
  for (const t of probes) {
    let slope = base;
    ramps.forEach((r, i) => {
      if (r.a * t + r.b > 0) slope += steps[i]!;
    });
    if (slope > 0) up = true;
    else if (slope < 0) down = true;
  }
  if (up && down) return "indeterminate";
  return up ? 1 : down ? -1 : 0;
}

/** `FunctionConvexity` over several variables, for a polynomial of degree at most 2 (a constant Hessian). */
function multivariateConvexity(expr: Expression, vars: readonly string[]): Trend | undefined {
  const curvature = quadraticCurvature(expr, vars);
  if (curvature === undefined) return undefined;
  return curvature === "convex" ? 1 : curvature === "concave" ? -1 : curvature === "linear" ? 0 : "indeterminate";
}

// ---- declaration ----------------------------------------------------------------------

// "indeterminate" is a proven failure (a cubic's sign changes, a parabola turns around, 1/x is
// undefined at 0), and Wolfram answers `Indeterminate` there, so do we. A decline stays unevaluated.
const trendToExpr = (ce: ComputeEngine, t: Trend | undefined): Expression | undefined =>
  t === undefined ? undefined : t === "indeterminate" ? ce.symbol("Indeterminate") : ce.number(t);

/** A `(any, symbol) -> any` head over `recognize` + `f`, declining (returning
 * `undefined`, which leaves the call unevaluated) whenever `recognize` or `f` do. */
function declareUnary(
  ce: ComputeEngine,
  name: string,
  f: (ce: ComputeEngine, rec: Recognized, x: string) => Expression | undefined,
): void {
  ce.declare(name, {
    signature: "(expression, symbol) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      if (expr === undefined || x === undefined) return undefined;
      const rec = recognize(expr, x);
      if (rec === undefined) return undefined;
      return f(ce, rec, x);
    },
  });
}

/** The range of `{f, cons}` over `x` (`FunctionRange`'s restricted form); `undefined` leaves the call unevaluated. */
export type RestrictedRange = (ce: ComputeEngine, problem: Expression, x: string, y: string) => Expression | undefined;

export function declareFunctionProperties(ce: ComputeEngine, restrictedRange?: RestrictedRange): void {
  ce.declare("FunctionDomain", {
    signature: "(expression, symbol | list<symbol>) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, varsArg] = ops;
      const vars = variablesOf(varsArg);
      if (expr === undefined || vars === undefined) return undefined;
      // A polynomial in any number of symbols is defined everywhere.
      if (isPolynomialExpr(expr)) return ce.symbol("True");
      if (vars.length > 1) return multivariateDomain(ce, expr, vars);
      const rec = recognize(expr, vars[0]!);
      if (rec === undefined) {
        // A piecewise-linear `Ramp` sum is defined everywhere.
        const ramp = !hasForeignSymbol(expr, vars[0]!) && rampSum(expr, vars[0]!) !== undefined;
        return ramp ? ce.symbol("True") : undefined;
      }
      if (rec.tag === "trig" && rec.fn === "Tan") return tanDomain(ce, expr);
      return domainOf(ce, rec, vars[0]!)?.expr;
    },
  });

  ce.declare("FunctionRange", {
    signature: "(expression, symbol, symbol) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr, yExpr] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      const y = yExpr === undefined ? undefined : symbolNameOf(yExpr);
      if (expr === undefined || x === undefined || y === undefined) return undefined;
      if (expr.operator === "List") return restrictedRange?.(ce, expr, x, y);
      const rec = recognize(expr, x);
      return rec === undefined ? specialFunctionRange(ce, expr, x, y) : rangeOf(ce, rec, y);
    },
  });

  ce.declare("FunctionMonotonicity", {
    signature: "(expression, symbol) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      if (expr === undefined || x === undefined) return undefined;
      const rec = recognize(expr, x);
      if (rec === undefined) {
        return hasForeignSymbol(expr, x) ? undefined : trendToExpr(ce, rampMonotonicity(expr, x));
      }
      const all = definedEverywhere(rec);
      return all === undefined ? undefined : trendToExpr(ce, monotonicityOf(rec, all));
    },
  });
  ce.declare("FunctionConvexity", {
    signature: "(expression, symbol | list<symbol>) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, varsArg] = ops;
      const vars = variablesOf(varsArg);
      if (expr === undefined || vars === undefined) return undefined;
      if (vars.length > 1) return trendToExpr(ce, multivariateConvexity(expr, vars));
      const rec = recognize(expr, vars[0]!);
      if (rec === undefined) {
        return hasForeignSymbol(expr, vars[0]!) ? undefined : trendToExpr(ce, rampConvexity(expr, vars[0]!));
      }
      const all = definedEverywhere(rec);
      return all === undefined ? undefined : trendToExpr(ce, convexityOf(rec, all));
    },
  });
  declareUnary(ce, "FunctionSign", (ce_, rec) => {
    const all = definedEverywhere(rec);
    return all === undefined ? undefined : trendToExpr(ce_, signOf(rec, all));
  });
  declareUnary(ce, "FunctionInjective", (ce_, rec, x) => {
    const d = domainOf(ce_, rec, x);
    if (d === undefined) return undefined;
    const b = injectiveOf(rec);
    return b === undefined ? undefined : ce_.symbol(b ? "True" : "False");
  });

  ce.declare("FunctionSurjective", {
    signature: "(expression, symbol, symbol?) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr, codomain] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      if (expr === undefined || x === undefined) return undefined;
      // Only "onto the reals" is supported — the codomain the frontier examples use.
      const codomainName = codomain === undefined ? undefined : symbolNameOf(codomain);
      if (codomain !== undefined && codomainName !== "Reals" && codomainName !== "RealNumbers") return undefined;
      const rec = recognize(expr, x);
      if (rec === undefined) return undefined;
      const b = surjectiveOntoRealsOf(rec);
      return b === undefined ? undefined : ce.symbol(b ? "True" : "False");
    },
  });

  declareUnary(ce, "FunctionSingularities", (ce_, rec, x) => singularitiesOf(ce_, rec, x));
  declareUnary(ce, "FunctionDiscontinuities", (ce_, rec, x) => discontinuitiesOf(ce_, rec, x));
  declareUnary(ce, "FunctionAnalytic", (ce_, rec) => ce_.symbol(analyticOf(rec) ? "True" : "False"));
  ce.declare("FunctionMeromorphic", {
    signature: "(expression, symbol) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      if (expr === undefined || x === undefined || hasForeignSymbol(expr, x) || !containsVar(expr, x)) return undefined;
      const rec = recognize(expr, x);
      if (rec !== undefined) return ce.symbol(meromorphicOf(rec) ? "True" : "False");
      return meromorphicClass(expr, x) === undefined ? undefined : ce.symbol("True");
    },
  });
  ce.declare("FunctionPeriod", {
    signature: "(expression, symbol) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      if (expr === undefined || x === undefined) return undefined;
      const rec = recognize(expr, x);
      if (rec !== undefined && !(rec.tag === "poly" && degreeOf(rec.coeffs) < 1)) {
        // Sin/Cos of a·x alone keep their 2π/|a|; sums and products take the lcm route below
        return periodOf(ce, rec);
      }
      return trigSumPeriod(ce, expr, x) ?? symbolicFrequencyPeriod(ce, expr, x);
    },
  });

  ce.declare("FunctionContinuous", {
    signature: "(expression, symbol, expression?) -> expression",
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const [expr, xExpr, domain] = ops;
      const x = xExpr === undefined ? undefined : symbolNameOf(xExpr);
      if (expr === undefined || x === undefined) return undefined;
      const rec = recognize(expr, x);
      if (rec === undefined) return undefined;
      return continuousOf(ce, rec, x, domain);
    },
  });
}
