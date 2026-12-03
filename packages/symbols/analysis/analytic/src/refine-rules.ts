import { box, type Engine, type Expr, type Json, operandsOf, symbolNameOf } from "@notatio/engine";
import {
  assumedBy,
  boundsOf,
  decide,
  knowledgeOf,
  type Knowledge,
  type Op,
  RELATIONS,
} from "./piecewise-assumptions.ts";
import {
  linear,
  linearJson,
  q,
  type Q,
  qDiv,
  qIsZero,
  qJson,
  qMul,
  qNeg,
  qNum,
  rationalAt,
} from "./piecewise-linear.ts";

// What Refine (and Simplify or FullSimplify under Assuming) does with an assumption beyond what
// compute-engine's own simplify reads: rewrites valid only when the assumption proves their side
// condition. Every fact is asked of `Facts` (type and sign from compute-engine, bounds from the
// interval knowledge, residues from the assumed congruences); a rule never looks at a symbol's name
// or a list of heads, and a fact it cannot establish leaves the expression as written.

// -- The facts ------------------------------------------------------------------------------------------

/** `target ≡ r (mod n)`, from an assumed `Mod(target, n) == r` or `(target + c) / n ∈ ℤ`. */
interface Residue {
  readonly target: Expr;
  readonly n: number;
  readonly r: Q;
}

/** `a` reduced into `[0, n)`. */
const mod = (a: Q, n: number): Q => q(a[0] - Math.floor(a[0] / (a[1] * n)) * n * a[1], a[1]);

const sum = (terms: readonly Json[]): Json =>
  terms.length === 0 ? 0 : terms.length === 1 ? terms[0] : (["Add", ...terms] as Json);

class Facts {
  readonly knowledge: Knowledge;
  readonly residues: Residue[] = [];

  readonly ce: Engine;

  constructor(ce: Engine) {
    this.ce = ce;
    this.knowledge = knowledgeOf(ce);
    for (const cond of assumedBy(ce).flatMap(flatten)) this.learnResidue(cond);
  }

  private learnResidue(cond: Expr): void {
    const ops = operandsOf(cond);
    if (cond.operator === "Equal" && ops.length === 2) {
      for (const [m, v] of [ops, [ops[1], ops[0]]] as const) {
        const parts = operandsOf(m);
        const n = m.operator === "Mod" && parts.length === 2 ? rationalAt(parts[1]) : undefined;
        const r = rationalAt(v);
        if (n && r && n[1] === 1 && n[0] > 0) this.residues.push({ target: parts[0], n: n[0], r: mod(r, n[0]) });
      }
    } else if (cond.operator === "Element" && ops.length === 2 && symbolNameOf(ops[1]) === "Integers") {
      const lin = linear(ops[0]);
      const atoms = [...lin.atoms.values()];
      if (atoms.length !== 1 || atoms[0].constant) return;
      // (e + c) / n is an integer: e ≡ -c (mod n).
      const [p, d] = atoms[0].coeff;
      if (p !== 1 || d < 1) return;
      const c = qMul(lin.constant, q(d));
      if (c[1] !== 1) return;
      this.residues.push({ target: box(this.ce, atoms[0].atom), n: d, r: mod(qNeg(c), d) });
    }
  }

  /** `e mod n` as a rational, when an assumed congruence modulo a multiple of `n` fixes it. */
  residue(e: Expr, n: number): Q | undefined {
    const fact = this.residues.find((f) => f.n % n === 0 && f.target.isSame(e));
    return fact && mod(fact.r, n);
  }

  isInteger(e: Expr): boolean {
    if (e.isInteger === true) return true;
    if (this.residues.some((f) => f.target.isSame(e) && f.r[1] === 1)) return true;
    const ops = operandsOf(e);
    if (ops.length === 0) return false;
    if (e.operator === "Add" || e.operator === "Multiply" || e.operator === "Negate")
      return ops.every((o) => this.isInteger(o));
    return false;
  }

  parity(e: Expr): 0 | 1 | undefined {
    const value = rationalAt(e);
    if (value) return value[1] === 1 ? ((((value[0] % 2) + 2) % 2) as 0 | 1) : undefined;
    const known = this.residue(e, 2);
    if (known && known[1] === 1) return known[0] as 0 | 1;
    const ops = operandsOf(e);
    if (!this.isInteger(e)) return undefined;
    if (e.operator === "Negate") return this.parity(ops[0]);
    const ps = ops.map((o) => this.parity(o));
    if (e.operator === "Multiply") {
      if (ps.includes(0)) return 0;
      return ps.every((p) => p === 1) ? 1 : undefined;
    }
    if (e.operator === "Add")
      return ps.every((p) => p !== undefined)
        ? ((ps.reduce<number>((a, p) => a + (p ?? 0), 0) % 2) as 0 | 1)
        : undefined;
    return undefined;
  }

