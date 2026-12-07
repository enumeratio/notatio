import type { Engine, Expr } from "@notatio/engine";
import { operandsOf, symbolNameOf } from "@notatio/engine";
import { containsVar, polyOf } from "./function-properties.ts";
import { add, fracOf, frac, gcd, HALF, isZero, lcm, mul, neg, tooBig, type Frac } from "./exact-fraction.ts";

// FunctionPeriod of a sum or product of Sin and Cos of rational multiples of x.
//
// Product to sum reduces the expression to a trigonometric polynomial
//   c₀ + Σ_ω (s_ω sin ωx + c_ω cos ωx),   ω > 0 distinct,
//   sin a sin b = ½[cos(a−b) − cos(a+b)],  cos a cos b = ½[cos(a−b) + cos(a+b)],
//   sin a cos b = ½[sin(a+b) + sin(a−b)].
// Sinusoids of distinct frequencies are linearly independent, so the fundamental period of the
// polynomial is 2π/gcd(ω) over the frequencies whose (s_ω, c_ω) are not both zero, with
// gcd(p_i/q_i) = gcd(p_i)/lcm(q_i) for reduced fractions. A phase shift, Tan, or a symbolic
// frequency leaves the polynomial unread (cancellation between phases is not tracked); a
// polynomial with no oscillating term is a constant, which has no fundamental period.

/** Largest number of terms a product may expand to, and of factors in a power. */
const MAX_TERMS = 64;
const MAX_POWER = 8;

/** key `s:p/q` or `c:p/q` -> coefficient; frequency 0 under `c` is the constant. */
type Trig = Map<string, { kind: "s" | "c"; w: Frac; coef: Frac }>;

function put(t: Trig, kind: "s" | "c", w: Frac, coef: Frac): void {
  if (w[0] < 0n) {
    w = neg(w);
    if (kind === "s") coef = neg(coef); // sin is odd, cos is even
  }
  if (kind === "s" && isZero(w)) return;
  const key = `${kind}:${w[0]}/${w[1]}`;
  const prev = t.get(key);
  t.set(key, { kind, w, coef: prev === undefined ? coef : add(prev.coef, coef) });
}

function product(a: Trig, b: Trig): Trig | undefined {
  const out: Trig = new Map();
  for (const p of a.values()) {
    for (const q of b.values()) {
      const c = mul(mul(p.coef, q.coef), HALF);
      const [sum, diff] = [add(p.w, q.w), add(p.w, neg(q.w))];
      if (p.kind === "s" && q.kind === "s") {
        put(out, "c", diff, c);
        put(out, "c", sum, neg(c));
      } else if (p.kind === "c" && q.kind === "c") {
        put(out, "c", diff, c);
        put(out, "c", sum, c);
      } else {
        // sin a cos b = ½[sin(a+b) + sin(a−b)], with a the sine's frequency
        const [s, d] = p.kind === "s" ? [sum, diff] : [sum, add(q.w, neg(p.w))];
        put(out, "s", s, c);
        put(out, "s", d, c);
      }
      if (out.size > MAX_TERMS || [...out.values()].some((v) => tooBig(v.coef) || tooBig(v.w))) return undefined;
    }
  }
  return out;
}

const constant = (c: Frac): Trig => new Map([["c:0/1", { kind: "c" as const, w: [0n, 1n] as Frac, coef: c }]]);

