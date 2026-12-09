import {
  bigIntegerAt,
  bigRationalAt,
  type Engine,
  type Expr,
  extendHead,
  mayBeInteger,
  type NativeEvaluate,
  nativeEvaluate,
  operandsOf,
  optionName,
  optionsOf,
  takeOptionsAsRules,
  widenSignatureKeepingNative,
  wrapOperator,
} from "@notatio/engine";
import { EXTENDED_GCD_RESULT, extendedGcdResult } from "./extended-gcd.ts";
import { factorInteger, gcd as bigGcd } from "@notatio/residues";
import { gaussianAt, gaussianExpression, isComplexGaussian } from "./boxed-gaussian.ts";
import {
  divideExact,
  divisorsGaussian,
  divisorSigmaGaussian,
  extendedGcd,
  factorGaussian,
  type Gaussian,
  gcd,
  integerExponentGaussian,
  inverseMod,
  isGaussianPrime,
  isReal,
  isSquareFreeGaussian,
  lcm,
  moebiusMuGaussian,
  mod,
  primeNuGaussian,
  primeOmegaGaussian,
  quotient,
} from "./gaussian.ts";
import { SUMMARIES } from "@notatio/manifest/package/number-theory";
import { quadraticAt, quadraticCarrierAt, quadraticExpression } from "./boxed-quadratic.ts";
import {
  classify,
  factorElement,
  isUnit as isQuadraticUnit,
  mul as quadraticMul,
  normalize as quadraticNormalize,
  type QuadraticElement,
  type QuadraticRing,
  quadraticOrder,
  quadraticRing,
} from "./quadratic.ts";

// compute-engine's integer heads, carried into ℤ[i] the way Wolfram carries them: a Gaussian
// argument switches Mod, Quotient, GCD, LCM, ExtendedGCD and ModularInverse over on its own,
// and `Over -> GaussianIntegers` asks IsPrime, FactorInteger, Divisors and friends to read a
// rational integer in ℤ[i] (5 = (2 + i)(2 − i) is no longer prime). Each native head keeps its
// own handler for everything else: the signature is widened in place and the Gaussian case is
// attached in front.
//
// `Over` chooses the ring by VALUE (a collection: `Integers`, the default, or the minted
// `GaussianIntegers`), never by an option KEY — a key is never a domain or collection name
// (the retired `GaussianIntegers -> True` was exactly that: its own carrier's plural doubling
// as an option key, which is why minting the plural type-space name used to have to wait,
// #417). `RINGS` is the one place that maps a ring's symbol to how these heads answer over it;
// adding a ring later (a `EuclideanDomain`/`UniqueFactorizationMonoid` dispatch through
// @notatio/structures) means widening this table, not this file's call sites.

type Ops = readonly Expr[];

/**
 * The rings `Over` accepts — ℤ, the default, ℤ[i], and `QuadraticIntegers(d)`, the ring of
 * integers of ℚ(√d). `QuadraticIntegers(-1)` is ℤ[i], answered with the Gaussian conventions.
 */
type Ring = "Integers" | "GaussianIntegers" | QuadraticRing;

const RINGS: Readonly<Record<string, Ring>> = { Integers: "Integers", GaussianIntegers: "GaussianIntegers" };

/** Every operand a Gaussian integer, and at least one of them off the real line. */
const gaussianCall = (ops: Ops): Gaussian[] | undefined => {
  const values = ops.map(gaussianAt);
  if (values.some((z) => z === undefined) || !ops.some(isComplexGaussian)) return undefined;
  return values as Gaussian[];
};

/**
 * The `Over` option among the trailing rules: the ring it names (`Integers` when absent), or
 * `"other"` when a DIFFERENT option is present, or `Over` names something besides one of
 * `RINGS` — either way the call is left alone rather than guessed at. The retired
 * `GaussianIntegers -> True` key spelling is deliberately NOT read here: a key is never a
 * carrier name, so that spelling simply isn't recognised as this option any more.
 */