  sign(e: Expr): 1 | -1 | undefined {
    if (e.isPositive === true) return 1;
    if (e.isNegative === true) return -1;
    const zero = box(this.ce, 0);
    if (decide(this.ce, this.knowledge, "Greater", e, zero)) return 1;
    if (decide(this.ce, this.knowledge, "Less", e, zero)) return -1;
    return undefined;
  }

  holds(op: Op, a: Expr, b: Expr): boolean {
    return decide(this.ce, this.knowledge, op, a, b) === true;
  }
}

const flatten = (e: Expr): Expr[] => {
  const c = e.canonical;
  return c.operator === "And" || c.operator === "List" ? operandsOf(c).flatMap(flatten) : [c];
};

// -- Multiples of pi ----------------------------------------------------------------------------------

/** A sum of products, each product a rational times factors (`i` counted apart). */
interface Addend {
  coef: Q;
  factors: Expr[];
  i: number;
}

function expand(e: Expr): Addend[] {
  const ops = operandsOf(e);
  const value = rationalAt(e);
  if (value) return [{ coef: value, factors: [], i: 0 }];
  if (e.re === 0 && Number.isInteger(e.im) && e.im !== 0 && ops.length === 0)
    return [{ coef: q(e.im), factors: [], i: 1 }];
  if (e.operator === "Add") return ops.flatMap(expand);
  if (e.operator === "Negate" && ops.length === 1) return expand(ops[0]).map((a) => ({ ...a, coef: qNeg(a.coef) }));
  const divisor = e.operator === "Divide" && ops.length === 2 ? rationalAt(ops[1]) : undefined;
  if (divisor && !qIsZero(divisor)) return expand(ops[0]).map((a) => ({ ...a, coef: qDiv(a.coef, divisor) }));
  if (e.operator === "Multiply") {
    return ops.reduce<Addend[]>(
      (acc, o) =>
        acc.flatMap((a) =>
          expand(o).map((b) => ({ coef: qMul(a.coef, b.coef), factors: [...a.factors, ...b.factors], i: a.i + b.i })),
        ),
      [{ coef: q(1), factors: [], i: 0 }],
    );
  }
  return [{ coef: q(1), factors: [e], i: 0 }];
}

/** `-1` to the sum of `exponents`, as the sign it is when parity decides it, else a power. */
function minusOnePower(f: Facts, exponents: readonly Expr[]): Json {
  let sign = 1;
  const open: Json[] = [];
  for (const term of exponents.flatMap((t) => expand(t))) {
    const parity =
      term.factors.length === 0 && term.i === 0
        ? term.coef[1] === 1
          ? ((term.coef[0] % 2) + 2) % 2
          : undefined
        : undefined;
    const evenCoef = term.coef[1] === 1 && term.coef[0] % 2 === 0;
    if (evenCoef) continue;
    if (parity !== undefined) {
      if (parity === 1) sign = -sign;
      continue;
    }
    const rest = box(f.ce, ["Multiply", ...term.factors.map((x) => x.json)] as Json);
    const p = f.parity(rest);
    if (p === undefined) open.push(rest.json);
    else if (p === 1) sign = -sign;
  }
  if (open.length === 0) return sign;
  const power: Json = ["Power", -1, open.length === 1 ? open[0] : (["Add", ...open] as Json)];
  return sign === 1 ? power : (["Negate", power] as Json);
}

const TRIG = new Set(["Sin", "Cos", "Tan", "Cot", "Csc", "Sec"]);
/** The functions whose value at `x + pi` is `-f(x)`; the rest have period pi. */
const ANTIPERIODIC = new Set(["Sin", "Cos", "Csc", "Sec"]);

interface PiSplit {
  /** Integer multiples of pi (or of i pi): the coefficients, each a rational times integer factors. */
  readonly integers: Expr[];
  readonly remainder: Q;
  readonly rest: Expr[];
}

/**
 * `z` as `rest + (integers + remainder) · unit`, the unit `pi` or `i pi`; `undefined` when a term
 * with the unit has a coefficient that is neither rational nor an integer multiple.
 */
