import {
  bigRationalAt,
  type Engine,
  type Expr,
  extendHead,
  integerAt,
  operandsOf,
  symbolNameOf,
} from "@notatio/engine";
import { type EvalOptions, type Json, isExactZero } from "@notatio/ce-patches";
import { JACOBI_POLE_HEADS, MAX_LAURENT_ORDER, jacobiLaurent } from "./jacobi-laurent.ts";
import { JACOBI_M_SERIES_HEADS, MAX_ORDER, jacobiMCoefficients } from "./jacobi-m-series.ts";

// Series of a Jacobi function in its parameter, `Series(JacobiCN(u, m), m, 0, n)`, with u free of
// m. compute-engine's Taylor fallback differentiates at m = 0, where the closed forms for ∂ₘ are
// 0/0, so it leaves Derivative terms; the coefficients come from jacobi-m-series.ts instead.
// The Laurent series in u of ns, cs and ds at u = 0 (a pole, where the Taylor fallback holds the
// call) come from jacobi-laurent.ts.

const DEFAULT_ORDER = 5;
/** How many orders past the one asked the O(·) may move: a parity zero skips one. */
const MAX_PARITY_GAP = 3;
const HEADS = new Set([...JACOBI_M_SERIES_HEADS, ...JACOBI_POLE_HEADS]);

/** `Series(ns/cs/ds(u, m), u, 0, n)` for m free of u, or undefined when the call is not that. */
function poleSeries(
  ce: Engine,
  head: string,
  variable: string,
  x: Expr,
  u: Expr,
  m: Expr,
  extra: number,
  x0: Expr,
  order: Expr | undefined,
): Expr | undefined {
  if (extra > 0 || symbolNameOf(u) !== variable || m.symbols.includes(variable) || !isExactZero(x0.N()))
    return undefined;
  const n = order === undefined ? DEFAULT_ORDER : Math.floor(order.N().re);
  const terms = jacobiLaurent(head, n, m.json as Json);
  if (terms === undefined || !(n <= MAX_LAURENT_ORDER)) return undefined;
  const summands = terms.map(([exponent, coefficient]) => {
    const c = ce.box(coefficient as never);
    if (exponent === 0) return c;
    if (exponent === 1) return ce.function("Multiply", [c, x]);
    if (exponent === -1) return ce.function("Divide", [c, x]);
    return ce.function("Multiply", [c, ce.function("Power", [x, ce.number(exponent)])]);
  });
  return ce.function("Add", [...summands, ce.function("BigO", [ce.function("Power", [x, ce.number(n + 1)])])]);
}

/** The exponent of `variable` in a term read as `c · variable^k`, or undefined for anything else. */
function degreeIn(term: Expr, variable: string): number | undefined {
  if (!term.symbols.includes(variable)) return 0;
  if (symbolNameOf(term) === variable) return 1;
  const operands = operandsOf(term);
  switch (term.operator) {
    case "Negate":
      return degreeIn(operands[0]!, variable);
    case "Power": {
      const k = integerAt(operands[1]);
      return symbolNameOf(operands[0]) === variable && k !== undefined ? k : undefined;
    }
    case "Multiply": {
      const degrees = operands.map((factor) => degreeIn(factor, variable));
      return degrees.includes(undefined) ? undefined : degrees.reduce((sum, d) => sum! + d!, 0);
    }
    default:
      return undefined;
  }
}

