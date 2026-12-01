import type { MathJsonExpression } from "@cortex-js/compute-engine";

// Apart from conventional-latex.ts so the editor's `typedLatex` wraps its strings without
// loading the engine.

/** The private head that `escapedText` (conventional-latex.ts) writes. */
export const TEXT_HEAD = "EscapedText";

export function isStringAtom(x: MathJsonExpression): boolean {
  return typeof x === "string" && x.length >= 2 && x.startsWith("'") && x.endsWith("'");
}

/** `expr` with every string atom wrapped for `escapedText`. */
export const withStringsWrapped = (expr: MathJsonExpression): MathJsonExpression =>
  isStringAtom(expr)
    ? [TEXT_HEAD, expr]
    : Array.isArray(expr)
      ? (expr.map((x, i) =>
          i === 0 ? x : withStringsWrapped(x as MathJsonExpression),
        ) as unknown as MathJsonExpression)
      : expr;
