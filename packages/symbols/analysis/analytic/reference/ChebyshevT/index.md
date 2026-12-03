---
name: ChebyshevT
domain: Special functions
signature: ChebyshevT(n, x)
summary: The Chebyshev polynomial of the first kind $T_n(x)$, defined by $T_n(\cos\theta) = \cos(n\theta)$. Provided by `@notatio/analytic`.
plot:
  integer:
    - degree
signatures:
  - call: ChebyshevT(n, x)
    description: the degree-$n$ Chebyshev polynomial of the first kind at $x$, for an integer $n$.
    library: "@notatio/analytic"
    type: "((degree: real, x: complex) -> number) & ((integer, number) -> number)"
    overrides: compute-engine
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/chebyshev.ts
  - origin: mapped
    form: wolfram / mpmath / sympy
    environment: external
    note: ChebyshevT[n, x]; mpmath.chebyt(n, x); sympy.chebyshevt(n, x).
  - origin: mapped
    form: sympy
    template: chebyshevt($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: enumeratio_chebyt($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: chebyshev_T($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_chebyshev_t($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
seeAlso:
  - ChebyshevU
  - LegendrePolynomial
  - Cos
references:
  - system: wikipedia
    identity: Chebyshev polynomials
  - system: mathworld
    identity: ChebyshevPolynomialoftheFirstKind
  - system: dlmf
    identity: "18.3"
names:
  wolframIdentity: true
---

- $T_0 = 1$, $T_1 = x$, and $T_{n+1} = 2x\,T_n - T_{n-1}$. The coefficients are integers and the leading one is $2^{n-1}$ for $n \ge 1$.
- $T_n(\cos\theta) = \cos(n\theta)$, so on $[-1, 1]$ the polynomial oscillates between $-1$ and $1$, and $T_n(1) = 1$, $T_n(-1) = (-1)^n$.
- Composition multiplies degrees: $T_m(T_n(x)) = T_{mn}(x)$. Parity follows the degree: $T_n(-x) = (-1)^n T_n(x)$.
- A negative order folds as Wolfram does: $T_{-n} = T_n$.
- At an integer $n$ and a symbolic or exact $x$ the result is the expanded polynomial. At a floating-point or complex $x$ the recurrence runs directly on the number.
- A symbolic order stays unevaluated. The signature takes an integer order only; Wolfram continues $T_\nu$ to non-integer $\nu$, and that is not implemented here.
