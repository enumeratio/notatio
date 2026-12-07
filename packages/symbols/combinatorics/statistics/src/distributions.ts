import {
  addRandomArm,
  type Engine,
  type EvaluateOptions,
  type Expr,
  extendHead,
  integerAt,
  isNativeHead,
  nativeCanonical,
  nativeEvaluate,
  operandsOf,
  registerSampler,
  seedRandom,
  symbolNameOf,
  uniform01 as engineUniform01,
  widenSignatureKeepingNative,
} from "@notatio/engine";
import { trigExpectation } from "./trig-expectation.ts";

// The Wolfram-frontier distribution heads: Distributed, RandomVariate, EmpiricalDistribution,
// BetaDistribution, GammaDistribution, BinormalDistribution, Expectation, Probability — plus
// the siblings PDF/CDF/Mean/Variance/NormalDistribution/UniformDistribution/
// PoissonDistribution/BinomialDistribution need to answer distribution arguments. compute-engine
// already declares PDF, CDF, Mean, Variance, NormalDistribution, PoissonDistribution and
// BinomialDistribution natively (see probes in `.scratch/`), so those are EXTENDED in place —
// each new distribution kind is a branch `wrapOperator` adds ahead of the native handler,
// never a redeclaration. UniformDistribution is native too, but only accepts the bare
// `(min, max)` call; Wolfram's actual signature, `UniformDistribution[{min, max}]`, and the
// zero-argument default both error inside the native PDF/CDF/Mean — fixed once, at the
// constructor, by normalizing to the two-argument form the native handlers already answer
// correctly (see `extendUniformDistribution`).
//
// A distribution is an inert head carrying its parameters — declared with a signature and no
// `evaluate` (or, for the ones needing a default filled in, an `evaluate` that only
// normalizes the call shape and returns itself), the same pattern `@notatio/combinatorics`'
// carrier constructors use. PDF/CDF/Mean/Variance are exact wherever a closed form exists;
// Expectation/Probability recognize a handful of closed-form shapes (linear/quadratic
// polynomials in the bound variable; simple and chained relational conditions) and otherwise
// stay unevaluated rather than approximate. RandomVariate is the only head that reaches
// outside pure evaluation, into a small deterministic PRNG seeded by SeedRandom.

// --- shared numeric helpers -----------------------------------------------------------------

/** Exported for `distributions-2.ts`, which extends the same PDF/CDF/Mean/Variance/
 *  RandomVariate operators for a second wave of distribution kinds and reuses this file's
 *  numeric core rather than duplicating it. */
export const finish = (expr: Expr, options: EvaluateOptions | undefined): Expr =>
  options?.numericApproximation ? expr.N() : expr.evaluate();

/** Whether `expr`'s JSON mentions the symbol `name` — the same substring test
 *  `generalized-special.ts`'s `stillMentions` uses for a head, applied to a bound variable. */
/** Exported for `distributions-4.ts`'s affine-transform detection (`TransformedDistribution`),
 *  which needs the same "does this subexpression involve the bound variable" test. */
export const mentions = (expr: Expr, name: string): boolean => JSON.stringify(expr.json).includes(`"${name}"`);

const isConstantOf = (expr: Expr, varName: string): boolean => !mentions(expr, varName);

export const list2 = (ce: Engine, expr: Expr): [Expr, Expr] | undefined => {
  if (expr.operator !== "List") return undefined;
  const ops = operandsOf(expr);
  return ops.length === 2 ? [ops[0], ops[1]] : undefined;
};

// --- distribution kinds ----------------------------------------------------------------------

const DISCRETE_KINDS = new Set(["PoissonDistribution", "BinomialDistribution", "EmpiricalDistribution"]);

const isDistribution = (expr: Expr | undefined): boolean =>
  expr !== undefined &&
  [
    "NormalDistribution",
    "UniformDistribution",
    "PoissonDistribution",
    "BinomialDistribution",
    "BetaDistribution",
    "GammaDistribution",
    "BinormalDistribution",
    "EmpiricalDistribution",
  ].includes(expr.operator);

// Only the kinds this file itself adds go through the `wrapOperator` branches below — Normal/
// Uniform/Poisson are answered by compute-engine's own native handlers (after
// `extendUniformDistribution` below fixes its call-shape gap); Binomial's CDF at an integer
// point is the one case this file answers itself, ahead of the native handler.
const OWN_KINDS = new Set([
  "BetaDistribution",
  "GammaDistribution",
  "BinormalDistribution",
  "EmpiricalDistribution",
  "BinomialDistribution",
]);

// --- parameter extraction ---------------------------------------------------------------------

export const betaParams = (dist: Expr): [Expr, Expr] | undefined => {
  const ops = operandsOf(dist);
  return ops.length === 2 ? [ops[0], ops[1]] : undefined;
};