function overOption(head: string, ops: Ops): { positional: number; ring: Ring } | "other" {
  const split = optionsOf([head, ...ops.map((op) => op.json)] as never);
  const names = Object.keys(split.options);
  if (names.some((name) => name !== "Over")) return "other";
  const raw = split.options.Over;
  const ring = raw === undefined ? "Integers" : (RINGS[optionName(raw) ?? ""] ?? quadraticOver(raw));
  if (ring === undefined) return "other";
  return { positional: split.ops.length, ring };
}

/** `QuadraticIntegers(d)` or `QuadraticOrder(D)` as a ring; ℤ[i] by its Gaussian name. */
function quadraticOver(raw: unknown): Ring | undefined {
  if (!Array.isArray(raw) || (raw[0] !== "QuadraticIntegers" && raw[0] !== "QuadraticOrder") || raw.length !== 2)
    return undefined;
  const n = typeof raw[1] === "number" && Number.isSafeInteger(raw[1]) ? BigInt(raw[1]) : undefined;
  const R = n === undefined ? undefined : raw[0] === "QuadraticOrder" ? quadraticOrder(n) : quadraticRing(n);
  if (R === undefined) return undefined;
  return R.discriminant === -4n ? "GaussianIntegers" : R;
}

/**
 * How an option head answers over a quadratic ring other than ℤ[i]: from the element's ideal
 * factorisation, or — for the heads that need prime elements — only where O_K is a UFD.
 */
type QuadraticAnswer = (R: QuadraticRing, a: QuadraticElement) => Expr | undefined;

/** ⌊a/b⌋ for bigints, b ≠ 0. */
const floorDiv = (a: bigint, b: bigint): bigint => {
  const q = a / b;
  const r = a - q * b;
  return r !== 0n && r < 0n !== b < 0n ? q - 1n : q;
};

