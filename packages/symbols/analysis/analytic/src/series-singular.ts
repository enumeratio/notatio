import type { EvalOptions } from "@notatio/ce-patches";
import { type Engine, type Expr, extendHead, integerAt, operandsOf, symbolNameOf } from "@notatio/engine";

// `Series` where compute-engine's Taylor rule has no answer: it leaves `Derivative` coefficients at
// a singular point (E_n and MeijerG at 0, ₂F̃₁ at 1) or for a head with no derivative
// (FallingFactorial). Each is a finite rewrite; anything outside its conditions goes on to native.

/** The most terms of one sum a call builds. */
const MAX_ORDER = 40;
const DEFAULT_ORDER = 5;

interface Call {
  readonly f: Expr;
  readonly x: string;
  readonly variable: Expr;
  readonly point: Expr;
  readonly order: number;
}

const sum = (terms: readonly Expr[], ce: Engine): Expr =>
  terms.length === 1 ? terms[0]! : ce.function("Add", [...terms]);

const product = (factors: readonly Expr[], ce: Engine): Expr =>
  factors.length === 0 ? ce.One : factors.length === 1 ? factors[0]! : ce.function("Multiply", [...factors]);

/** The integer an operand's value is, after evaluating it (`b₁ − b₂` of equal symbols is 0). */
const integerValue = (e: Expr): number | undefined => integerAt(e.evaluate());

const isNonpositiveInteger = (e: Expr): boolean => {
  const k = integerValue(e);
  return k !== undefined && k <= 0;
};

const times = (ce: Engine, a: Expr, b: Expr | number): Expr =>
  ce.function("Multiply", [a, typeof b === "number" ? ce.number(b) : b]);

const plus = (ce: Engine, a: Expr, k: number): Expr => ce.function("Add", [a, ce.number(k)]).evaluate();

const minus = (ce: Engine, a: Expr, b: Expr): Expr => ce.function("Subtract", [a, b]).evaluate();

const gamma = (ce: Engine, a: Expr): Expr => ce.function("Gamma", [a]);

/** `c · base^k`, without the power at k = 0. */
const term = (ce: Engine, c: Expr, base: Expr, k: number): Expr =>
  k === 0 ? c : times(ce, c, ce.function("Power", [base, ce.number(k)]));

/** `[c₀, …, c_last]`, the coefficients of pFq(upper; lower; σz) in z. */
function hypergeometricTerms(
  ce: Engine,
  upper: readonly Expr[],
  lower: readonly Expr[],
  sign: number,
  last: number,
): Expr[] {
  const terms: Expr[] = [ce.One];
  for (let k = 0; k < last; k++) {
    const numerator = product([terms[k]!, ...upper.map((a) => plus(ce, a, k)), ce.number(sign)], ce);
    const denominator = product([ce.number(k + 1), ...lower.map((b) => plus(ce, b, k))], ce);
    terms.push(ce.function("Divide", [numerator, denominator]).evaluate());
  }
  return terms;
}

/** `(x)ₙ` falling, `n` a literal, is the polynomial `x(x−1)⋯(x−n+1)`, which native expands. */
function fallingFactorialProduct(ce: Engine, { f, x }: Call): Expr | undefined {
  const [u, m] = operandsOf(f);
  const n = m && integerAt(m);
  if (u === undefined || !u.has(x) || n === undefined || n < 1 || n > MAX_ORDER) return undefined;
  return product(
    Array.from({ length: n }, (_, i) => (i === 0 ? u : ce.function("Subtract", [u, ce.number(i)]))),
    ce,
  );
}

/**
 * E_n(x) at 0 (DLMF 8.19.8, 8.19.10). Off the integers: Γ(1−n)x^(n−1) + Σ (−x)ᵏ/(k!(n−1−k)).
 * At a positive integer n the k = n−1 term is (−x)^(n−1)/(n−1)!·(ψ(n) − ln x) instead.
 */