/** GammaDistribution(shape) defaults scale to 1; GammaDistribution(shape, scale) both given. */
export const gammaParams = (ce: Engine, dist: Expr): [Expr, Expr] | undefined => {
  const ops = operandsOf(dist);
  if (ops.length === 1) return [ops[0], ce.One];
  if (ops.length === 2) return [ops[0], ops[1]];
  return undefined;
};

interface Binormal {
  readonly mu1: Expr;
  readonly mu2: Expr;
  readonly sigma1: Expr;
  readonly sigma2: Expr;
  readonly rho: Expr;
}

/** The three call forms Wolfram's BinormalDistribution takes: `(rho)`, `({s1,s2}, rho)`, and
 *  `({mu1,mu2}, {s1,s2}, rho)` — parsed lazily rather than normalized at construction, since
 *  none of the three shapes is more canonical than the others. */
const binormalParams = (ce: Engine, dist: Expr): Binormal | undefined => {
  const ops = operandsOf(dist);
  if (ops.length === 1) {
    return { mu1: ce.Zero, mu2: ce.Zero, sigma1: ce.One, sigma2: ce.One, rho: ops[0] };
  }
  if (ops.length === 2) {
    const sigmas = list2(ce, ops[0]);
    if (sigmas === undefined) return undefined;
    return { mu1: ce.Zero, mu2: ce.Zero, sigma1: sigmas[0], sigma2: sigmas[1], rho: ops[1] };
  }
  if (ops.length === 3) {
    const mus = list2(ce, ops[0]);
    const sigmas = list2(ce, ops[1]);
    if (mus === undefined || sigmas === undefined) return undefined;
    return { mu1: mus[0], mu2: mus[1], sigma1: sigmas[0], sigma2: sigmas[1], rho: ops[2] };
  }
  return undefined;
};

const empiricalData = (dist: Expr): readonly Expr[] | undefined => {
  const ops = operandsOf(dist);
  if (ops.length !== 1 || ops[0].operator !== "List") return undefined;
  return operandsOf(ops[0]);
};

// --- UniformDistribution: fix the native call-shape gap ---------------------------------------

/**
 * compute-engine's native `UniformDistribution` only accepts `(min, max)` — Wolfram's actual
 * call, `UniformDistribution[{min, max}]`, and the zero-argument default (`{0, 1}`) both throw
 * inside the native PDF/CDF/Mean (`Error 'missing'`, confirmed empirically). Normalizing both
 * to the two-argument form here, at the constructor, fixes PDF/CDF/Mean/Variance for free —
 * their own native handlers are untouched and already correct once they see two reals.
 */
function extendUniformDistribution(ce: Engine): void {
  widenSignatureKeepingNative(
    ce,
    "UniformDistribution",
    "((list<real> | real)?, real?) -> expression<UniformDistribution>",
  );
  // A pass-through `evaluate` never runs for this constructor — same gotcha `list-stats.ts`
  // hit with Take/Tabulate (both answered through a protocol other than `evaluate`): the
  // fix there, and here, is `canonical`, which DOES get called for every construction.
  const nativeCanon = nativeCanonical(ce, "UniformDistribution");
  extendHead(ce, "UniformDistribution", {
    canonical: (ops: readonly Expr[], options) => {
      if (ops.length === 0) return ce.function("UniformDistribution", [ce.Zero, ce.One]).canonical;
      if (ops.length === 1 && ops[0].operator === "List") {
        const bounds = list2(ce, ops[0]);
        if (bounds !== undefined) {
          return ce.function("UniformDistribution", [...bounds]).canonical;
        }
      }
      return nativeCanon?.(ops, options) ?? null;
    },
  });
}

// --- PDF ---------------------------------------------------------------------------------------

