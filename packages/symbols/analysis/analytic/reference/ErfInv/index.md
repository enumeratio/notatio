---
name: ErfInv
domain: Special functions
signature: ErfInv(x)
summary: 'The inverse error function: $\operatorname{erfinv}(x)$ solves $\operatorname{erf}(y) = x$ for $-1 < x < 1$.'
signatures:
  - call: ErfInv(x)
    description: the inverse error function, solving $\operatorname{erf}(y) = x$.
  - call: ErfInv(x)
    description: 'The inverse error function: $\operatorname{erfinv}(x)$ solves $\operatorname{erf}(y) = x$ for $-1 < x < 1$.'
    library: enumeratio-analytic
    type: ((complex | infinity, (complex | infinity)?) -> number) & ((number, number?) -> number)
    overrides: compute-engine
seeAlso:
  - Erf
  - Erfc
references:
  - system: wikipedia
    identity: Error function
  - system: mathworld
    identity: InverseErf
names:
  dlmf: inverse error function
  wolfram: InverseErf
bindings:
  - origin: mapped
    form: sympy
    template: erfinv($1)
    arity: 1
    threadArg: 1
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: erfinv($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: erfinv($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: erf_inv($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: statrs 0.18.0
      on: 2026-10-16
---

- Inverse of [[Erf]]: $\operatorname{erf}(\operatorname{erfinv}(x)) = x$.
- $\operatorname{erfinv}(0) = 0$, and $\operatorname{erfinv}(x) \to \pm\infty$ as $x \to \pm 1$, the limits where Erf itself saturates.
- Computed by Newton's method on Erf itself, refining an initial approximation to full machine precision.
- Intrinsically ill-conditioned near $x = \pm1$: a tiny change in x there produces a large change in the result.
- compute-engine leaves a call outside $[-1, 1]$ unevaluated rather than erroring or returning NaN.