function expIntegralSeries(ce: Engine, { f, x, variable, point, order }: Call): Expr | undefined {
  const [n, z] = operandsOf(f);
  if (n === undefined || z === undefined || symbolNameOf(z) !== x || n.has(x) || !point.isSame(0)) return undefined;
  const integer = integerValue(n);
  if (integer !== undefined && (integer < 1 || integer > MAX_ORDER)) return undefined;

  const terms: Expr[] = [];
  let factorial = 1;
  for (let k = 0; k <= order; k++) {
    if (k > 0) factorial *= k;
    if (integer !== undefined && k === integer - 1) continue;
    const denominator = ce.function("Subtract", [n, ce.number(k + 1)]).evaluate();
    const coefficient = ce
      .function("Divide", [ce.number(k % 2 === 0 ? 1 : -1), times(ce, denominator, factorial)])
      .evaluate();
    terms.push(term(ce, coefficient, variable, k));
  }
  if (integer === undefined) {
    terms.push(times(ce, gamma(ce, minus(ce, ce.One, n)), ce.function("Power", [variable, minus(ce, n, ce.One)])));
  } else {
    const k = integer - 1;
    let lead = 1;
    const harmonic: Expr[] = [];
    for (let i = 1; i <= k; i++) {
      lead *= -i;
      harmonic.push(ce.box(["Rational", 1, i]));
    }
    const psi = sum([...harmonic, ce.box(["Negate", "EulerGamma"]), ce.box(["Negate", ["Ln", x]])], ce);
    // Past the order the logarithm's term is inside the remainder.
    if (k <= order) {
      terms.push(term(ce, times(ce, ce.box(["Rational", 1, lead]), psi), variable, k));
    }
  }
  terms.push(ce.function("BigO", [ce.function("Power", [variable, ce.number(order + 1)])]));
  return sum(terms, ce);
}

/**
 * MeijerG at 0 by Slater's theorem (DLMF 16.17.2): Σ_h z^(b_h) times a pFq, for p ≤ q and no two of
 * b₁…b_m differing by an integer (else there are logarithms).
 */
function meijerGSeries(ce: Engine, { f, x, variable, point, order }: Call): Expr | undefined {
  const [aList, bList, z] = operandsOf(f);
  if (aList === undefined || bList === undefined || z === undefined || symbolNameOf(z) !== x) return undefined;
  if (!point.isSame(0) || aList.has(x) || bList.has(x)) return undefined;
  const [aHead, aTail] = operandsOf(aList).map((l) => operandsOf(l));
  const [bHead, bTail] = operandsOf(bList).map((l) => operandsOf(l));
  if (!aHead || !aTail || !bHead || !bTail) return undefined;
  const a = [...aHead, ...aTail];
  const b = [...bHead, ...bTail];
  const [n, p, m, q] = [aHead.length, a.length, bHead.length, b.length];
  if (m < 1 || p > q) return undefined;
  for (let h = 0; h < m; h++) {
    for (let j = 0; j < m; j++) if (j !== h && integerValue(minus(ce, b[j]!, b[h]!)) !== undefined) return undefined;
    // a_k − b_h a positive integer pinches the contour: G is not defined there.
    for (let k = 0; k < n; k++) {
      const gap = integerValue(minus(ce, a[k]!, b[h]!));
      if (gap !== undefined && gap > 0) return undefined;
    }
  }

  const terms: Expr[] = [];
  for (let h = 0; h < m; h++) {
    const bh = b[h]!;
    const shift = (c: Expr) => plus(ce, minus(ce, bh, c), 1); // 1 + b_h − c
    const lower = b.filter((_, j) => j !== h).map(shift);
    if (lower.some(isNonpositiveInteger)) return undefined;
    const top = [
      ...b.slice(0, m).flatMap((bj, j) => (j === h ? [] : [gamma(ce, minus(ce, bj, bh))])),
      ...a.slice(0, n).map((ak) => gamma(ce, shift(ak))),
    ];
    const bottom = [
      ...b.slice(m).map((bj) => gamma(ce, shift(bj))),
      ...a.slice(n).map((ak) => gamma(ce, minus(ce, ak, bh))),
    ];
    const factor = ce.function("Divide", [product(top, ce), product(bottom, ce)]).evaluate();
    // A real exponent b_h counts toward the order, as for a power of x; a symbolic one does not.
    const real = bh.im === 0 && Number.isFinite(bh.re) ? bh.re : 0;
    const last = Math.floor(order - real);
    if (last > MAX_ORDER) return undefined;
    if (last >= 0) {
      const sign = (((p - m - n) % 2) + 2) % 2 === 0 ? 1 : -1;
      hypergeometricTerms(ce, a.map(shift), lower, sign, last).forEach((c, k) => {
        const power = ce.function("Power", [variable, plus(ce, bh, k)]);
        terms.push(ce.function("Multiply", [times(ce, factor, c).evaluate(), power]));
      });
    }
    terms.push(ce.function("BigO", [ce.function("Power", [variable, plus(ce, bh, Math.max(last + 1, 0))])]));
  }
  return sum(terms, ce);
}