const pdfOf = (ce: Engine, dist: Expr, x: Expr, options: EvaluateOptions): Expr | undefined => {
  switch (dist.operator) {
    case "BetaDistribution": {
      const params = betaParams(dist);
      if (params === undefined) return undefined;
      const [a, b] = params;
      // x^(a-1) (1-x)^(b-1) / B(a,b) — no domain clamp outside [0,1] (a documented divergence).
      const expr = ce.function("Divide", [
        ce.function("Multiply", [
          ce.function("Power", [x, ce.function("Subtract", [a, ce.One])]),
          ce.function("Power", [ce.function("Subtract", [ce.One, x]), ce.function("Subtract", [b, ce.One])]),
        ]),
        ce.function("Beta", [a, b]),
      ]);
      return finish(expr, options);
    }
    case "GammaDistribution": {
      const params = gammaParams(ce, dist);
      if (params === undefined) return undefined;
      const [k, theta] = params;
      // x^(k-1) e^(-x/theta) / (theta^k Gamma(k)) — no domain clamp outside x >= 0.
      const expr = ce.function("Divide", [
        ce.function("Multiply", [
          ce.function("Power", [x, ce.function("Subtract", [k, ce.One])]),
          ce.function("Exp", [ce.function("Negate", [ce.function("Divide", [x, theta])])]),
        ]),
        ce.function("Multiply", [ce.function("Power", [theta, k]), ce.function("Gamma", [k])]),
      ]);
      return finish(expr, options);
    }
    case "BinormalDistribution": {
      const params = binormalParams(ce, dist);
      const point = list2(ce, x);
      if (params === undefined || point === undefined) return undefined;
      const { mu1, mu2, sigma1, sigma2, rho } = params;
      const [x1, x2] = point;
      const dx1 = ce.function("Divide", [ce.function("Subtract", [x1, mu1]), sigma1]);
      const dx2 = ce.function("Divide", [ce.function("Subtract", [x2, mu2]), sigma2]);
      const oneMinusRho2 = ce.function("Subtract", [ce.One, ce.function("Power", [rho, ce.number(2)])]);
      const quadratic = ce.function("Subtract", [
        ce.function("Add", [ce.function("Power", [dx1, ce.number(2)]), ce.function("Power", [dx2, ce.number(2)])]),
        ce.function("Multiply", [ce.number(2), rho, dx1, dx2]),
      ]);
      const exponent = ce.function("Negate", [
        ce.function("Divide", [quadratic, ce.function("Multiply", [ce.number(2), oneMinusRho2])]),
      ]);
      const norm = ce.function("Multiply", [
        ce.number(2),
        ce.symbol("Pi"),
        sigma1,
        sigma2,
        ce.function("Sqrt", [oneMinusRho2]),
      ]);
      const expr = ce.function("Divide", [ce.function("Exp", [exponent]), norm]);
      return finish(expr, options);
    }
    case "EmpiricalDistribution": {
      const data = empiricalData(dist);
      if (data === undefined) return undefined;
      // The proportion of observations equal to x — a discrete empirical measure, not
      // Wolfram's smoothed/continuous kernel estimate (a documented divergence).
      const count = data.filter((d) => d.isEqual(x) === true).length;
      return ce.number([count, data.length]);
    }
    default:
      return undefined;
  }
};

// --- CDF -----------------------------------------------------------------------------------

/** The largest integer point at which a binomial CDF is expanded into its finite sum. */
const BINOMIAL_SUM_LIMIT = 32;

/** arcsin(r)/π as a rational when r is sin of a multiple of π/12 up to π/2 (CE leaves ArcSin(1/2) as it is). */
const arcSinOverPi = (ce: Engine, r: Expr): Expr | undefined => {
  const t = r.N().re;
  if (!(Math.abs(t) <= 1)) return undefined;
  const q = Math.round((Math.asin(t) / Math.PI) * 12);
  if (Math.abs(Math.asin(t) / Math.PI - q / 12) > 1e-9) return undefined;
  const exact = ce.function("Sin", [ce.function("Multiply", [ce.number([q, 12]), ce.Pi])]).evaluate();
  return exact.isEqual(r) === true ? ce.number([q, 12]) : undefined;
};

const cdfOf = (ce: Engine, dist: Expr, x: Expr, options: EvaluateOptions): Expr | undefined => {
  switch (dist.operator) {
    case "BetaDistribution": {
      const params = betaParams(dist);
      if (params === undefined) return undefined;
      const [a, b] = params;
      // I_x(a,b), clamped to [0,1] at the support boundary. The in-range branch is
      // `finish`ed BEFORE going into `If` — `If` is lazy (branches are held until picked),
      // so `N()` on the whole `If` selects a branch but does not itself push down into it;
      // the branch has to already be numeric.
      const inRange = finish(ce.function("BetaRegularized", [x, a, b]), options);
      const expr = ce.function("If", [
        ce.function("Less", [x, ce.Zero]),
        ce.Zero,
        ce.function("If", [ce.function("Less", [ce.One, x]), ce.One, inRange]),
      ]);
      return finish(expr, options);
    }
    case "GammaDistribution": {
      const params = gammaParams(ce, dist);
      if (params === undefined) return undefined;
      const [k, theta] = params;
      // P(k, x/theta) = 1 - Q(k, x/theta), compute-engine's native (two-argument)
      // `GammaRegularized` already being the upper tail Q — no need for the three-argument
      // generalized form `@notatio/analytic` adds, so this has no dependency on that
      // package having been declared. Clamped below x = 0 (same pre-`finish`-the-branch
      // reasoning as `BetaDistribution` above).
      const inRange = finish(
        ce.function("Subtract", [ce.One, ce.function("GammaRegularized", [k, ce.function("Divide", [x, theta])])]),
        options,
      );
      const expr = ce.function("If", [ce.function("Less", [x, ce.Zero]), ce.Zero, inRange]);
      return finish(expr, options);
    }
    case "EmpiricalDistribution": {
      const data = empiricalData(dist);
      if (data === undefined) return undefined;
      const count = data.filter((d) => d.isLessEqual(x) === true).length;
      return ce.number([count, data.length]);
    }
    case "BinomialDistribution": {
      // At a small integer point the CDF is the finite sum of the PDF; the native answer is the
      // equivalent BetaRegularized, which nothing downstream reduces (1 - P(X = 0) stays a beta).
      const ops = operandsOf(dist);
      const k = integerAt(x);
      if (ops.length !== 2 || k === undefined || k > BINOMIAL_SUM_LIMIT) return undefined;
      if (k < 0) return ce.Zero;
      const [n, p] = ops;
      const count = integerAt(n);
      if (count !== undefined && count <= k) return ce.One;
      const q = ce.function("Subtract", [ce.One, p]);
      const terms = Array.from({ length: k + 1 }, (_, j) =>
        ce.function("Multiply", [
          ce.function("Binomial", [n, ce.number(j)]),
          ce.function("Power", [p, ce.number(j)]),
          ce.function("Power", [q, ce.function("Subtract", [n, ce.number(j)])]),
        ]),
      );
      return finish(ce.function("Add", terms), options);
    }
    case "BinormalDistribution": {
      // At the mean the orthant probability is 1/4 + arcsin(rho)/(2 pi) (Sheppard); elsewhere
      // the CDF has no elementary closed form (Owen's T) and stays unevaluated.
      const params = binormalParams(ce, dist);
      const point = list2(ce, x);
      if (params === undefined || point === undefined) return undefined;
      if (point[0].isEqual(params.mu1) !== true || point[1].isEqual(params.mu2) !== true) return undefined;
      const turns = arcSinOverPi(ce, params.rho);
      const orthant =
        turns === undefined
          ? ce.function("Divide", [ce.function("ArcSin", [params.rho]), ce.function("Multiply", [2, ce.Pi])])
          : ce.function("Divide", [turns, 2]);
      return finish(ce.function("Add", [ce.number([1, 4]), orthant]), options);
    }
    default:
      return undefined;
  }
};

