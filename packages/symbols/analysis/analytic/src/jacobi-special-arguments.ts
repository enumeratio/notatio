import { type Engine as ComputeEngine, type Expr as Expression, operandsOf } from "@notatio/engine";
import { isExactJson } from "./exact-json.ts";

// The Jacobi functions at arguments on the lattice a K(m) + b i K(1 - m), 2a and b integers
// (DLMF 22.4, 22.5, Table 22.5.2). One helper holds the values of sn, cn and dn there, over a
// common denominator N so that a pole in one function does not hide the finite quotient of two
// poles; the twelve quotient heads and `JacobiZN` all read it. With k' = sqrt(1 - m) and
// k = sqrt(m), principal roots, the values are the continuation from m in (0, 1) and were
// checked against N on a grid of real m in (0, 1) and complex m (tests/jacobi-special-arguments.test.ts).

/** sn = S/N, cn = C/N, dn = D/N, and the twelve quotients are ratios of these four. */
export interface Quad {
  readonly S: Expression;
  readonly C: Expression;
  readonly D: Expression;
  readonly N: Expression;
}

type Triple = readonly [Expression, Expression, Expression];

/** The one `EllipticK` call inside a product, quotient or sign (u = coefficient * K), if there is exactly one. */
function soleK(term: Expression): Expression | undefined {
  if (term.operator === "EllipticK") return term;
  if (term.operator !== "Multiply" && term.operator !== "Divide" && term.operator !== "Negate") return undefined;
  const found = operandsOf(term)
    .map(soleK)
    .filter((k) => k !== undefined);
  return found.length === 1 ? found[0] : undefined;
}

/**
 * u = a K(m) + b i K(1 - m) as `[2a, b]` when both are integers, else undefined. Only a literal
 * `EllipticK` call counts, never a number it might evaluate to.
 */
export function latticePoint(ce: ComputeEngine, u: Expression, m: Expression): readonly [number, number] | undefined {
  const complement = ce.function("Subtract", [1, m]).evaluate();
  let halves = 0;
  let imaginary = 0;
  for (const term of u.operator === "Add" ? operandsOf(u) : [u]) {
    const k = soleK(term);
    if (k === undefined) return undefined;
    const coefficient = ce.function("Divide", [term, k]).evaluate();
    if (!isExactJson(coefficient.json) || !Number.isFinite(coefficient.re) || !Number.isFinite(coefficient.im)) {
      return undefined;
    }
    const argument = operandsOf(k)[0]!;
    if (argument.isSame(m)) {
      if (coefficient.im !== 0 || !Number.isInteger(2 * coefficient.re)) return undefined;
      halves += 2 * coefficient.re;
    } else if (argument.isSame(complement)) {
      if (coefficient.re !== 0 || !Number.isInteger(coefficient.im)) return undefined;
      imaginary += coefficient.im;
    } else return undefined;
  }
  return Math.abs(halves) < 1e6 && Math.abs(imaginary) < 1e6 ? [halves, imaginary] : undefined;
}

const mod = (n: number, d: number): number => ((n % d) + d) % d;

/** sn, cn, dn (common denominator N) at u = a K + b i K', or undefined when u is not on the lattice. */
export function specialArgumentQuad(ce: ComputeEngine, u: Expression, m: Expression): Quad | undefined {
  const point = latticePoint(ce, u, m);
  if (point === undefined) return undefined;
  const [halves, imaginary] = point;
  const fn = (head: string, ...args: (Expression | number)[]) => ce.function(head, args);
  const kPrime = fn("Sqrt", fn("Subtract", 1, m));
  const k = fn("Sqrt", m);
  const root = fn("Sqrt", fn("Add", 1, kPrime));
  const rootPrime = fn("Sqrt", kPrime);

  // The quarter-period offsets 0, K/2, K, 3K/2 (Table 22.5.2); 2K and 4K shifts below.
  const table: Triple[] = [
    [ce.Zero, ce.One, ce.One],
    [fn("Divide", 1, root), fn("Divide", rootPrime, root), rootPrime],
    [ce.One, ce.Zero, kPrime],
    [fn("Divide", 1, root), fn("Negate", fn("Divide", rootPrime, root)), rootPrime],
  ];
  let [S, C, D] = table[mod(halves, 4)]!;
  let N: Expression = ce.One;
  if (mod(halves, 8) >= 4) [S, C] = [fn("Negate", S), fn("Negate", C)]; // u + 2K: sn, cn change sign

  const twoIKPairs = Math.floor(imaginary / 2);
  if (mod(imaginary, 2) === 1) {
    // u + iK': sn -> 1/(k sn), cn -> -i dn/(k sn), dn -> -i cn/sn, over the denominator k sn.
    [S, C, D, N] = [
      N,
      fn("Multiply", fn("Negate", ce.symbol("ImaginaryUnit")), D),
      fn("Multiply", fn("Negate", ce.symbol("ImaginaryUnit")), k, C),
      fn("Multiply", k, S),
    ];
  }
  if (mod(twoIKPairs, 2) === 1) [C, D] = [fn("Negate", C), fn("Negate", D)]; // u + 2iK': cn, dn change sign
  const [s, c, d, n] = [S, C, D, N].map((x) => x.evaluate());
  return { S: s!, C: c!, D: d!, N: n! };
}

/** The Jacobi zeta Z(u | m) on the real lattice a K (DLMF 22.16, 22.5): 0 at 0 and K, (1 - k')/2 at K/2, 2K-periodic and odd about K. */
export function specialArgumentZeta(ce: ComputeEngine, u: Expression, m: Expression): Expression | undefined {
  const point = latticePoint(ce, u, m);
  if (point === undefined || point[1] !== 0) return undefined;
  const half = ce.function("Divide", [
    ce.function("Subtract", [1, ce.function("Sqrt", [ce.function("Subtract", [1, m])])]),
    2,
  ]);
  const value = [ce.Zero, half, ce.Zero, ce.function("Negate", [half])][mod(point[0], 4)]!;
  return value.evaluate();
}
