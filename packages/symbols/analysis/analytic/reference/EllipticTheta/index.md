---
name: EllipticTheta
domain: Special functions
signature: EllipticTheta(a, u, q)
summary: The Jacobi theta function $\vartheta_a(u,q)$, $a=1,2,3,4$ (DLMF 20.2), Wolfram's nome convention $|q|<1$.
signatures:
  - call: EllipticTheta(a, u, q)
    description: the a-th Jacobi theta function (a = 1, 2, 3, or 4), argument u, nome q.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - EllipticThetaPrime
  - JacobiSN
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mpmath
    template: jtheta($1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    note: q is the nome, as in Wolfram.
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: julia
    template: enumeratio_theta($1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- $q$ is the nome, $|q| < 1$ — the same convention mpmath's `jtheta(a, u, q)` uses, not the "half-period ratio" $\tau$ some other references parameterize by.
- Direct q-series (DLMF 20.2.1-20.2.4), term-summed until three consecutive terms fall under $10^{-15}$ or 20000 terms are reached.
- Declines when $|q| \ge 1$ (the series does not converge there at all), or when $|q|$ is close enough to 1 that convergence isn't reached within that term cap — no modular (Jacobi imaginary) transform is implemented to extend the series further.
- $a$ must be a concrete integer 1, 2, 3, or 4; any other value (including a symbolic a) stays unevaluated.
- Verified against mpmath's `jtheta` and a Wolfram kernel at complex u, complex q, AND real negative q.
- Numeric only — a symbolic u or q stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