// --- Mean / Variance -------------------------------------------------------------------------

const meanOf = (ce: Engine, dist: Expr, options?: EvaluateOptions): Expr | undefined => {
  switch (dist.operator) {
    case "BetaDistribution": {
      const params = betaParams(dist);
      if (params === undefined) return undefined;
      const [a, b] = params;
      return finish(ce.function("Divide", [a, ce.function("Add", [a, b])]), options);
    }
    case "GammaDistribution": {
      const params = gammaParams(ce, dist);
      if (params === undefined) return undefined;
      const [k, theta] = params;
      return finish(ce.function("Multiply", [k, theta]), options);
    }
    case "BinormalDistribution": {
      const params = binormalParams(ce, dist);
      if (params === undefined) return undefined;
      return finish(ce.function("List", [params.mu1, params.mu2]), options);
    }
    case "EmpiricalDistribution": {
      const data = empiricalData(dist);
      if (data === undefined) return undefined;
      return finish(ce.function("Mean", [ce.function("List", [...data])]), options);
    }
    default:
      return undefined;
  }
};

const varianceOf = (ce: Engine, dist: Expr, options?: EvaluateOptions): Expr | undefined => {
  switch (dist.operator) {
    case "BetaDistribution": {
      const params = betaParams(dist);
      if (params === undefined) return undefined;
      const [a, b] = params;
      const sum = ce.function("Add", [a, b]);
      const expr = ce.function("Divide", [
        ce.function("Multiply", [a, b]),
        ce.function("Multiply", [ce.function("Power", [sum, ce.number(2)]), ce.function("Add", [sum, ce.One])]),
      ]);
      return finish(expr, options);
    }
    case "GammaDistribution": {
      const params = gammaParams(ce, dist);
      if (params === undefined) return undefined;
      const [k, theta] = params;
      return finish(ce.function("Multiply", [k, ce.function("Power", [theta, ce.number(2)])]), options);
    }
    case "BinormalDistribution": {
      const params = binormalParams(ce, dist);
      if (params === undefined) return undefined;
      const { sigma1, sigma2 } = params;
      // The marginal variances, as Wolfram's Variance of a multivariate distribution; the
      // covariance matrix is `Covariance` (`binormalCovariance`).
      return finish(
        ce.function("List", [
          ce.function("Power", [sigma1, ce.number(2)]),
          ce.function("Power", [sigma2, ce.number(2)]),
        ]),
        options,
      );
    }
    case "EmpiricalDistribution": {
      const data = empiricalData(dist);
      if (data === undefined) return undefined;
      // Population variance: the distribution's own second central moment, (n-1)/n of the sample variance.
      if (data.length < 2) return undefined;
      const sample = ce.function("Variance", [ce.function("List", [...data])]);
      return finish(ce.function("Multiply", [ce.number([data.length - 1, data.length]), sample]), options);
    }
    default:
      return undefined;
  }
};

/** Extend PDF/CDF/Mean/Variance in place with a branch for each distribution kind this file
 *  adds, ahead of whatever native (or collections' list/matrix) handler runs otherwise. */