/**
 * ₂F̃₁(a, b; c; x) at x = 1 by the connection formula (DLMF 15.8.4), s = c − a − b off the integers:
 * π/sin(πs) · [₂F̃₁(a, b; 1−s; w)/(Γ(c−a)Γ(c−b)) − wˢ ₂F̃₁(c−a, c−b; 1+s; w)/(Γ(a)Γ(b))], w = 1−x.
 * Numeric parameters only: an integer s has logarithms.
 */
function hypergeometricAtOne(ce: Engine, { f, x, variable, point, order }: Call): Expr | undefined {
  const [a, b, c, z] = operandsOf(f);
  if (!a || !b || !c || !z || symbolNameOf(z) !== x || integerAt(point) !== 1) return undefined;
  if ([a, b, c].some((e) => e.symbols.length > 0 || e.im !== 0 || !Number.isFinite(e.re))) return undefined;
  const s = minus(ce, c, ce.function("Add", [a, b]));
  if (integerValue(s) !== undefined) return undefined;
  const sValue = s.N().re;
  const branchLast = Math.floor(order - sValue);
  if (!Number.isFinite(sValue) || branchLast > MAX_ORDER) return undefined;
  const ca = minus(ce, c, a);
  const cb = minus(ce, c, b);
  const step = ce.function("Subtract", [variable, ce.One]); // x − 1 = −w

  const terms: Expr[] = [];
  const connect = ce.function("Divide", [ce.Pi, ce.function("Sin", [ce.function("Multiply", [ce.Pi, s])])]);
  /** One of the two sums; a parameter pair at a pole of Γ makes its factor 0. */
  const group = (
    upper: readonly [Expr, Expr],
    poles: readonly [Expr, Expr],
    lower: Expr,
    last: number,
    sign: number,
    power: Expr | undefined,
  ): void => {
    if (last < 0 || poles.some(isNonpositiveInteger)) return;
    const factor = ce
      .function("Divide", [
        times(ce, connect, sign),
        product([...poles.map((e) => gamma(ce, e)), gamma(ce, lower)], ce),
      ])
      .evaluate();
    // (−1)ᵏ turns the powers of w into powers of x − 1.
    hypergeometricTerms(ce, upper, [lower], -1, last).forEach((coefficient, k) => {
      const value = times(ce, factor, coefficient).evaluate();
      terms.push(term(ce, power ? times(ce, value, power) : value, step, k));
    });
  };
  group([a, b], [ca, cb], minus(ce, ce.One, s), order, 1, undefined);
  const w = ce.function("Subtract", [ce.One, variable]);
  const branch = ce.function("Power", [w, s]);
  group([ca, cb], [a, b], plus(ce, s, 1), branchLast, -1, branch);

  // The first exponent left out, on either sum.
  const branchNext = Math.max(branchLast + 1, 0);
  const exponent = !poles(a, b) && sValue + branchNext < order + 1 ? plus(ce, s, branchNext) : ce.number(order + 1);
  terms.push(ce.function("BigO", [ce.function("Power", [step, exponent])]));
  return sum(terms, ce);
}

/** Whether 1/(Γ(a)Γ(b)) vanishes, which drops the branch sum. */
const poles = (a: Expr, b: Expr): boolean => isNonpositiveInteger(a) || isNonpositiveInteger(b);

const REWRITES: Readonly<Record<string, (ce: Engine, call: Call) => Expr | undefined>> = {
  ExpIntegralE: expIntegralSeries,
  MeijerG: meijerGSeries,
  Hypergeometric2F1Regularized: hypergeometricAtOne,
};

export function declareSeriesSingular(ce: Engine): void {
  const native = ce.lookupDefinition("Series");
  if (native === undefined || !("operator" in native)) return;
  const before = native.operator.evaluate;
  extendHead(ce, "Series", {
    evaluate: (ops: readonly Expr[], options: EvalOptions) => {
      const [f, variable, point, orderOp] = ops;
      const x = variable && symbolNameOf(variable);
      if (f === undefined || !x || point === undefined) return before?.(ops, options);
      const order = orderOp === undefined ? DEFAULT_ORDER : Math.floor(orderOp.N().re);
      if (!(order >= 0) || order > MAX_ORDER) return before?.(ops, options);
      const call: Call = { f, x, variable, point, order };
      if (f.operator === "FallingFactorial") {
        const polynomial = fallingFactorialProduct(ce, call);
        return before?.(polynomial === undefined ? ops : [polynomial, ...ops.slice(1)], options);
      }
      const series = REWRITES[f.operator]?.(ce, call)?.evaluate();
      if (series === undefined || !series.isValid) return before?.(ops, options);
      return options.numericApproximation ? series.N() : series;
    },
  });
}
