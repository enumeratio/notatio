---
name: FunctionSign
domain: Elementary functions
signature: FunctionSign(f, x)
summary: 1 if f is nonnegative over its whole domain, -1 if nonpositive, Indeterminate otherwise.
signatures:
  - call: FunctionSign(f, x)
    description: the sign of f in the real variable x, when it is constant over the whole real line.
    library: "@notatio/analytic"
    type: (expression, symbol) -> expression
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- Matches Wolfram's convention that this needs domain $\mathbb R$ to answer definitively -- `FunctionSign(Sqrt(x), x)` is `Indeterminate` even though $\sqrt x\ge0$ wherever it's defined, because $\sqrt x$ isn't defined for every real x (confirmed against `wolframscript`).
- A polynomial's sign comes from its closed-form shape (see [[FunctionMonotonicity]]'s classifier); a rational function's sign is the product of its numerator's and denominator's, when both are individually determinate; Exp is always 1.
- `Indeterminate` is answered only where the change of sign is proven (an odd degree or a simple root, with rational coefficients, `Sin`/`Cos`, or a function not defined on all of $\mathbb R$). A multi-term polynomial of even degree > 2 leaves the call unevaluated.