function extendDistributionStats(ce: Engine): void {
  const attach = (
    name: "PDF" | "CDF" | "Mean" | "Variance",
    handler: (ops: readonly Expr[], options: EvaluateOptions) => Expr | undefined,
    arity: number,
  ): void => {
    const native = nativeEvaluate(ce, name);
    extendHead(ce, name, {
      evaluate: (ops: readonly Expr[], options: EvaluateOptions) => {
        if (ops.length !== arity || !OWN_KINDS.has(ops[0]?.operator ?? "")) return native?.(ops, options);
        return handler(ops, options) ?? native?.(ops, options);
      },
    });
  };

  // Widen PDF/CDF's second parameter to also take a point (`list<real>`), the shape
  // `BinormalDistribution`'s PDF needs — native only typed a scalar, since every native
  // distribution is univariate.
  for (const name of ["PDF", "CDF"] as const) {
    const returnType = name === "PDF" ? "nan | real<0..>" : "nan | real<0..1>";
    widenSignatureKeepingNative(ce, name, `(distribution, real | signed_infinity | list<real>) -> ${returnType}`);
  }

  attach("PDF", (ops, options) => pdfOf(ce, ops[0], ops[1], options), 2);
  attach("CDF", (ops, options) => cdfOf(ce, ops[0], ops[1], options), 2);
  attach("Mean", (ops, options) => meanOf(ce, ops[0], options), 1);
  attach("Variance", (ops, options) => varianceOf(ce, ops[0], options), 1);
}

// --- Distributed / Expectation / Probability --------------------------------------------------

export interface Binding {
  readonly varName: string;
  readonly dist: Expr;
}

/** Exported for `distributions-4.ts`'s `TransformedDistribution`, which needs the same
 *  `Distributed(x, dist)` parse this file already does for `Expectation`/`Probability`. */
export const bindingOf = (expr: Expr): Binding | undefined => {
  if (expr.operator !== "Distributed") return undefined;
  const ops = operandsOf(expr);
  if (ops.length !== 2) return undefined;
  const varName = symbolNameOf(ops[0]);
  if (varName === undefined) return undefined;
  return { varName, dist: ops[1] };
};

/** `Expectation(f, Distributed(x, D))`: exact for `f` linear or quadratic in `x` — `E[c] = c`,
 *  `E[x] = Mean(D)`, `E[x^2] = Variance(D) + Mean(D)^2`, extended over `Add`/`Multiply-by-
 *  constant` by linearity; `Sin`/`Cos` of a linear function through the characteristic function. Anything else stays unevaluated — no numeric approximation unless
 *  `N` is applied. */
const expectationOf = (
  ce: Engine,
  f: Expr,
  varName: string,
  dist: Expr,
  options: EvaluateOptions,
): Expr | undefined => {
  if (isConstantOf(f, varName)) return finish(f, options);
  if (symbolNameOf(f) === varName) {
    return meanOf(ce, dist, options) ?? finish(ce.function("Mean", [dist]), options);
  }
  if (f.operator === "Power") {
    const [base, exp] = operandsOf(f);
    if (symbolNameOf(base) === varName && integerAt(exp) === 2) {
      const mean = meanOf(ce, dist, options) ?? finish(ce.function("Mean", [dist]), options);
      const variance = varianceOf(ce, dist, options) ?? finish(ce.function("Variance", [dist]), options);
      if (mean === undefined || variance === undefined) return undefined;
      const expr = ce.function("Add", [variance, ce.function("Power", [mean, ce.number(2)])]);
      return finish(expr, options);
    }
    return undefined;
  }
  if (f.operator === "Sin" || f.operator === "Cos") {
    return trigExpectation(ce, f, varName, dist, options, (e) => isConstantOf(e, varName));
  }
  if (f.operator === "Add") {
    const parts = operandsOf(f).map((term) => expectationOf(ce, term, varName, dist, options));
    if (parts.some((p) => p === undefined)) return undefined;
    return finish(ce.function("Add", parts as Expr[]), options);
  }
  if (f.operator === "Multiply") {
    const ops = operandsOf(f);
    const varTerms = ops.filter((o) => mentions(o, varName));
    const constTerms = ops.filter((o) => !mentions(o, varName));
    if (varTerms.length !== 1) return undefined;
    const inner = expectationOf(ce, varTerms[0], varName, dist, options);
    if (inner === undefined) return undefined;
    const expr = ce.function("Multiply", [...constTerms, inner]);
    return finish(expr, options);
  }
  if (f.operator === "Negate") {
    const [inner] = operandsOf(f);
    const e = expectationOf(ce, inner, varName, dist, options);
    return e === undefined ? undefined : finish(ce.function("Negate", [e]), options);
  }
  return undefined;
};

/** `Probability(cond, Distributed(x, D))`, exact for `Equal`/`Less`/`LessEqual` (2- or 3-
 *  operand chain) conditions on `x` against constants, and `And` of two such conditions.
 *  `Greater`/`GreaterEqual` need no separate case — compute-engine's own canonicalization
 *  rewrites `x > k` to `Less(k, x)` before this ever sees it. */
