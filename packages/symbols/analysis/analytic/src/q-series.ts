import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { extendHead } from "@notatio/engine";
import {
  atDigits,
  bigRealOperand,
  bigResult,
  DOUBLE_DIGITS,
  exceedsDoublePrecision,
  abs,
  add,
  type Cx,
  cexp,
  cx,
  div,
  mul,
  scale,
  sub,
  type EvalOptions,
  isFiniteNum,
  isRealInt,
  numberResult,
  wantsNumber,
} from "@notatio/ce-patches";
import { qFactorialBig } from "./q-factorial-big.ts";

// The q-series heads: QPochhammer(a, q, n), QFactorial(n, q), QBinomial(n, k, q).
// Wolfram names all three; compute-engine has none of them (`ce.lookupDefinition`
// returns undefined for each — checked before writing this).
//
// Every finite case is built from exact boxed arithmetic (Add/Multiply/Power/Subtract),
// never floating point, so an exact rational a/q/coefficient stays exact and a symbolic
// q gives back a genuine polynomial that `Expand` can open up. QBinomial in particular
// uses the Gaussian-binomial Pascal recurrence
//   C(n,k)_q = C(n-1,k-1)_q + q^k C(n-1,k)_q,   C(n,0)_q = C(n,n)_q = 1,
// rather than [n]_q! / ([k]_q! [n-k]_q!): that quotient is exact numerically, but for
// symbolic q it's a division `Expand` alone won't cancel down to a polynomial. The
// recurrence only ever adds and multiplies, so it never needs to.
//
// QFactorial at a non-integer real n has no finite product; it is the q-Gamma function, which
// `qFactorialBig` evaluates for N(…) (real q > 0). Integer n stays the exact product above.
//
// Only the infinite q-Pochhammer product (n = PositiveInfinity) forces a numeric
// limit — it has no exact closed form in general, so it's numeric-only and requires
// |q| < 1 for convergence.

/**
 * The longest finite product multiplied out: `N(QBinomial)` for an integer k, and
 * `QPochhammer(a, q, n)` for an integer n (n = 1e5 ran past 90 s; 2000 factors take about 1 s).
 */
const MAX_PRODUCT = 2000;

/**
 * The largest n whose `QFactorial(n, q)` or `QBinomial(n, k, q)` is expanded in boxed arithmetic
 * at box time. Both build a polynomial in q row by row, so the cost grows with n² (n = 100 takes
 * about 1 s, n = 400 about 12 s); past it the call stays held.
 */
const MAX_EXPANDED_ORDER = 100;

/** [k]_q = 1 + q + ... + q^(k-1), k ≥ 1. */
function qInteger(ce: ComputeEngine, k: number, q: Expression): Expression {
  const terms: Expression[] = [ce.One];
  for (let j = 1; j < k; j++) terms.push(ce.function("Power", [q, ce.number(j)]));
  return terms.length === 1 ? terms[0] : ce.function("Add", terms).evaluate();
}

/** [n]_q! = product_{k=1}^n [k]_q, n ≥ 0 (empty product at n = 0). */
function qFactorialExpr(ce: ComputeEngine, n: number, q: Expression): Expression {
  let r: Expression = ce.One;
  for (let k = 1; k <= n; k++) r = ce.function("Multiply", [r, qInteger(ce, k, q)]).evaluate();
  return r;
}

/** The Gaussian binomial, via the Pascal-like recurrence described above. */
function qBinomialExpr(ce: ComputeEngine, n: number, k: number, q: Expression): Expression {
  if (k < 0 || k > n) return ce.Zero;
  let row: Expression[] = [ce.One];
  for (let i = 1; i <= n; i++) {
    const next: Expression[] = [ce.One];
    for (let j = 1; j < i; j++) {
      const term2 = ce.function("Multiply", [ce.function("Power", [q, ce.number(j)]), row[j]]).evaluate();
      next.push(ce.function("Add", [row[j - 1], term2]).evaluate());
    }
    next.push(ce.One);
    row = next;
  }
  return row[k];
}

/** (a; q)_n = product_{k=0}^{n-1} (1 - a q^k), n ≥ 0 (empty product at n = 0). */
function qPochhammerFinite(ce: ComputeEngine, a: Expression, q: Expression, n: number): Expression {
  let r: Expression = ce.One;
  for (let k = 0; k < n; k++) {
    const qPowK = k === 0 ? ce.One : ce.function("Power", [q, ce.number(k)]);
    const term = ce.function("Subtract", [ce.One, ce.function("Multiply", [a, qPowK]).evaluate()]);
    r = ce.function("Multiply", [r, term]).evaluate();
  }
  return r;
}

