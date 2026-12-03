import { bigIntegerAt, operandsOf, type CompileHandler, type Engine, type Expr } from "@notatio/engine";

// ExtendedGCD answers Wolfram's nested shape for every arity and every ring: the gcd, then
// the list of Bezout coefficients, `(g, (x₁, …, xₙ))` with g = Σ xᵢaᵢ. Both container
// levels are `Tuple`, the head the records use. Every definition of the head builds its
// answer here, so no route can keep a flat `(g, x₁, …, xₙ)`.

/** The signature's result: the gcd, then the tuple of coefficients. */
export const EXTENDED_GCD_RESULT = "tuple<number, tuple>";

/** `(g, (x₁, …, xₙ))` from the gcd and its coefficients. */
export function extendedGcdResult(ce: Engine, gcd: Expr, coefficients: readonly Expr[]): Expr {
  return ce.function("Tuple", [gcd, ce.function("Tuple", [...coefficients])]);
}

/**
 * The JavaScript lowering of a call whose operands are all integer literals: the evaluated
 * nested answer as an array literal. compute-engine folds a constant call to a flat tuple
 * only; the nested one it declines. A call with an unknown operand has no lowering (the
 * Bezout coefficients need an integer algorithm no target carries), and neither has GLSL,
 * whose points hold reals, not points.
 */
export const compileConstantExtendedGcd =
  (ce: Engine): CompileHandler =>
  (args, _compile, context) => {
    if (context.language !== "javascript" || args.length === 0 || !args.every((arg) => bigIntegerAt(arg) !== undefined))
      return undefined;
    // The compiler lowers the expression a handler answers with (compute-engine 0.194 and after).
    return ce.function("ExtendedGCD", [...args]).evaluate();
  };

/** A flat `Tuple(g, x₁, …, xₙ)` (compute-engine's two-integer answer) as `(g, (x₁, …, xₙ))`;
 *  anything else is not a flat result and is left for the caller to decline. */
export function nestFlatExtendedGcd(ce: Engine, flat: Expr | undefined): Expr | undefined {
  if (flat?.operator !== "Tuple") return undefined;
  const [gcd, ...coefficients] = operandsOf(flat);
  return gcd === undefined ? undefined : extendedGcdResult(ce, gcd, coefficients);
}
