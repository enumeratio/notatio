---
name: FunctionMonotonicity
domain: Elementary functions
signature: FunctionMonotonicity(f, x)
summary: 1 if f is increasing over its whole domain, -1 if decreasing, 0 if constant, Indeterminate otherwise.
signatures:
  - call: FunctionMonotonicity(f, x)
    description: whether f is monotonic in the real variable x over the whole real line.
    library: "@notatio/analytic"
    type: (expression, symbol) -> expression
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- Matches Wolfram's own convention, confirmed against `wolframscript`, that a proper (non-`Reals`) domain already answers `Indeterminate` -- `FunctionMonotonicity(Sqrt(x), x)` and `FunctionMonotonicity(Log(x), x)` are `Indeterminate`, not declined, because their domain isn't all of $\mathbb R$, not because this file can't analyze them.
- For a polynomial with domain $\mathbb R$, the sign of its derivative is read off in closed form -- constant sign (possibly touching zero at one point) gives 1 or -1, a proven sign change gives `Indeterminate`. Exp of an affine argument is always 1 or -1, by the sign of the argument's slope.
- Answers `Indeterminate` only where the failure is proven: a polynomial derivative of odd degree or with a simple sign change (rational coefficients), a rational function whose derivative numerator is such a polynomial, `Sin`/`Cos`, or a function not defined on all of $\mathbb R$ (a real pole, a point outside a `Sqrt` or `Log`, `Tan`'s poles). Anything else leaves the call unevaluated: a derivative that is a multi-term polynomial of even degree > 2, `Sqrt` or `Log` over all of $\mathbb R$, or the classifier declining (see [[FunctionDomain]]).
- A sum of `Ramp` terms, `c Ramp(a x + b)`, with a linear part is piecewise linear: every piece's slope is an exact rational sum, `1` (or `-1`) answers when no piece goes the other way (`Ramp(x) + 1`, `x + Ramp(x)`; Wolfram calls nondecreasing `1`), and slopes of both signs answer `Indeterminate`. A `Ramp` of a nonlinear argument, or any other term, leaves the call unevaluated.
