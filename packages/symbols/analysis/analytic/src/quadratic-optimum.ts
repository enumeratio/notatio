import type { Engine, Expr } from "@notatio/engine";
import { operandsOf, symbolNameOf } from "@notatio/engine";
import { add, fracOf, frac, isZero, mul, neg, tooBig, type Frac } from "./exact-fraction.ts";

// Minimize / Maximize / MinValue / MaxValue of a quadratic in several variables, unconstrained:
//   f(x) = ½ xᵀHx + bᵀx + c,  H symmetric with rational entries.
// When H is positive definite (every leading principal minor > 0, Sylvester's criterion) the unique
// minimum is at x* = −H⁻¹b with value c + ½ bᵀx*; Maximize is the same on −f. A semidefinite or
// indefinite H leaves f unbounded or its optimum a ray, which Wolfram reports differently
// (−Infinity, or a free parameter), so those decline.

const MAX_VARS = 4;

type Poly = Map<string, Frac>; // exponent vector "e1,e2,..." -> coefficient

const ZERO: Frac = [0n, 1n];
const ONE: Frac = [1n, 1n];

function padd(a: Poly, b: Poly): Poly {
  const out: Poly = new Map(a);
  for (const [k, v] of b) out.set(k, add(out.get(k) ?? ZERO, v));
  return out;
}

function pmul(a: Poly, b: Poly): Poly | undefined {
  const out: Poly = new Map();
  for (const [ka, va] of a) {
    for (const [kb, vb] of b) {
      const e = ka.split(",").map((s, i) => Number(s) + Number(kb.split(",")[i]));
      if (e.reduce((p, q) => p + q, 0) > 2) return undefined;
      const k = e.join(",");
      const v = add(out.get(k) ?? ZERO, mul(va, vb));
      if (tooBig(v)) return undefined;
      out.set(k, v);
    }
  }
  return out;
}

const key = (n: number, at: number[]): string =>
  Array.from({ length: n }, (_, i) => at.filter((j) => j === i).length).join(",");

function read(e: Expr, vars: readonly string[], depth = 0): Poly | undefined {
  const n = vars.length;
  if (depth > 32) return undefined;
  const name = symbolNameOf(e);
  if (name !== undefined) {
    const i = vars.indexOf(name);
    return i < 0 ? undefined : new Map([[key(n, [i]), ONE]]);
  }
  const ops = operandsOf(e);
  if (ops.length === 0) {
    const v = (e as { isNumberLiteral?: boolean }).isNumberLiteral === true ? (e as { re: number }).re : undefined;
    const f = v === undefined ? undefined : fracOf(v);
    return f === undefined ? undefined : new Map([[key(n, []), f]]);
  }
  switch (e.operator) {
    case "Negate": {
      const p = ops.length === 1 ? read(ops[0]!, vars, depth + 1) : undefined;
      return p === undefined ? undefined : new Map([...p].map(([k, v]) => [k, neg(v)]));
    }
    case "Add": {
      let acc: Poly = new Map();
      for (const o of ops) {
        const p = read(o, vars, depth + 1);
        if (p === undefined) return undefined;
        acc = padd(acc, p);
      }
      return acc;
    }
    case "Multiply": {
      let acc: Poly | undefined = new Map([[key(n, []), ONE]]);
      for (const o of ops) {
        const p = read(o, vars, depth + 1);
        acc = p === undefined || acc === undefined ? undefined : pmul(acc, p);
        if (acc === undefined) return undefined;
      }
      return acc;
    }
    case "Divide": {
      const [num, den] = [ops[0] && read(ops[0], vars, depth + 1), ops[1] && read(ops[1], vars, depth + 1)];
      const d = den?.size === 1 ? den.get(key(n, [])) : undefined;
      if (ops.length !== 2 || num === undefined || d === undefined || isZero(d)) return undefined;
      return new Map([...num].map(([k, v]) => [k, mul(v, [d[1], d[0]])]));
    }
    case "Power": {
      const p = ops[0] && read(ops[0], vars, depth + 1);
      const m = ops[1] && read(ops[1], vars, depth + 1);
      const ex = m?.size === 1 ? m.get(key(n, [])) : undefined;
      if (ops.length !== 2 || p === undefined || ex === undefined || ex[1] !== 1n || ex[0] < 0n || ex[0] > 2n) {
        return undefined;
      }
      let acc: Poly | undefined = new Map([[key(n, []), ONE]]);
      for (let i = 0n; acc !== undefined && i < ex[0]; i++) acc = pmul(acc, p);
      return acc;
    }
    default:
      return undefined;
  }
}