export function declareGaussian(ce: Engine): void {
  const list = (items: readonly Expr[]): Expr => ce.function("List", items);
  const g = (z: Gaussian | undefined): Expr | undefined => (z === undefined ? undefined : gaussianExpression(ce, z));

  widenSignatureKeepingNative(ce, "Mod", "(number, number) -> number");
  // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
  wrapOperator(
    ce,
    ["Mod", 1, 1],
    (ops) => gaussianCall(ops) !== undefined,
    () => (ops) => {
      const [z, m] = gaussianCall(ops)!;
      return g(mod(z!, m!));
    },
    { arity: 2, compile: "builtin" },
  );

  // Wolfram's Quotient: ⌊m/n⌋ for integers — rational and real m, n included — with an
  // optional offset d shifting the remainder into [d, d+n); z/m rounded half-even for
  // Gaussian integers.
  ce.declare("Quotient", {
    description: SUMMARIES.Quotient,
    signature: "(broadcastable<number>, broadcastable<number>, broadcastable<number>?) -> number",
    evaluate: (ops: Ops) => {
      if (ops.length < 2 || ops.length > 3) return undefined;
      const gaussian = ops.length === 2 ? gaussianCall(ops) : undefined;
      if (gaussian !== undefined) return g(quotient(gaussian[0]!, gaussian[1]!));
      const m = bigRationalAt(ops[0]);
      const n = bigRationalAt(ops[1]);
      const d = ops.length === 3 ? bigRationalAt(ops[2]) : ([0n, 1n] as const);
      if (m !== undefined && n !== undefined && d !== undefined) {
        const [mn, md] = m;
        const [nn, nd] = n;
        const [dn, dd] = d;
        if (nn === 0n) return undefined;
        // (m − d)/n, cross-multiplied to a single bigint ratio, then floored.
        const num = (mn * dd - dn * md) * nd;
        const den = md * dd * nn;
        return ce.number(floorDiv(num, den));
      }
      // A genuinely irrational operand: fall back to doubles.
      const [mr, nr, dr] = [ops[0]?.re, ops[1]?.re, ops.length === 3 ? ops[2]?.re : 0];
      if (
        mr !== undefined &&
        nr !== undefined &&
        dr !== undefined &&
        Number.isFinite(mr) &&
        Number.isFinite(nr) &&
        nr !== 0 &&
        Number.isFinite(dr)
      ) {
        return ce.number(Math.floor((mr - dr) / nr));
      }
      return undefined;
    },
  });

  for (const [head, fold] of [
    ["GCD", gcd],
    ["LCM", lcm],
  ] as const) {
    // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
    wrapOperator(
      ce,
      [head, 1, 1],
      (ops) => gaussianCall(ops) !== undefined,
      () => (ops) => g(gaussianCall(ops)!.reduce((acc, z) => fold(acc, z))),
      { compile: "builtin" },
    );
  }

  // Past two operands, or with a real or Gaussian one, native's integer signature would be a type error;
  // a call it can't answer stays unevaluated.
  widenSignatureKeepingNative(ce, "ExtendedGCD", `(number, number*) -> ${EXTENDED_GCD_RESULT}`, mayBeInteger);
  // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
  wrapOperator(
    ce,
    ["ExtendedGCD", 1, 1],
    // Exactly two: compute-engine answers plain integers past that, and a Gaussian
    // in a longer call falls through to it rather than have this handler silently drop
    // every operand past the second.
    (ops) => gaussianCall(ops) !== undefined,
    () => (ops) => {
      const [a, b] = gaussianCall(ops)!;
      const [common, ...coefficients] = extendedGcd(a!, b!).map((z) => gaussianExpression(ce, z));
      return extendedGcdResult(ce, common!, coefficients);
    },
    { arity: 2, compile: "builtin" },
  );

  // The negative-modulus sign convention (ModularInverse(3, -7) = -2, cortex-js/compute-
  // engine#339/#347) landed natively in compute-engine 0.139 -- the ce-patches
  // patch that used to apply it here was retired. Only the genuinely Gaussian case (a or m
  // off the real line) is still ours: ℤ[i] is beyond Wolfram, not part of that issue.
  widenSignatureKeepingNative(ce, "ModularInverse", "(number, number) -> number", mayBeInteger);
  // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
  wrapOperator(
    ce,
    ["ModularInverse", 1, 1],
    (ops) => {
      const values = ops.map(gaussianAt);
      return values.every((z) => z !== undefined) && values.some((z) => !isReal(z!));
    },
    () => (ops) => {
      const [a, m] = ops.map(gaussianAt) as [Gaussian, Gaussian];
      return g(inverseMod(a, m));
    },
    { arity: 2, compile: "builtin" },
  );

  // The option heads. A complex argument is read in ℤ[i] as it stands; a rational integer
  // only when `Over -> GaussianIntegers` asks for it. `Over -> Integers` (or no option) is
  // the rational-integer call: `integer` where given (compute-engine's own factoriser gives
  // up on p³ for a 21-digit p), else — or when it declines — the native handler.
  const optionHead = (
    head: string,
    signature: string,
    native: ((op: Expr) => boolean) | undefined,
    answer: (z: Gaussian) => Expr | undefined,
    integer?: (n: bigint) => Expr | undefined,
    quadratic?: QuadraticAnswer,
  ): void => {
    widenSignatureKeepingNative(ce, head, signature, native);
    if (quadratic) widenSignatureKeepingNative(ce, head, signature.replace(/^\(number/, "(quadratic_integer"));
    // A `->` canonicalises to a Tuple a broadcastable head would thread over; a Rule it leaves whole.
    takeOptionsAsRules(ce, head);
    const fallback = nativeEvaluate(ce, head);
    const evaluate: NativeEvaluate = (ops, options) => {
      const option = overOption(head, ops);
      if (option === "other" || option.positional !== 1) return undefined;
      // With the tuple exemption the engine no longer threads a list for us.
      if (ops[0]?.operator === "List") {
        return list(operandsOf(ops[0]).map((item) => evaluate!([item, ...ops.slice(1)], options)!));
      }
      // `Over` names the ring, an order of a carrier's field included; otherwise the carrier does.
      const carried = quadraticCarrierAt(ops[0]);
      const ring = (typeof option.ring === "object" ? option.ring : undefined) ?? carried?.[0];
      if (ring !== undefined && ring.d !== -1n) {
        const a = quadraticAt(ring, ops[0]);
        return a === undefined ? undefined : quadratic?.(ring, a);
      }
      const z = carried?.[1] ?? gaussianAt(ops[0]);
      if (z !== undefined && (z[1] !== 0n || option.ring === "GaussianIntegers" || carried)) return answer(z);
      return (z !== undefined ? integer?.(z[0]) : undefined) ?? fallback?.(ops.slice(0, 1), options);
    };
    extendHead(ce, head, { evaluate });
  };

  // Over a quadratic ring: primality and irreducibility from the ideal factorisation, in any
  // O_K; the factorisation heads only where O_K is a UFD, the one case with prime factors to list.
  const truth = (value: boolean | undefined): Expr | undefined =>
    value === undefined ? undefined : ce.symbol(value ? "True" : "False");
  const quadraticKind = (R: QuadraticRing, a: QuadraticElement) => classify(R, a);
  const quadraticPrimes = (R: QuadraticRing, a: QuadraticElement) => {
    const factors = factorElement(R, a);
    return factors?.filter(([p]) => !isQuadraticUnit(R, p));
  };
  const q = (R: QuadraticRing, a: QuadraticElement): Expr => quadraticExpression(ce, R, a);

  optionHead(
    "IsPrime",
    "(number, any*) -> boolean",
    undefined,
    (z) => ce.symbol(isGaussianPrime(z) ? "True" : "False"),
    // compute-engine rules IsPrime(-7) False (ERROR-MODEL), so a rational integer is its native handler's.
    undefined,
    (R, a) => {
      const kind = quadraticKind(R, a);
      return kind === undefined ? undefined : truth(kind === "prime");
    },
  );
  // 0 and ±1 have no prime factorisation; the native handler spells them as Wolfram does.
  const factorsOf = (n: bigint): [bigint, number][] | undefined => (n > 1n || n < -1n ? factorInteger(n) : undefined);
  const pairs = (factors: readonly (readonly [Expr, number])[]): Expr =>
    list(factors.map(([p, e]) => ce.function("Tuple", [p, ce.number(e)])));

  optionHead(
    "FactorInteger",
    "(number, any*) -> list",
    mayBeInteger,
    (z) => {
      const factors = factorGaussian(z);
      return factors === undefined ? undefined : pairs(factors.map(([p, e]) => [gaussianExpression(ce, p), e]));
    },
    (n) => {
      const factors = factorsOf(n);
      if (factors === undefined) return undefined;
      const sign: [bigint, number][] = n < 0n ? [[-1n, 1]] : [];
      return pairs([...sign, ...factors].map(([p, e]) => [ce.number(p), e]));
    },
    (R, a) => {
      const factors = factorElement(R, a);
      return factors === undefined ? undefined : pairs(factors.map(([p, e]) => [q(R, p), e]));
    },
  );
  optionHead(
    "Divisors",
    "(number, any*) -> list",
    mayBeInteger,
    (z) => {
      const divisors = divisorsGaussian(z);
      return divisors === undefined ? undefined : list(divisors.map((d) => gaussianExpression(ce, d)));
    },
    (n) => {
      const factors = factorsOf(n);
      if (factors === undefined) return undefined;
      let divisors = [1n];
      for (const [p, e] of factors) {
        divisors = divisors.flatMap((d) => Array.from({ length: e + 1 }, (_, k) => d * p ** BigInt(k)));
      }
      divisors.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return list(divisors.map((d) => ce.number(d)));
    },
    (R, a) => {
      // Normalised divisors, ascending by |norm|: every product of the prime powers.
      const primes = quadraticPrimes(R, a);
      if (primes === undefined) return undefined;
      let divisors: QuadraticElement[] = [[1n, 0n]];
      for (const [p, e] of primes) {
        divisors = divisors.flatMap((d) => {
          const out: QuadraticElement[] = [d];
          for (let k = 1; k <= e; k++) out.push(quadraticMul(R, out[k - 1]!, p));
          return out;
        });
      }
      const size = ([x, y]: QuadraticElement): bigint => {
        const n = x * x + R.s * x * y - R.r * y * y;
        return n < 0n ? -n : n;
      };
      const sorted = divisors
        .map((d) => quadraticNormalize(R, d)[0])
        .toSorted((u, v) => (size(u) < size(v) ? -1 : size(u) > size(v) ? 1 : u[0] < v[0] ? -1 : u[0] > v[0] ? 1 : 0));
      return list(sorted.map((d) => q(R, d)));
    },
  );

  // PrimeNu, PrimeOmega, MoebiusMu and IsSquareFree already answer plain integers (widened in
  // declare.ts's threadOverLists); only the `Over -> GaussianIntegers` read of a rational
  // integer, and a Gaussian argument off the real line, are new here.
  const bool = (value: boolean): Expr => ce.symbol(value ? "True" : "False");

  optionHead(
    "PrimeNu",
    "(number, any*) -> integer",
    undefined,
    (z) => {
      const count = primeNuGaussian(z);
      return count === undefined ? undefined : ce.number(count);
    },
    undefined,
    (R, a) => {
      const primes = quadraticPrimes(R, a);
      return primes === undefined ? undefined : ce.number(primes.length);
    },
  );
  optionHead(
    "PrimeOmega",
    "(number, any*) -> integer",
    undefined,
    (z) => {
      const count = primeOmegaGaussian(z);
      return count === undefined ? undefined : ce.number(count);
    },
    undefined,
    (R, a) => {
      const primes = quadraticPrimes(R, a);
      return primes === undefined ? undefined : ce.number(primes.reduce((total, [, e]) => total + e, 0));
    },
  );
  optionHead(
    "MoebiusMu",
    "(number, any*) -> integer",
    undefined,
    (z) => {
      const mu = moebiusMuGaussian(z);
      return mu === undefined ? undefined : ce.number(mu);
    },
    undefined,
    (R, a) => {
      const primes = quadraticPrimes(R, a);
      if (primes === undefined) return undefined;
      return ce.number(primes.some(([, e]) => e > 1) ? 0 : primes.length % 2 === 0 ? 1 : -1);
    },
  );
  optionHead(
    "IsSquareFree",
    "(number, any*) -> boolean",
    undefined,
    (z) => {
      const squareFree = isSquareFreeGaussian(z);
      return squareFree === undefined ? undefined : bool(squareFree);
    },
    undefined,
    (R, a) => {
      const primes = quadraticPrimes(R, a);
      return primes === undefined ? undefined : bool(primes.every(([, e]) => e === 1));
    },
  );

  // Neither zero, a unit (norm 1) nor prime; Wolfram's CompositeQ[3 + I] is True, CompositeQ[2 + I] False.
  // Over a ring without unique factorisation an irreducible is not composite either: it has
  // no proper factorisation, prime or not.
  optionHead(
    "IsComposite",
    "(number, any*) -> boolean",
    undefined,
    (z) => bool(z[0] * z[0] + z[1] * z[1] > 1n && !isGaussianPrime(z)),
    undefined,
    (R, a) => {
      const kind = quadraticKind(R, a);
      return kind === undefined ? undefined : truth(kind === "composite");
    },
  );

  // DivisorSigma(k, n, Over -> GaussianIntegers): two positional arguments ahead of the
  // option, so it needs its own wiring rather than `optionHead`'s single-positional one.
  // Widened first so a Complex n, or a trailing option tuple, reach `evaluate` at all.
  widenSignatureKeepingNative(ce, "DivisorSigma", "(number, number, any*) -> number");
  if (ce.lookupDefinition("DivisorSigma") !== undefined) {
    // declare.ts marks DivisorSigma broadcastable, for the list-in-n case; as a Tuple the Over
    // option would be threaded over too, as a Rule it is left whole.
    takeOptionsAsRules(ce, "DivisorSigma");
    const fallback = nativeEvaluate(ce, "DivisorSigma");
    extendHead(ce, "DivisorSigma", {
      evaluate: (ops, options) => {
        const option = overOption("DivisorSigma", ops);
        if (option !== "other" && option.positional === 2) {
          const k = bigIntegerAt(ops[0]);
          const z = gaussianAt(ops[1]);
          if (k !== undefined && z !== undefined && (z[1] !== 0n || option.ring === "GaussianIntegers")) {
            const sum = divisorSigmaGaussian(k, z);
            if (sum !== undefined) return gaussianExpression(ce, sum);
          }
        }
        return fallback?.(ops, options);
      },
    });
  }
}

/**
 * IntegerExponent(z, b) over ℤ[i]: both arguments read in ℤ[i] once either is off the real
 * line — no GaussianIntegers option, the way PowerMod's Gaussian case also switches on its
 * operands. Declared after `IntegerExponent` itself (declare.ts), unlike the rest of this
 * module, since the head is ours rather than compute-engine's native one.
 */
export function declareIntegerExponentGaussian(ce: Engine): void {
  // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
  wrapOperator(
    ce,
    ["IntegerExponent", 1, 1],
    (ops) => gaussianCall(ops) !== undefined,
    () => (ops) => {
      const [z, b] = gaussianCall(ops)!;
      const k = integerExponentGaussian(z!, b!);
      return k === undefined ? undefined : ce.number(k);
    },
    { arity: 2, compile: "builtin" },
  );
}

// ─── GCD/LCM of Gaussian rationals ──────────────────────────────────────────────────────
//
// The same generalization Wolfram gives plain rationals -- gcd(p1/q1, p2/q2) =
// gcd(p1,p2)/lcm(q1,q2), lcm(p1/q1, p2/q2) = lcm(p1,p2)/gcd(q1,q2), for p/q already in
// lowest terms -- carried into ℤ[i]. Every Gaussian rational a+bi (a, b ∈ ℚ) has a unique
// (up to unit) numerator n ∈ ℤ[i] and denominator d ∈ ℤ⁺ with a+bi = n/d and d the LCM of
// a and b's own denominators: `numeratorDenominator` reads that pair straight off the
// boxed expression, and the fold below is the plain-rational identity above, over ℤ[i]'s
// own gcd/lcm (gaussian.ts) instead of ℤ's.
//
// Disjoint from the pure-Gaussian-integer wrapper earlier in this file: gated on at least
// one operand actually carrying a denominator > 1, so a call every operand of which is
// already a Gaussian integer still reaches that handler (attached first, captured as this
// wrapper's `native` fallback) unchanged.

interface GaussianRational {
  readonly n: Gaussian; // numerator, a Gaussian integer
  readonly d: bigint; // denominator, a positive rational integer -- lcm(denom(re), denom(im))
}

/** `a+bi` (a, b ∈ ℚ) as a numerator/denominator pair, or `undefined` if either part isn't
 *  an exact rational (a float, a free variable, an irrational constant, …). */
function numeratorDenominator(ce: Engine, expr: Expr | undefined): GaussianRational | undefined {
  if (expr === undefined) return undefined;
  let reRat = bigRationalAt(expr);
  let imRat: readonly [bigint, bigint] | undefined = [0n, 1n];
  if (reRat === undefined) {
    const json = expr.json;
    if (!Array.isArray(json) || json[0] !== "Complex") return undefined;
    reRat = bigRationalAt(ce.box(json[1] as never));
    imRat = bigRationalAt(ce.box(json[2] as never));
  }
  if (reRat === undefined || imRat === undefined) return undefined;
  const [reN, reD] = reRat;
  const [imN, imD] = imRat;
  const d = (reD * imD) / bigGcd(reD, imD); // lcm(reD, imD)
  return { n: [reN * (d / reD), imN * (d / imD)], d };
}

function declareGaussianRationalGcdLcm(ce: Engine): void {
  const parse = (expr: Expr): GaussianRational | undefined => numeratorDenominator(ce, expr);
  const applies = (ops: readonly Expr[]): boolean => {
    if (ops.length < 2) return false;
    const parsed = ops.map(parse);
    if (parsed.some((r) => r === undefined)) return false;
    return parsed.some((r) => r!.d !== 1n); // otherwise the plain Gaussian-integer path answers it
  };

  // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
  wrapOperator(
    ce,
    ["GCD", 1, 1],
    applies,
    () => (ops) => {
      const rs = ops.map(parse) as GaussianRational[];
      const n = rs.map((r) => r.n).reduce((a, b) => gcd(a, b));
      const d = rs.map((r) => r.d).reduce((a, b) => (a * b) / bigGcd(a, b)); // lcm of denominators
      const scaled = divideExact(n, [d, 0n]);
      return scaled !== undefined ? gaussianExpression(ce, scaled) : rationalGaussianExpr(ce, n, d);
    },
    { compile: "builtin" },
  );

  // compile builtin: a Gaussian integer or rational operand: the built-in lowering handles complex operands
  wrapOperator(
    ce,
    ["LCM", 1, 1],
    applies,
    () => (ops) => {
      const rs = ops.map(parse) as GaussianRational[];
      const n = rs.map((r) => r.n).reduce((a, b) => lcm(a, b));
      const d = rs.map((r) => r.d).reduce((a, b) => bigGcd(a, b)); // gcd of denominators
      const scaled = divideExact(n, [d, 0n]);
      return scaled !== undefined ? gaussianExpression(ce, scaled) : rationalGaussianExpr(ce, n, d);
    },
    { compile: "builtin" },
  );

  // Numerator/Denominator of a complex number with a fractional part: Wolfram puts it over the
  // common denominator (3/7 + i/11 is (33 + 7i)/77). Native Numerator leaves it as it is and
  // Denominator answers 1. A plain rational is native's own.
  const fractionalComplex = (ops: readonly Expr[]): boolean => {
    const json = ops[0]?.json;
    return Array.isArray(json) && json[0] === "Complex" && (parse(ops[0]!)?.d ?? 1n) !== 1n;
  };
  wrapOperator(ce, ["Numerator", 1], fractionalComplex, () => (ops) => gaussianExpression(ce, parse(ops[0]!)!.n), 1);
  wrapOperator(ce, ["Denominator", 1], fractionalComplex, () => (ops) => ce.number(parse(ops[0]!)!.d), 1);
}

/** `n/d` as a `Complex(Rational, Rational)`, for when `d` doesn't divide `n` evenly in ℤ[i]. */
function rationalGaussianExpr(ce: Engine, n: Gaussian, d: bigint): Expr {
  const part = (num: bigint): Expr =>
    d === 1n ? ce.number(num) : ce.function("Rational", [ce.number(num), ce.number(d)]).evaluate();
  const re = part(n[0]);
  const im = part(n[1]);
  return n[1] === 0n ? re : ce.function("Complex", [re, im]);
}

export { declareGaussianRationalGcdLcm };