function splitMultiples(f: Facts, z: Expr, unitHasI: boolean): PiSplit | undefined {
  const integers: Expr[] = [];
  const rest: Expr[] = [];
  let remainder = q(0);
  for (const term of z.operator === "Add" ? operandsOf(z) : [z]) {
    const parts = expand(term);
    const hasPi = parts.some((a) => a.factors.some((x) => x.isSame(f.ce.Pi)));
    if (!hasPi) {
      rest.push(term);
      continue;
    }
    for (const a of parts) {
      const pis = a.factors.filter((x) => x.isSame(f.ce.Pi));
      const others = a.factors.filter((x) => !x.isSame(f.ce.Pi));
      if (pis.length !== 1 || a.i !== (unitHasI ? 1 : 0)) return undefined;
      if (others.length === 0)
        remainder = [remainder[0] * a.coef[1] + a.coef[0] * remainder[1], remainder[1] * a.coef[1]] as Q;
      else if (a.coef[1] === 1 && others.every((x) => f.isInteger(x)))
        integers.push(box(f.ce, ["Multiply", a.coef[0], ...others.map((x) => x.json)] as Json));
      else return undefined;
    }
  }
  return { integers, remainder: q(remainder[0], remainder[1]), rest };
}

const infinite = (e: Expr): boolean => e.json === "ComplexInfinity" || e.isFinite === false;

function trigAtMultiples(f: Facts, e: Expr): Json | undefined {
  const [arg] = operandsOf(e);
  const split = arg && splitMultiples(f, arg, false);
  if (!split || split.integers.length === 0) return undefined;
  const whole = Math.floor(qNum(split.remainder) + 1e-12);
  const r = q(split.remainder[0] - whole * split.remainder[1], split.remainder[1]);
  const exponent = [...split.integers, box(f.ce, whole)];
  const sign: Json = ANTIPERIODIC.has(e.operator) ? minusOnePower(f, exponent) : 1;
  const angle: Json = ["Multiply", qJson(r), "Pi"];
  if (split.rest.length === 0) {
    const value = box(f.ce, [e.operator, angle] as Json).evaluate();
    if (infinite(value)) return "ComplexInfinity";
    return box(f.ce, ["Multiply", sign, value.json] as Json).evaluate().json;
  }
  const inner = sum([...split.rest.map((x) => x.json), ...(qIsZero(r) ? [] : [angle])]);
  return ["Multiply", sign, [e.operator, inner]] as Json;
}

/** `Exp(rest + i pi (n + r))` is `(-1)^n Exp(rest + i pi r)` for an integer `n`. */
function expAtMultiples(f: Facts, e: Expr): Json | undefined {
  const [base, z] = operandsOf(e);
  if (!base || !z || !base.isSame(f.ce.E)) return undefined;
  const split = splitMultiples(f, z, true);
  if (!split || split.integers.length === 0) return undefined;
  const whole = Math.floor(qNum(split.remainder) + 1e-12);
  const r = q(split.remainder[0] - whole * split.remainder[1], split.remainder[1]);
  const sign = minusOnePower(f, [...split.integers, box(f.ce, whole)]);
  const turn: Json = ["Multiply", qJson(r), "ImaginaryUnit", "Pi"];
  const exponent = sum([...split.rest.map((x) => x.json), ...(qIsZero(r) ? [] : [turn])]);
  const power = box(f.ce, ["Exp", exponent] as Json).evaluate().json;
  return box(f.ce, ["Multiply", sign, power] as Json).evaluate().json;
}

// -- The rules --------------------------------------------------------------------------------------------

type Rule = (f: Facts, e: Expr) => Json | undefined;

/** `(a^b)^c` is `a^(b c)` for an integer `c`, or a real `b` with `-1 < b < 1`. */
const powerOfPower: Rule = (f, e) => {
  if (e.operator !== "Power") return undefined;
  const [inner, c] = operandsOf(e);
  if (inner?.operator !== "Power") return undefined;
  const [a, b] = operandsOf(inner);
  const small = f.holds("Greater", b, box(f.ce, -1)) && f.holds("Less", b, box(f.ce, 1));
  if (!f.isInteger(c) && !small) return undefined;
  return ["Power", a.json, ["Multiply", b.json, c.json]];
};