/** The infinite q-Pochhammer product, |q| < 1: (a; q)_∞ = lim_{n→∞} (a; q)_n. */
function qPochhammerInfinite(
  a: { re: number; im: number },
  q: { re: number; im: number },
): {
  re: number;
  im: number;
} {
  let r = cx(1, 0);
  let qk = cx(1, 0);
  // The terms shrink geometrically once |q| < 1, so a fixed cap comfortably reaches
  // double-precision convergence without needing a tolerance tied to |a|.
  for (let k = 0; k < 100_000; k++) {
    r = mul(r, sub(cx(1, 0), mul(a, qk)));
    qk = mul(qk, q);
    if (abs(qk) < 1e-17) break;
  }
  return r;
}

/** q^z for a real q > 0. */
const qPower = (q: number, z: Cx) => cexp(scale(z, Math.log(q)));

/**
 * The q-binomial at a complex (n, k) and a real 0 < q < 1, as the ratio of infinite products
 * (q^(k+1);q)(q^(n-k+1);q) / ((q;q)(q^(n+1);q)); a real q > 1 reflects to 1/q, where
 * [n k]_q = q^(k(n-k)) [n k]_(1/q).
 */
function qBinomialContinued(n: Cx, k: Cx, q: number): Cx {
  if (q > 1) {
    const inverse = qBinomialContinued(n, k, 1 / q);
    return mul(qPower(q, mul(k, sub(n, k))), inverse);
  }
  const base = cx(q);
  const one = cx(1);
  const product = (z: Cx) => qPochhammerInfinite(qPower(q, z), base);
  const top = mul(product(add(k, one)), product(add(sub(n, k), one)));
  const bottom = mul(qPochhammerInfinite(base, base), product(add(n, one)));
  return div(top, bottom);
}

/**
 * ∏_{j<k} (1 - q^(n-j)) / (1 - q^(j+1)) for a non-negative integer k, in boxed arithmetic so an
 * exact operand stays exact until `N`; q = 1 is the limit ∏ (n-j)/(j+1). `undefined` at a zero
 * denominator (q a root of unity).
 */
function qBinomialProduct(ce: ComputeEngine, n: Expression, k: number, q: Expression): Expression | undefined {
  const unit = q.re === 1 && q.im === 0;
  let result: Expression = ce.One;
  for (let j = 0; j < k; j++) {
    const top = unit
      ? ce.function("Subtract", [n, ce.number(j)])
      : ce.function("Subtract", [ce.One, ce.function("Power", [q, ce.function("Subtract", [n, ce.number(j)])])]);
    const bottom = unit
      ? ce.number(j + 1)
      : ce.function("Subtract", [ce.One, ce.function("Power", [q, ce.number(j + 1)])]).evaluate();
    if (bottom.is(0)) return undefined;
    result = ce.function("Multiply", [result, ce.function("Divide", [top, bottom])]).evaluate();
  }
  return result;
}