const probabilityOf = (
  ce: Engine,
  cond: Expr,
  varName: string,
  dist: Expr,
  options: EvaluateOptions,
): Expr | undefined => {
  const discrete = DISCRETE_KINDS.has(dist.operator) || OWN_KINDS.has(dist.operator);
  const cdf = (k: Expr) => cdfOf(ce, dist, k, options) ?? finish(ce.function("CDF", [dist, k]), options);
  const pdf = (k: Expr) => pdfOf(ce, dist, k, options) ?? finish(ce.function("PDF", [dist, k]), options);

  // P(X <= k)
  const le = (k: Expr): Expr | undefined => cdf(k);
  // P(X < k) = P(X <= k) - P(X = k), the latter only nonzero for a discrete distribution.
  const lt = (k: Expr): Expr | undefined => {
    const F = cdf(k);
    if (F === undefined) return undefined;
    if (!discrete) return F;
    const p = pdf(k);
    return p === undefined ? undefined : finish(ce.function("Subtract", [F, p]), options);
  };

  const asBound = (a: Expr, b: Expr): { k: Expr; varOnLeft: boolean } | undefined => {
    if (symbolNameOf(a) === varName && isConstantOf(b, varName)) return { k: b, varOnLeft: true };
    if (symbolNameOf(b) === varName && isConstantOf(a, varName)) return { k: a, varOnLeft: false };
    return undefined;
  };

  const simple = (op: "Less" | "LessEqual", a: Expr, b: Expr): Expr | undefined => {
    const bound = asBound(a, b);
    if (bound === undefined) return undefined;
    const { k, varOnLeft } = bound;
    if (varOnLeft) return op === "LessEqual" ? le(k) : lt(k);
    // k REL x: complement of "x REL' k" — P(k <= x) = 1 - P(x < k); P(k < x) = 1 - P(x <= k).
    const comp = op === "LessEqual" ? lt(k) : le(k);
    return comp === undefined ? undefined : finish(ce.function("Subtract", [ce.One, comp]), options);
  };

  switch (cond.operator) {
    case "Equal": {
      const [a, b] = operandsOf(cond);
      const bound = asBound(a, b);
      if (bound === undefined) return undefined;
      return discrete ? pdf(bound.k) : ce.Zero;
    }
    case "Less":
    case "LessEqual": {
      const ops = operandsOf(cond);
      if (ops.length === 2) return simple(cond.operator, ops[0], ops[1]);
      if (ops.length === 3) {
        const [a, xVar, b] = ops;
        if (symbolNameOf(xVar) !== varName || !isConstantOf(a, varName) || !isConstantOf(b, varName)) {
          return undefined;
        }
        const upper = cond.operator === "LessEqual" ? le(b) : lt(b);
        const excludedLower = cond.operator === "LessEqual" ? lt(a) : le(a);
        if (upper === undefined || excludedLower === undefined) return undefined;
        return finish(ce.function("Subtract", [upper, excludedLower]), options);
      }
      return undefined;
    }
    case "And": {
      const parts = operandsOf(cond);
      if (parts.length !== 2) return undefined;
      const [c1, c2] = parts;
      const bound1 = c1.operator === "Less" || c1.operator === "LessEqual" ? c1 : undefined;
      const bound2 = c2.operator === "Less" || c2.operator === "LessEqual" ? c2 : undefined;
      if (bound1 === undefined || bound2 === undefined) return undefined;
      // Whichever relation puts the constant on the left is the lower bound; the other, upper.
      const [lo, hi] =
        asBound(...(operandsOf(bound1) as [Expr, Expr]))?.varOnLeft === false ? [bound1, bound2] : [bound2, bound1];
      const loOps = operandsOf(lo);
      const hiOps = operandsOf(hi);
      const a = loOps[0];
      const b = hiOps[1];
      if (symbolNameOf(loOps[1]) !== varName || symbolNameOf(hiOps[0]) !== varName) return undefined;
      const upper = hi.operator === "LessEqual" ? le(b) : lt(b);
      const excludedLower = lo.operator === "LessEqual" ? lt(a) : le(a);
      if (upper === undefined || excludedLower === undefined) return undefined;
      return finish(ce.function("Subtract", [upper, excludedLower]), options);
    }
    default:
      return undefined;
  }
};

function declareRelations(ce: Engine): void {
  // `any`, not `symbol`, for the bound-variable parameter: compute-engine's type inference
  // PINS a `symbol`-typed parameter's actual type onto that symbol GLOBALLY, in the engine's
  // lexical scope — the same gotcha `declare.ts`'s `applyDefinition` documents for its own
  // free wildcard (confirmed empirically: a first `Distributed("x", …)` call made every
  // later `Power("x", 2)` boxing fail as `incompatible-type 'number' 'symbol'`). `bindingOf`
  // already checks `symbolNameOf` itself at runtime, so the type system doesn't need to.
  ce.declare("Distributed", { signature: "(any, any) -> expression<Distributed>" });

  ce.declare("Expectation", {
    signature: "(any, expression<Distributed>) -> real",
    evaluate: (ops: readonly Expr[], options: EvaluateOptions) => {
      if (ops.length !== 2) return undefined;
      const binding = bindingOf(ops[1]);
      if (binding === undefined) return undefined;
      return expectationOf(ce, ops[0], binding.varName, binding.dist, options);
    },
  });

  ce.declare("Probability", {
    signature: "(any, expression<Distributed>) -> real",
    evaluate: (ops: readonly Expr[], options: EvaluateOptions) => {
      if (ops.length !== 2) return undefined;
      const binding = bindingOf(ops[1]);
      if (binding === undefined) return undefined;
      return probabilityOf(ce, ops[0], binding.varName, binding.dist, options);
    },
  });
}

