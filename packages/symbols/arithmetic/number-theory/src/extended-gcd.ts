import { bigIntegerAt, type CompileHandler, type Engine, type Expr } from "@notatio/engine";

// ExtendedGCD answers Wolfram's nested shape for every arity and every ring: the gcd, then
// the list of Bezout coefficients, `(g, [x₁, …, xₙ])` with g = Σ xᵢaᵢ, as compute-engine's own
// does for integers. The Gaussian definition builds its answer here to match.

/** The signature's result: the gcd, then the tuple of coefficients. */
export const EXTENDED_GCD_RESULT = "tuple<number, list<number>>";

/** `(g, [x₁, …, xₙ])` from the gcd and its coefficients. */
export function extendedGcdResult(ce: Engine, gcd: Expr, coefficients: readonly Expr[]): Expr {
  return ce.function("Tuple", [gcd, ce.function("List", [...coefficients])]);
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
