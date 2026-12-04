import { type Engine, type EvaluateOptions, type Expr, operandsOf, symbolNameOf } from "@notatio/engine";

// E[sin(a x + b)] and E[cos(a x + b)] from the distribution's characteristic function phi:
// E[e^{i(aX + b)}] = e^{ib} phi(a), whose imaginary and real parts they are. phi comes from
// `CharacteristicFunction`, so every distribution that has one answers; one that has none, or whose
// value this cannot split into real and imaginary parts, leaves the call unevaluated.

type Parts = readonly [re: Expr, im: Expr];

const hasImaginary = (expr: Expr): boolean => /"(Complex|ImaginaryUnit)"/.test(JSON.stringify(expr.json));

/**
 * Real and imaginary parts of z, taking every symbol real (they are distribution parameters).
 * Handles what a characteristic function is built from: sums, products, e^w, and anything with no
 * imaginary part in it. `undefined` for the rest.
 */
function partsOf(ce: Engine, z: Expr): Parts | undefined {
  const times = (a: Parts, b: Parts): Parts => [
    ce.function("Subtract", [ce.function("Multiply", [a[0], b[0]]), ce.function("Multiply", [a[1], b[1]])]),
    ce.function("Add", [ce.function("Multiply", [a[0], b[1]]), ce.function("Multiply", [a[1], b[0]])]),
  ];
  if (z.operator === "Complex" || symbolNameOf(z) === "ImaginaryUnit") {
    return [ce.function("Re", [z]).evaluate(), ce.function("Im", [z]).evaluate()];
  }
  if (!hasImaginary(z)) return [z, ce.Zero];
  const ops = operandsOf(z);
  if (z.operator === "Add" || z.operator === "Multiply") {
    const parts = ops.map((op) => partsOf(ce, op));
    if (parts.some((p) => p === undefined)) return undefined;
    return (parts as Parts[]).reduce((acc, p) =>
      z.operator === "Add" ? [ce.function("Add", [acc[0], p[0]]), ce.function("Add", [acc[1], p[1]])] : times(acc, p),
    );
  }
  if (z.operator === "Negate") {
    const p = partsOf(ce, ops[0]!);
    return p && [ce.function("Negate", [p[0]]), ce.function("Negate", [p[1]])];
  }
  const exponent =
    z.operator === "Exp"
      ? ops[0]
      : z.operator === "Power" && symbolNameOf(ops[0]) === "ExponentialE"
        ? ops[1]
        : undefined;
  if (exponent === undefined) return undefined;
  const w = partsOf(ce, exponent);
  if (w === undefined) return undefined;
  const magnitude = ce.function("Exp", [w[0]]);
  return [
    ce.function("Multiply", [magnitude, ce.function("Cos", [w[1]])]),
    ce.function("Multiply", [magnitude, ce.function("Sin", [w[1]])]),
  ];
}

/** g = a x + b as [a, b], a and b free of x; `undefined` when g is not linear in x by its shape. */
function linearIn(
  ce: Engine,
  g: Expr,
  varName: string,
  isConstant: (e: Expr) => boolean,
): readonly [Expr, Expr] | undefined {
  if (isConstant(g)) return [ce.Zero, g];
  if (symbolNameOf(g) === varName) return [ce.One, ce.Zero];
  const ops = operandsOf(g);
  if (g.operator === "Negate") {
    const inner = linearIn(ce, ops[0]!, varName, isConstant);
    return inner && [ce.function("Negate", [inner[0]]), ce.function("Negate", [inner[1]])];
  }
  if (g.operator === "Add") {
    const terms = ops.map((op) => linearIn(ce, op, varName, isConstant));
    if (terms.some((t) => t === undefined)) return undefined;
    const lines = terms as (readonly [Expr, Expr])[];
    return [
      ce.function(
        "Add",
        lines.map((t) => t[0]),
      ),
      ce.function(
        "Add",
        lines.map((t) => t[1]),
      ),
    ];
  }
  if (g.operator === "Multiply") {
    const varying = ops.filter((op) => !isConstant(op));
    if (varying.length !== 1) return undefined;
    const inner = linearIn(ce, varying[0]!, varName, isConstant);
    if (inner === undefined) return undefined;
    const rest = ops.filter((op) => isConstant(op));
    return [ce.function("Multiply", [...rest, inner[0]]), ce.function("Multiply", [...rest, inner[1]])];
  }
  return undefined;
}

/** E[sin g(X)] or E[cos g(X)] for g linear in the bound variable, else `undefined`. */
export function trigExpectation(
  ce: Engine,
  f: Expr,
  varName: string,
  dist: Expr,
  options: EvaluateOptions,
  isConstant: (e: Expr) => boolean,
): Expr | undefined {
  if (f.operator !== "Sin" && f.operator !== "Cos") return undefined;
  const line = linearIn(ce, operandsOf(f)[0]!, varName, isConstant);
  if (line === undefined) return undefined;
  const [a, b] = line;
  const phi = ce.function("CharacteristicFunction", [dist, a]).evaluate();
  if (phi.operator === "CharacteristicFunction") return undefined;
  const parts = partsOf(
    ce,
    ce.function("Multiply", [ce.function("Exp", [ce.function("Multiply", ["ImaginaryUnit", b])]), phi]),
  );
  if (parts === undefined) return undefined;
  const value = f.operator === "Sin" ? parts[1] : parts[0];
  return options.numericApproximation ? value.N() : value.evaluate();
}
