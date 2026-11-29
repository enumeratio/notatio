import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf } from "@notatio/engine";

// XGCD(a, b) is Fungrim's name for the extended Euclidean algorithm, and Fungrim's XGCD is the
// flat triple Tuple(g, s, t) with g = s·a + t·b. ExtendedGCD answers Wolfram's nested
// (g, (s, t)) where @notatio/number-theory is declared, so this unpacks it: XGCD keeps
// answering flat. Without that library the engine's own ExtendedGCD is already the flat triple.

export function evaluateXGCD(ce: ComputeEngine, a: Expression, b: Expression): Expression | undefined {
  const answer = ce.box(["ExtendedGCD", a.json, b.json] as never).evaluate();
  if (answer.operator !== "Tuple") return undefined;
  const [g, coefficients] = operandsOf(answer);
  if (g === undefined || coefficients?.operator !== "Tuple") return answer;
  return ce.function("Tuple", [g, ...operandsOf(coefficients)]);
}