/** Solve H z = r over the rationals by Gauss-Jordan; `undefined` when singular or an entry grows too large. */
function solve(H: Frac[][], r: Frac[]): Frac[] | undefined {
  const n = r.length;
  const M = H.map((row, i) => [...row, r[i]!]);
  for (let c = 0; c < n; c++) {
    const p = M.findIndex((row, i) => i >= c && !isZero(row[c]!));
    if (p < 0) return undefined;
    [M[c], M[p]] = [M[p]!, M[c]!];
    const inv = frac(M[c]![c]![1], M[c]![c]![0]);
    M[c] = M[c]!.map((v) => mul(v, inv));
    for (let i = 0; i < n; i++) {
      if (i === c) continue;
      const f = M[i]![c]!;
      M[i] = M[i]!.map((v, j) => add(v, neg(mul(f, M[c]![j]!))));
      if (M[i]!.some(tooBig)) return undefined;
    }
  }
  return M.map((row) => row[n]!);
}

/** The determinant of the leading `k × k` block by fraction elimination (k ≤ MAX_VARS). */
function minor(H: Frac[][], k: number): Frac {
  return principalMinor(
    H,
    Array.from({ length: k }, (_, i) => i),
  );
}

/** The determinant of the principal submatrix of `H` on the indices `at`. */
function principalMinor(H: Frac[][], at: readonly number[]): Frac {
  const k = at.length;
  const M = at.map((i) => at.map((j) => H[i]![j]!));
  let det: Frac = ONE;
  for (let c = 0; c < k; c++) {
    const p = M.findIndex((row, i) => i >= c && !isZero(row[c]!));
    if (p < 0) return ZERO;
    if (p !== c) {
      [M[c], M[p]] = [M[p]!, M[c]!];
      det = neg(det);
    }
    det = mul(det, M[c]![c]!);
    const inv = frac(M[c]![c]![1], M[c]![c]![0]);
    for (let i = c + 1; i < k; i++) {
      const f = mul(M[i]![c]!, inv);
      M[i] = M[i]!.map((v, j) => add(v, neg(mul(f, M[c]![j]!))));
    }
  }
  return det;
}

const toExpr = (ce: Engine, f: Frac): Expr =>
  f[1] === 1n ? ce.number(Number(f[0])) : ce.function("Divide", [Number(f[0]), Number(f[1])]).evaluate();

/** The optimum of a quadratic over `vars`, as `{ value, point }` in the variables' order, or `undefined`. */
export function quadraticOptimum(
  ce: Engine,
  expr: Expr,
  vars: readonly string[],
  direction: "min" | "max",
): { value: Expr; point: Expr[] } | undefined {
  const n = vars.length;
  if (n < 2 || n > MAX_VARS || new Set(vars).size !== n) return undefined;
  let poly = read(expr, vars);
  if (poly === undefined) return undefined;
  if (direction === "max") poly = new Map([...poly].map(([k, v]) => [k, neg(v)]));
  const at = (...idx: number[]): Frac => poly.get(key(n, idx)) ?? ZERO;
  const H: Frac[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? mul([2n, 1n], at(i, i)) : at(i, j))),
  );
  for (let k = 1; k <= n; k++) if (minor(H, k)[0] <= 0n) return undefined;
  const b = Array.from({ length: n }, (_, i) => neg(at(i)));
  const x = solve(H, b);
  if (x === undefined) return undefined;
  // f(x*) = c + ½ bᵀx*, with b the linear coefficients (the negated right-hand side above)
  let value = at();
  for (let i = 0; i < n; i++) value = add(value, mul([1n, 2n], mul(neg(b[i]!), x[i]!)));
  if (direction === "max") value = neg(value);
  return { value: toExpr(ce, value), point: x.map((v) => toExpr(ce, v)) };
}

export type Curvature = "convex" | "concave" | "linear" | "indefinite";

/** Every nonempty subset of `0..n-1` of the given size parity-free (n ≤ MAX_VARS keeps this at most 15). */
function subsets(n: number): number[][] {
  const out: number[][] = [];
  for (let mask = 1; mask < 1 << n; mask++)
    out.push(Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i)));
  return out;
}

/**
 * The curvature of a polynomial of total degree at most 2 over `vars` (every symbol of `expr` among them,
 * rational coefficients): its Hessian H is constant, and f is convex iff H is positive semidefinite, which holds
 * iff every principal minor is ≥ 0 (concave: the same for −H). A Hessian that is neither is indefinite, so f is
 * neither convex nor concave. `undefined` for anything else (a higher degree, a free symbol, too many variables).
 */
export function quadraticCurvature(expr: Expr, vars: readonly string[]): Curvature | undefined {
  const n = vars.length;
  if (n < 1 || n > MAX_VARS || new Set(vars).size !== n) return undefined;
  const poly = read(expr, vars);
  if (poly === undefined) return undefined;
  const at = (...idx: number[]): Frac => poly.get(key(n, idx)) ?? ZERO;
  const H: Frac[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? mul([2n, 1n], at(i, i)) : at(i, j))),
  );
  if (H.every((row) => row.every(isZero))) return "linear";
  const semidefinite = (sign: 1n | -1n): boolean =>
    subsets(n).every((s) => {
      const m = principalMinor(
        H.map((row) => row.map((v) => (sign === 1n ? v : neg(v)))),
        s,
      );
      return m[0] >= 0n;
    });
  if (semidefinite(1n)) return "convex";
  return semidefinite(-1n) ? "concave" : "indefinite";
}
