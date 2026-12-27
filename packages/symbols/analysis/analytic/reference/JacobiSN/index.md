---
name: JacobiSN
domain: Special functions
signature: JacobiSN(u, m)
summary: The Jacobi elliptic function $\operatorname{sn}(u,m)$, one of the three primary Jacobi elliptic functions, in Wolfram/mpmath's $m=k^2$ parameter convention.
signatures:
  - call: JacobiSN(u, m)
    description: the Jacobi elliptic sine, argument u, parameter m.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - JacobiCN
  - JacobiDN
  - JacobiAmplitude
  - EllipticK
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mpmath
    template: ellipfun('sn', $1, m=$2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    note: m is the parameter, as in Wolfram; mpmath's ellipfun also takes the nome q or the modulus k.
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: jacobi_sn($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_jacobi(:sn, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- $m = k^2$, the same convention [[EllipticK]] / [[EllipticF]] use — not the elliptic modulus k itself.
- Numeric evaluation is the descending Landen/arithmetic-geometric-mean method (Abramowitz & Stegun 16.4) for real u, real m between 0 and 1, extended to m outside that range by the reciprocal-modulus (m > 1) and imaginary-modulus (m < 0) transformations, and to complex u via DLMF 22.8's real addition formulas (real-u/real-(1−m) evaluations combined algebraically — verified against mpmath to ~1e-13 relative across all four quadrants, large Im(u), and close to sn's poles).
- A genuinely complex m stays unevaluated — neither the AGM recursion nor either parameter transform has been verified there.
- Exact at u = 0 (sn = 0, for any m), m = 0 (sn = [[Sin]](u)), m = 1 (sn = [[Tanh]](u)), and the quarter period u = [[EllipticK]](m) (sn = 1).
- $\operatorname{sn}^2(u,m) + \operatorname{cn}^2(u,m) = 1$ and $\operatorname{dn}^2(u,m) + m\operatorname{sn}^2(u,m) = 1$, checked at complex u as part of this head's tests.
- Numeric only — a symbolic argument (outside the exact table above) stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
- `N(x, d)` past a double's digits runs the same AGM in BigDecimal for real $u$ and $0 < m < 1$; complex $u$ and other $m$ stay unevaluated there rather than print a double's digits as more.
- Derivatives of every order in $u$ and in $m$ are closed forms in sn, cn, dn and the Jacobi epsilon $\mathcal{E}(u,m)=Z(u,m)+u\,E(m)/K(m)$ (DLMF 22.13): `D`, `Series` in $u$ at $0$ or at a symbolic point, and `Series` in $m$ at $m=0$ all give concrete coefficients. The $m$-derivatives evaluate numerically for real $u$ and $m$ between 0 and 1.
