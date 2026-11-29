---
name: FunctionConvexity
domain: Elementary functions
signature: FunctionConvexity(f, x)
summary: 1 if f is convex over its whole domain, -1 if concave, 0 if affine, Indeterminate otherwise.
signatures:
  - call: FunctionConvexity(f, x)
    description: the convexity of f in the real variable x over the whole real line, from the sign of its second derivative.
    library: "@notatio/analytic"
    type: (expression, symbol) -> expression
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- Same domain-first convention as [[FunctionMonotonicity]] -- a domain that isn't all of $\mathbb R$ answers `Indeterminate` (confirmed against `wolframscript`), it isn't a decline.
- For a polynomial, reads the sign of the second derivative in closed form; Exp of an affine argument is always convex ($a^2 e^{ax+b}>0$).
- Answers `Indeterminate` only where the failure is proven (an odd-degree or sign-changing second derivative with rational coefficients, `Sin`/`Cos`, or a function not defined on all of $\mathbb R$). Anything else leaves the call unevaluated: a multi-term even-degree second derivative of degree > 2, a rational function without real poles, `Sqrt` or `Log` over all of $\mathbb R$, or the classifier declining.
