---
name: ChebyshevU
domain: Special functions
signature: ChebyshevU(n, x)
summary: The Chebyshev polynomial of the second kind $U_n(x)$, defined by $U_n(\cos\theta)\sin\theta = \sin((n+1)\theta)$. Provided by `@notatio/analytic`.
plot:
  integer:
    - degree
signatures:
  - call: ChebyshevU(n, x)
    description: the degree-$n$ Chebyshev polynomial of the second kind at $x$, for an integer $n$.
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
    note: ChebyshevU[n, x]; mpmath.chebyu(n, x); sympy.chebyshevu(n, x).
  - origin: mapped
    form: sympy
    template: chebyshevu($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: enumeratio_chebyu($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: chebyshev_U($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_chebyshev_u($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
seeAlso:
  - ChebyshevT
  - LegendrePolynomial
  - Sin
references:
  - system: wikipedia
    identity: Chebyshev polynomials
  - system: mathworld
    identity: ChebyshevPolynomialoftheSecondKind
  - system: dlmf
    identity: "18.3"
names:
  wolframIdentity: true
---

- $U_0 = 1$, $U_1 = 2x$, and $U_{n+1} = 2x\,U_n - U_{n-1}$: the recurrence of [[ChebyshevT]] from a different start. The coefficients are integers and the leading one is $2^n$.
- $U_n(\cos\theta) = \dfrac{\sin((n+1)\theta)}{\sin\theta}$, so $U_n(1) = n + 1$ and $U_n(-1) = (-1)^n (n+1)$.
- With the first kind: $T_n = \tfrac12(U_n - U_{n-2})$, and $T_n(x)^2 - (x^2-1)\,U_{n-1}(x)^2 = 1$.
- A negative order folds as Wolfram does: $U_{-1} = 0$ and $U_{-n} = -U_{n-2}$ for $n \ge 2$.
- At an integer $n$ and a symbolic or exact $x$ the result is the expanded polynomial. At a floating-point or complex $x$ the recurrence runs directly on the number.
- A symbolic order stays unevaluated. The signature takes an integer order only; Wolfram continues $U_\nu$ to non-integer $\nu$, and that is not implemented here.