export function declareSeriesJacobi(ce: Engine): void {
  const native = ce.lookupDefinition("Series");
  if (native === undefined || !("operator" in native)) return;
  const before = native.operator.evaluate;
  // Native leaves a Jacobi head at a symbolic m unevaluated in its Taylor terms (a broadcastable head is not
  // evaluated there), so sn(0, m), cn(0, m) and dn(0, m) stay in the coefficients, and a coefficient that is zero
  // is not seen as one: the O(·) then sits at n + 1 rather than at the next nonzero term, as it does for the
  // reduced coefficients (sn, cn and dn have a parity, so every other one vanishes). Evaluate the result, and
  // take the O(·) to the first nonzero term from n + 1.
  const reduced = (ops: readonly Expr[], options: EvalOptions): Expr | undefined => before?.(ops, options)?.evaluate();
  const taylor = (ops: readonly Expr[], options: EvalOptions): Expr | undefined => {
    const [f, x, x0, order] = ops;
    const head = f?.operator;
    const raw = before?.(ops, options);
    if (head === undefined || !HEADS.has(head)) return raw;
    // No Jacobi call left standing: another library's declarations already reduced it, so keep native's series.
    if (raw === undefined || !JSON.stringify(raw.json).includes('"Jacobi')) return raw;
    const variable = x === undefined ? undefined : symbolNameOf(x);
    if (
      variable === undefined ||
      x0 === undefined ||
      order === undefined ||
      options.numericApproximation ||
      !isExactZero(x0.N())
    ) {
      return reduced(ops, options);
    }
    const n = Math.floor(order.N().re);
    for (let k = n + 1; k <= n + MAX_PARITY_GAP; k++) {
      const series = reduced([f!, x!, x0, ce.number(k)], options);
      if (series?.operator !== "Add") break;
      const terms = operandsOf(series).filter((term) => term.operator !== "BigO");
      const next = terms.filter((term) => degreeIn(term, variable) === k);
      if (next.length === 0) continue;
      const kept = terms.filter((term) => !next.includes(term));
      return ce.function("Add", [...kept, ce.function("BigO", [ce.function("Power", [x!, ce.number(k)])])]);
    }
    return reduced(ops, options);
  };
  extendHead(ce, "Series", {
    evaluate: (ops: readonly Expr[], options: EvalOptions) => {
      const [f, x, x0, order] = ops;
      const head = f?.operator;
      if (head === undefined || !HEADS.has(head) || x === undefined || x0 === undefined) {
        return taylor(ops, options);
      }
      if (options.numericApproximation) return taylor(ops, options);
      const variable = symbolNameOf(x);
      const [u, m, ...extra] = operandsOf(f);
      if (JACOBI_POLE_HEADS.includes(head) && variable !== undefined && u !== undefined && m !== undefined) {
        const laurent = poleSeries(ce, head, variable, x, u, m, extra.length, x0, order);
        if (laurent !== undefined) return laurent;
      }
      const claimed =
        variable !== undefined &&
        extra.length === 0 &&
        u !== undefined &&
        m !== undefined &&
        symbolNameOf(m) === variable &&
        !u.symbols.includes(variable) &&
        isExactZero(x0.N());
      if (!claimed) return taylor(ops, options);
      const n = order === undefined ? DEFAULT_ORDER : Math.floor(order.N().re);
      if (!(n >= 0) || n > MAX_ORDER) return taylor(ops, options);

      // A numeric u that zeroes cos or sin makes the quotient heads poles at m = 0: not a power series.
      const vanishes = (denominator: Json): boolean => {
        const value = ce.box(denominator as never).N();
        return u.unknowns.length === 0 && Math.abs(value.re) < 1e-12 && Math.abs(value.im) < 1e-12;
      };
      const coefficients = jacobiMCoefficients(head, n, u.json as Json, vanishes, bigRationalAt(u));
      if (coefficients === undefined) return taylor(ops, options);
      const terms = coefficients.flatMap((coefficient, k): Expr[] => {
        if (coefficient === 0) return [];
        const c = ce.box(coefficient as never);
        return [k === 0 ? c : ce.function("Multiply", [c, k === 1 ? x : ce.function("Power", [x, ce.number(k)])])];
      });
      return ce.function("Add", [...terms, ce.function("BigO", [ce.function("Power", [x, ce.number(n + 1)])])]);
    },
  });
}