// --- RandomVariate: Random over a distribution -------------------------------------------
//
// Every draw comes from the engine's one seeded stream (@notatio/engine, https://github.com/enumeratio/notatio/wiki/Random),
// the same one `RandomInteger` and `Random` over a collection use, so `SeedRandom(n)` fixes
// them all. A distribution is one more domain `Random` samples: this file registers the
// sampler and the overload, and `RandomVariate` is its Wolfram spelling.

/** `Covariance` of a `BinormalDistribution`: the 2 by 2 matrix {{sigma1^2, c}, {c, sigma2^2}}, c = rho sigma1 sigma2. */
export const binormalCovariance = (ce: Engine, dist: Expr, options: EvaluateOptions | undefined): Expr | undefined => {
  const params = binormalParams(ce, dist);
  if (params === undefined) return undefined;
  const { sigma1, sigma2, rho } = params;
  const cov = ce.function("Multiply", [rho, sigma1, sigma2]);
  return finish(
    ce.function("List", [
      ce.function("List", [ce.function("Power", [sigma1, ce.number(2)]), cov]),
      ce.function("List", [cov, ce.function("Power", [sigma2, ce.number(2)])]),
    ]),
    options,
  );
};

export const uniform01 = (ce: Engine): number => engineUniform01(ce);

/** `SeedRandom`, declared here only when nothing else (collections) already has. */
function wireSeedRandom(ce: Engine): void {
  if (isNativeHead(ce, "SeedRandom")) return;
  ce.declare("SeedRandom", {
    signature: "(integer?) state -> any",
    evaluate: (ops: readonly Expr[]) => {
      seedRandom(ce, ops[0] === undefined ? undefined : (integerAt(ops[0]) ?? undefined));
      return ce.symbol("Nothing");
    },
  });
}

export const normal01 = (ce: Engine): number => {
  // Box-Muller.
  const u1 = Math.max(uniform01(ce), Number.EPSILON);
  const u2 = uniform01(ce);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
};

const uniformSample = (ce: Engine, min: number, max: number): number => min + (max - min) * uniform01(ce);

/** Exported for `processes.ts`'s `PoissonProcess` path simulation, which reuses this same
 *  draw rather than re-deriving Knuth's algorithm. */
export const poissonSample = (ce: Engine, lambda: number): number => {
  // Knuth's algorithm — a standard inverse-transform-flavored method, fine at the (small to
  // moderate) rates a reference example or a statistical check draws.
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= uniform01(ce);
  } while (p > L);
  return k - 1;
};

const binomialSample = (ce: Engine, n: number, p: number): number => {
  let count = 0;
  for (let i = 0; i < n; i++) if (uniform01(ce) < p) count++;
  return count;
};

/** Marsaglia–Tsang, `shape >= 1`; `shape < 1` boosts via `Gamma(shape+1)` scaled by `U^(1/shape)`
 *  (the standard trick — see Marsaglia & Tsang 2000, §"shape < 1"). */
export const gammaSample = (ce: Engine, shape: number, scale: number): number => {
  if (shape < 1) {
    const boosted = gammaSample(ce, shape + 1, 1);
    return boosted * uniform01(ce) ** (1 / shape) * scale;
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal01(ce);
      v = (1 + c * x) ** 3;
    } while (v <= 0);
    const u = uniform01(ce);
    if (u < 1 - 0.0331 * x ** 4) return d * v * scale;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v * scale;
  }
};

const betaSample = (ce: Engine, a: number, b: number): number => {
  const x = gammaSample(ce, a, 1);
  const y = gammaSample(ce, b, 1);
  return x / (x + y);
};

const binormalSample = (
  ce: Engine,
  mu1: number,
  mu2: number,
  sigma1: number,
  sigma2: number,
  rho: number,
): [number, number] => {
  const z1 = normal01(ce);
  const z2 = normal01(ce);
  const x1 = mu1 + sigma1 * z1;
  const x2 = mu2 + sigma2 * (rho * z1 + Math.sqrt(1 - rho * rho) * z2);
  return [x1, x2];
};

export const numAt = (expr: Expr): number => expr.N().re;

/** One draw from `dist`, or `undefined` if its shape/kind isn't one this file (or
 *  compute-engine's own Normal/Uniform/Poisson/Binomial params) samples. */