export function declareQSeries(ce: ComputeEngine): void {
  // QPochhammer has no Expand example in the backlog, so a plain `evaluate` handler
  // is enough — unlike QFactorial/QBinomial below. (compute-engine's `declare` only
  // attaches one of `canonical` or `evaluate` per head; supplying both silently
  // drops `evaluate`, confirmed by inspecting `operatorDefinition.evaluate` — so
  // the finite and infinite cases share this one hook rather than splitting.)
  ce.declare("QPochhammer", {
    signature: "(broadcastable<complex>, broadcastable<complex>, broadcastable<integer | infinity>) -> number",
    evaluate: (ops: readonly Expression[], options: EvalOptions) => {
      const a = ops[0];
      const q = ops[1];
      const n = ops[2];
      if (a === undefined || q === undefined || n === undefined) return undefined;
      if (isRealInt(n) && n.re >= 0) return n.re <= MAX_PRODUCT ? qPochhammerFinite(ce, a, q, n.re) : undefined;
      // The infinite product: numeric-only, and only where it converges (|q| < 1).
      if (n.isInfinity && n.re > 0) {
        if (!wantsNumber(ops, options) || !isFiniteNum(a) || !isFiniteNum(q)) return undefined;
        if (Math.hypot(q.re, q.im) >= 1) return undefined; // diverges; stay symbolic
        return numberResult(ce, qPochhammerInfinite({ re: a.re, im: a.im }, { re: q.re, im: q.im }));
      }
      return undefined; // negative or symbolic n: not implemented, stays symbolic
    },
  });

  // QFactorial and QBinomial use `canonical` instead: it runs at box time regardless
  // of what wraps the call, so `Expand(QFactorial(3, q))` sees the Multiply-of-Adds
  // tree to expand. An `evaluate`-only handler never fires there — `Expand` reads its
  // operand's canonical form without forcing `.evaluate()` on it first, so a custom
  // head with only `evaluate` would come back opaque (confirmed: adding `evaluate`
  // alongside `canonical` in one declare is a no-op, see the QPochhammer comment above;
  // QFactorial's fractional-n `evaluate` is attached afterwards, with `extendHead`).
  ce.declare("QFactorial", {
    signature: "(broadcastable<real>, broadcastable<complex>) -> number",
    canonical: (ops: readonly Expression[]) => {
      const n = ops[0];
      const q = ops[1];
      if (n === undefined || q === undefined) return null;
      if (isRealInt(n) && n.re >= 0 && n.re <= MAX_EXPANDED_ORDER) return qFactorialExpr(ce, n.re, q);
      // Any other n (non-integer, negative, symbolic) is a held canonical call: `evaluate` below
      // can reach it, and a symbolic k no longer leaves the call non-canonical.
      return ce._fn("QFactorial", [n.canonical, q.canonical]);
    },
  });

  // Canonical handles the integer n; the numeric q-Gamma continuation is an evaluate on top of it.
  extendHead(ce, "QFactorial", {
    evaluate: (ops: readonly Expression[], options: EvalOptions) => {
      const [n, q] = ops;
      if (n === undefined || q === undefined || !wantsNumber(ops, options)) return undefined;
      if (n.im !== 0 || q.im !== 0 || !Number.isFinite(n.re) || !Number.isFinite(q.re)) return undefined;
      // Past a double's digits at the engine's; at a double's, a double's worth, boxed as a double.
      if (exceedsDoublePrecision(ce, options.numericApproximation)) {
        const [bn, bq] = [bigRealOperand(ce, n), bigRealOperand(ce, q)];
        const value = bn === undefined || bq === undefined ? undefined : qFactorialBig(bn, bq, ce.precision);
        return value === undefined ? undefined : bigResult(ce, value);
      }
      const value = atDigits(DOUBLE_DIGITS + 5, () =>
        qFactorialBig(ce.bignum(n.re), ce.bignum(q.re), DOUBLE_DIGITS + 5),
      );
      if (value === undefined) return undefined;
      // Past the double range toNumber() is ±Infinity or 0: no value, so the call stays held.
      const double = value.toNumber();
      return Number.isFinite(double) && (double !== 0 || value.isZero()) ? ce.number(double) : undefined;
    },
  });

  ce.declare("QBinomial", {
    signature: "(broadcastable<complex>, broadcastable<complex>, broadcastable<complex>) -> number",
    canonical: (ops: readonly Expression[]) => {
      const n = ops[0];
      const k = ops[1];
      const q = ops[2];
      if (n === undefined || k === undefined || q === undefined) return null;
      if (isRealInt(n) && n.re >= 0 && n.re <= MAX_EXPANDED_ORDER && isRealInt(k))
        return qBinomialExpr(ce, n.re, k.re, q);
      // Held but canonical for any other (n, k): symbolic, non-integer or negative.
      return ce._fn("QBinomial", [n.canonical, k.canonical, q.canonical]);
    },
  });
  // N(QBinomial(n, k, q)) away from integer (n, k): a non-negative integer k is a finite product, any
  // other k the q-Gamma ratio, at a real q > 0 and a double's digits.
  extendHead(ce, "QBinomial", {
    evaluate: (ops: readonly Expression[], options: EvalOptions) => {
      const [n, k, q] = ops;
      if (n === undefined || k === undefined || q === undefined || !wantsNumber(ops, options)) return undefined;
      if (![n, k, q].every(isFiniteNum)) return undefined;
      if (isRealInt(k) && k.re >= 0) {
        return k.re <= MAX_PRODUCT ? qBinomialProduct(ce, n, k.re, q)?.N() : undefined;
      }
      if (q.im !== 0 || !(q.re > 0) || q.re === 1 || exceedsDoublePrecision(ce, options.numericApproximation)) {
        return undefined;
      }
      const value = qBinomialContinued({ re: n.re, im: n.im }, { re: k.re, im: k.im }, q.re);
      return Number.isFinite(value.re) && Number.isFinite(value.im) ? numberResult(ce, value) : undefined;
    },
  });
}