/** `(-1)^n` for an integer `n` of known parity, or a product `n = k m` with a factor of known parity (an odd factor drops out). */
const minusOnePowered: Rule = (f, e) => {
  if (e.operator !== "Power") return undefined;
  const [base, n] = operandsOf(e);
  if (!base || !n || base.json !== -1 || !f.isInteger(n)) return undefined;
  const p = f.parity(n);
  if (p !== undefined) return p === 0 ? 1 : -1;
  if (n.operator !== "Multiply") return undefined;
  const factors = operandsOf(n);
  const kept = factors.filter((x) => f.parity(x) !== 1);
  if (kept.length === factors.length) return undefined;
  return kept.length === 0 ? -1 : ["Power", -1, ["Multiply", ...kept.map((x) => x.json)]];
};

/** `a^p b^p` is `(a b)^p` for positive `a` and `b`. */
const powersOfPositives: Rule = (f, e) => {
  if (e.operator !== "Multiply") return undefined;
  const factors = operandsOf(e);
  const groups = new Map<string, Expr[]>();
  for (const x of factors) {
    const [a, p] = operandsOf(x);
    if (x.operator !== "Power" || f.sign(a) !== 1) continue;
    groups.set(JSON.stringify(p.json), [...(groups.get(JSON.stringify(p.json)) ?? []), x]);
  }
  const merged = [...groups.values()].filter((g) => g.length > 1);
  if (merged.length === 0) return undefined;
  const taken = new Set(merged.flat());
  const combined = merged.map((g): Json => [
    "Power",
    ["Multiply", ...g.map((x) => operandsOf(x)[0].json)],
    operandsOf(g[0])[1].json,
  ]);
  return ["Multiply", ...factors.filter((x) => !taken.has(x)).map((x) => x.json), ...combined];
};

/** `Ln(x)` for negative `x` is `Ln(-x) + i pi`. */
const lnOfNegative: Rule = (f, e) => {
  const [x] = operandsOf(e);
  return e.operator === "Ln" && x && f.sign(x) === -1
    ? ["Add", ["Ln", ["Negate", x.json]], ["Multiply", "ImaginaryUnit", "Pi"]]
    : undefined;
};

/** Floor and Ceil of an integer, or of a value an interval fact pins between two integers. */
const rounding: Rule = (f, e) => {
  const floor = e.operator === "Floor";
  if (!floor && e.operator !== "Ceil") return undefined;
  const [x] = operandsOf(e);
  if (!x) return undefined;
  if (f.isInteger(x)) return x.json;
  const range = boundsOf(f.ce, f.knowledge, x);
  if (!range || !Number.isFinite(range.lo.v) || !Number.isFinite(range.hi.v)) return undefined;
  for (const n of [Math.floor(range.lo.v), Math.floor(range.lo.v) + 1, Math.ceil(range.lo.v)]) {
    const at = box(f.ce, n);
    const up = box(f.ce, n + 1);
    const down = box(f.ce, n - 1);
    // Floor is n on [n, n + 1), Ceil is n on (n - 1, n].
    if (
      floor
        ? f.holds("GreaterEqual", x, at) && f.holds("Less", x, up)
        : f.holds("Greater", x, down) && f.holds("LessEqual", x, at)
    )
      return n;
  }
  return undefined;
};

/** `FractionalPart(a)` and `Mod(a, n)` from an assumed congruence (and, for the signed fractional part, the sign of `a`). */
const congruences: Rule = (f, e) => {
  const [x, n] = operandsOf(e);
  if (e.operator === "FractionalPart" && x) {
    const r = f.residue(x, 1);
    const s = r && (qIsZero(r) ? 1 : f.sign(x));
    if (!r || s === undefined) return undefined;
    return qJson(s === 1 ? r : qIsZero(r) ? r : [r[0] - r[1], r[1]]);
  }
  const modulus = e.operator === "Mod" && n ? rationalAt(n) : undefined;
  if (x && modulus && modulus[1] === 1 && modulus[0] > 0) {
    const r = f.residue(x, modulus[0]);
    return r && qJson(r);
  }
  return undefined;
};

/** `Arctan(Tan(x))` is `x` when the real part of `x` is strictly inside the principal interval. */
const arctanOfTan: Rule = (f, e) => {
  const [t] = operandsOf(e);
  const [x] = operandsOf(t);
  if (e.operator !== "Arctan" || t?.operator !== "Tan" || !x) return undefined;
  const half = box(f.ce, ["Divide", "Pi", 2]);
  const low = box(f.ce, ["Divide", ["Negate", "Pi"], 2]);
  for (const part of [x, box(f.ce, ["Re", x.json])]) {
    if (f.holds("Greater", part, low) && f.holds("Less", part, half)) return x.json;
  }
  return undefined;
};