const drawOne = (ce: Engine, dist: Expr): Expr | undefined => {
  const ops = operandsOf(dist);
  switch (dist.operator) {
    case "NormalDistribution": {
      const [mu, sigma] = ops.length === 0 ? [ce.Zero, ce.One] : ops;
      if (mu === undefined || sigma === undefined) return undefined;
      return ce.number(numAt(mu) + numAt(sigma) * normal01(ce));
    }
    case "UniformDistribution": {
      if (ops.length !== 2) return undefined;
      return ce.number(uniformSample(ce, numAt(ops[0]), numAt(ops[1])));
    }
    case "PoissonDistribution": {
      if (ops.length !== 1) return undefined;
      return ce.number(poissonSample(ce, numAt(ops[0])));
    }
    case "BinomialDistribution": {
      if (ops.length !== 2) return undefined;
      return ce.number(binomialSample(ce, numAt(ops[0]), numAt(ops[1])));
    }
    case "BetaDistribution": {
      const params = betaParams(dist);
      if (params === undefined) return undefined;
      return ce.number(betaSample(ce, numAt(params[0]), numAt(params[1])));
    }
    case "GammaDistribution": {
      const params = gammaParams(ce, dist);
      if (params === undefined) return undefined;
      return ce.number(gammaSample(ce, numAt(params[0]), numAt(params[1])));
    }
    case "BinormalDistribution": {
      const params = binormalParams(ce, dist);
      if (params === undefined) return undefined;
      const [x1, x2] = binormalSample(
        ce,
        numAt(params.mu1),
        numAt(params.mu2),
        numAt(params.sigma1),
        numAt(params.sigma2),
        numAt(params.rho),
      );
      return ce.function("List", [ce.number(x1), ce.number(x2)]);
    }
    case "EmpiricalDistribution": {
      const data = empiricalData(dist);
      if (data === undefined || data.length === 0) return undefined;
      const idx = Math.min(data.length - 1, Math.floor(uniform01(ce) * data.length));
      return data[idx];
    }
    default:
      return undefined;
  }
};

function declareRandomVariate(ce: Engine): void {
  wireSeedRandom(ce);

  registerSampler(ce, (domain) => (isDistribution(domain) ? drawOne(ce, domain) : undefined));
  addRandomArm(ce, "(distribution, (integer<0..> | list<integer<0..>>)?) random -> any");

  // `RandomVariate(dist, n)` is `Random(dist, n)`.
  ce.declare("RandomVariate", {
    signature: "(any, integer<0..>?) random -> any",
    evaluate: (ops: readonly Expr[]) => {
      const dist = ops[0];
      if (dist === undefined || !isDistribution(dist)) return undefined;
      return ce.function("Random", [...ops]).evaluate();
    },
  });
}

// --- constructors for the distribution kinds this file adds ------------------------------------

function declareDistributionConstructors(ce: Engine): void {
  // BetaDistribution and GammaDistribution are compute-engine's, declared natively as members of its nominal
  // `distribution` type; the constructors below return `distribution` itself, the only way a head of ours reaches
  // PDF/CDF/Mean/Variance.
  // `canonical`, not `evaluate`: a held constructor's `evaluate` never runs — same
  // `list-stats.ts` Take/Tabulate gotcha `extendUniformDistribution` above hits. Only the one-argument
  // default gets a custom rule — returning `undefined` for every other shape (the
  // two-argument call) hands back to compute-engine's own generic canonicalization instead
  // of re-entering this hook, which is what avoids recursing forever on the very expression
  // this just built.
  extendHead(ce, "GammaDistribution", {
    canonical: (ops: readonly Expr[]) => (ops.length === 1 ? ce.function("GammaDistribution", [ops[0], ce.One]) : null),
  });

  ce.declare("BinormalDistribution", {
    // Wolfram's three call forms: `(rho)`, `({s1,s2}, rho)`, `({mu1,mu2}, {s1,s2}, rho)` —
    // see `binormalParams`, which parses each lazily by operand count.
    signature:
      "((real) -> distribution) & ((list<real>, real) -> distribution) & ((list<real>, list<real>, real) -> distribution)",
  });

  ce.declare("EmpiricalDistribution", {
    signature: "(list<real>) -> distribution",
  });
}

/** Declare the distribution frontier heads on `ce`: `Distributed`, `RandomVariate`,
 *  `EmpiricalDistribution`, `BetaDistribution`, `GammaDistribution`, `BinormalDistribution`,
 *  `Expectation`, `Probability` — plus extending PDF/CDF/Mean/Variance and (a call-shape fix)
 *  UniformDistribution in place. NormalDistribution/PoissonDistribution/BinomialDistribution
 *  need no changes: compute-engine's native PDF/CDF/Mean/Variance already answer them. */
export function declareDistributions(ce: Engine): void {
  extendUniformDistribution(ce);
  declareDistributionConstructors(ce);
  extendDistributionStats(ce);
  declareRelations(ce);
  declareRandomVariate(ce);
}
