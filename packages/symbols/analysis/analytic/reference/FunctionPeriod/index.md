---
name: FunctionPeriod
domain: Elementary functions
signature: FunctionPeriod(f, x)
summary: The fundamental period of f in x, or 0 if f is provably not periodic.
signatures:
  - call: FunctionPeriod(f, x)
    description: the smallest positive p with f(x+p) = f(x) for every x, or 0 when f is not periodic.
    library: "@notatio/analytic"
    type: (expression, symbol) -> expression
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- A nonconstant polynomial, a genuine rational function, Sqrt, Ln, and Exp of a nonconstant affine argument are all provably non-periodic (each is monotonic or unbounded), so this answers `0` for them rather than declining.
- Sin/Cos(a x + b) has period $2\pi/|a|$; Tan(a x + b) has period $\pi/|a|$.
- A sum or product of Sin and Cos of rational multiples of x (no phase) is reduced by product-to-sum and takes the period $2\pi$ over the gcd of its frequencies; with a symbolic frequency only a lone Sin or Cos of $c x$, $c$ positive by assumption, is answered ($2\pi/c$). A constant after reduction (such as $\sin^2 x + \cos^2 x$), a phase, or Tan inside a sum is declined.