/** A product of step functions: zero when any argument is negative, one when all are positive; a delta is zero at any nonzero argument. */
const steps: Rule = (f, e) => {
  const args = operandsOf(e);
  const signs = args.map((a) => f.sign(a));
  if (e.operator === "HeavisideTheta" && args.length > 0) {
    if (signs.includes(-1)) return 0;
    if (signs.every((s) => s === 1)) return 1;
  }
  if (e.operator === "DiscreteDelta" && args.length > 0 && signs.some((s) => s !== undefined)) return 0;
  return undefined;
};

/** A relation the assumptions decide: from the bounds they give, or once an assumed equation is substituted in. */
const relation: Rule = (f, e) => {
  const ops = operandsOf(e);
  const pairs: [Op, Expr, Expr][] = [];
  if (RELATIONS.has(e.operator) && ops.length >= 2) {
    for (let i = 0; i + 1 < ops.length; i++) pairs.push([e.operator as Op, ops[i], ops[i + 1]]);
  } else if (e.operator === "Inequality" && ops.length >= 3 && ops.length % 2 === 1) {
    for (let i = 0; i + 2 < ops.length; i += 2) {
      const op = symbolNameOf(ops[i + 1]);
      if (op === undefined || !RELATIONS.has(op)) return undefined;
      pairs.push([op as Op, ops[i], ops[i + 2]]);
    }
  }
  if (pairs.length > 0) {
    const decided = pairs.map(([op, a, b]) => decide(f.ce, f.knowledge, op, a, b));
    if (decided.every((d) => d === true)) return "True";
    if (decided.some((d) => d === false)) return "False";
  }
  return substituted(f, e);
};

const RELATION_HEADS = new Set([...RELATIONS, "Equal", "NotEqual", "Inequality"]);

/** The relation with each assumed equation `s = value` (linear in the symbol `s`) substituted in, kept only when it comes out `True` or `False`. */
function substituted(f: Facts, e: Expr): Json | undefined {
  if (!RELATION_HEADS.has(e.operator)) return undefined;
  for (const cond of assumedBy(f.ce).flatMap(flatten)) {
    const [l, r] = operandsOf(cond);
    if (cond.operator !== "Equal" || !l || !r) continue;
    const lin = linear(box(f.ce, ["Subtract", l.json, r.json]));
    for (const [key, atom] of lin.atoms) {
      if (typeof atom.atom !== "string" || qIsZero(atom.coeff)) continue;
      if (!e.unknowns.includes(atom.atom)) continue;
      const others = { atoms: new Map([...lin.atoms].filter(([k]) => k !== key)), constant: lin.constant };
      const value = box(f.ce, ["Multiply", qJson(qNeg(qDiv(q(1), atom.coeff))), linearJson(others)] as Json);
      const out = e.subs({ [atom.atom]: value }).evaluate().json;
      if (out === "True" || out === "False") return out;
    }
  }
  return undefined;
}

const RULES: readonly Rule[] = [
  (f, e) => (TRIG.has(e.operator) ? trigAtMultiples(f, e) : undefined),
  (f, e) => (e.operator === "Power" ? expAtMultiples(f, e) : undefined),
  powerOfPower,
  minusOnePowered,
  powersOfPositives,
  lnOfNegative,
  rounding,
  congruences,
  arctanOfTan,
  steps,
  relation,
];

/** `e` with every rewrite the assumptions in force justify, innermost first. */
export function refineByAssumptions(ce: Engine, e: Expr): Expr {
  if (assumedBy(ce).length === 0) return e;
  const facts = new Facts(ce);
  const walk = (x: Expr, depth: number): Expr => {
    if (depth > 64) return x;
    const ops = operandsOf(x);
    let node = x;
    if (ops.length > 0) {
      const next = ops.map((o) => walk(o, depth + 1));
      if (next.some((o, i) => o !== ops[i])) node = ce.function(x.operator, next);
    }
    for (let pass = 0; pass < 4; pass++) {
      const rewritten = RULES.reduce<Json | undefined>((hit, rule) => hit ?? rule(facts, node), undefined);
      if (rewritten === undefined) break;
      const boxed = box(ce, rewritten);
      if (boxed.isSame(node)) break;
      node = boxed;
    }
    return node;
  };
  return walk(e, 0);
}