function read(e: Expr, x: string, depth = 0): Trig | undefined {
  if (depth > 32) return undefined;
  const ops = operandsOf(e);
  if (!containsVar(e, x)) {
    const v = polyOf(e, x);
    const f = v === undefined ? undefined : fracOf(v[0]!);
    return f === undefined ? undefined : constant(f);
  }
  switch (e.operator) {
    case "Negate": {
      const inner = ops.length === 1 ? read(ops[0]!, x, depth + 1) : undefined;
      return inner === undefined ? undefined : product(constant([-1n, 1n]), inner);
    }
    case "Add": {
      const out: Trig = new Map();
      for (const o of ops) {
        const t = read(o, x, depth + 1);
        if (t === undefined) return undefined;
        for (const v of t.values()) put(out, v.kind, v.w, v.coef);
      }
      return out;
    }
    case "Multiply": {
      let acc = constant([1n, 1n]);
      for (const o of ops) {
        const t = read(o, x, depth + 1);
        const next = t === undefined ? undefined : product(acc, t);
        if (next === undefined) return undefined;
        acc = next;
      }
      return acc;
    }
    case "Divide": {
      if (ops.length !== 2 || containsVar(ops[1]!, x)) return undefined;
      const num = read(ops[0]!, x, depth + 1);
      const den = polyOf(ops[1]!, x);
      const d = den === undefined ? undefined : fracOf(den[0]!);
      if (num === undefined || d === undefined || isZero(d)) return undefined;
      return product(constant([d[1], d[0]]), num);
    }
    case "Power": {
      const n = ops[1] === undefined ? undefined : polyOf(ops[1], x);
      if (ops.length !== 2 || n === undefined || !Number.isInteger(n[0]) || n[0]! < 1 || n[0]! > MAX_POWER) {
        return undefined;
      }
      const base = read(ops[0]!, x, depth + 1);
      let acc = constant([1n, 1n]);
      for (let i = 0; base !== undefined && i < n[0]!; i++) {
        const next = product(acc, base);
        if (next === undefined) return undefined;
        acc = next;
      }
      return base === undefined ? undefined : acc;
    }
    case "Sin":
    case "Cos": {
      // a·x with no phase: a rational multiple of x
      const arg = ops.length === 1 ? polyOf(ops[0]!, x) : undefined;
      if (arg === undefined || arg.length !== 2 || arg[0] !== 0) return undefined;
      const a = fracOf(arg[1]!);
      if (a === undefined || isZero(a)) return undefined;
      const t: Trig = new Map();
      put(t, e.operator === "Sin" ? "s" : "c", a, [1n, 1n]);
      return t;
    }
    default:
      return undefined;
  }
}

/** `2π/g` for the fundamental frequency `g`, or `undefined` when no oscillating term survives. */
export function trigSumPeriod(ce: Engine, expr: Expr, x: string): Expr | undefined {
  const t = read(expr, x);
  if (t === undefined) return undefined;
  let [p, q] = [0n, 1n]; // gcd of numerators, lcm of denominators
  let oscillates = false;
  for (const v of t.values()) {
    if (isZero(v.coef) || isZero(v.w)) continue;
    oscillates = true;
    p = gcd(p, v.w[0]);
    q = lcm(q, v.w[1]);
  }
  if (!oscillates) return undefined;
  const [n, d] = frac(2n * q, p); // 2π · q/p
  const pi = ce.symbol("Pi");
  const top = n === 1n ? pi : ce.function("Multiply", [Number(n), pi]);
  return d === 1n ? top : ce.function("Divide", [top, Number(d)]);
}

/** `Sin(c x)` / `Cos(c x)` with a symbolic `c` the assumptions make positive: period `2π/c`. */
export function symbolicFrequencyPeriod(ce: Engine, expr: Expr, x: string): Expr | undefined {
  if ((expr.operator !== "Sin" && expr.operator !== "Cos") || operandsOf(expr).length !== 1) return undefined;
  const arg = operandsOf(expr)[0]!;
  if (arg.operator !== "Multiply") return undefined;
  const factors = operandsOf(arg);
  const rest = factors.filter((f) => symbolNameOf(f) !== x);
  if (rest.length !== factors.length - 1 || rest.length === 0 || rest.some((f) => containsVar(f, x))) return undefined;
  const c = rest.length === 1 ? rest[0]! : ce.function("Multiply", rest);
  if ((c as { isPositive?: boolean }).isPositive !== true) return undefined;
  return ce.function("Divide", [ce.function("Multiply", [2, ce.symbol("Pi")]), c]);
}
