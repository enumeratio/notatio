---
name: JacobiSD
domain: Special functions
signature: JacobiSD(u, m)
summary: The Jacobi elliptic function $\operatorname{sd}(u,m) = \operatorname{sn}(u,m)/\operatorname{dn}(u,m)$ (Glaisher's notation), in Wolfram/mpmath's $m=k^2$ convention.
signatures:
  - call: JacobiSD(u, m)
    description: the Jacobi elliptic function sd, argument u, parameter m.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - JacobiSN
  - JacobiDN
  - JacobiDS
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mpmath
    template: ellipfun('sd', $1, m=$2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: jacobi_sd($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_jacobi(:sd, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- $m = k^2$, the same convention [[EllipticK]] / [[EllipticF]] use.
- $\operatorname{sd}(u,m) = \operatorname{sn}(u,m)/\operatorname{dn}(u,m)$ — [[JacobiSN]] and [[JacobiDN]] share this head's numeric kernel and exact-value coverage (m outside [0,1] via the reciprocal- and imaginary-modulus transformations, complex u, a genuinely complex m declined).
- sd(0,m) = 0, for any m.
- Numeric only — a symbolic argument stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
- `N(x, d)` past a double's digits runs the same AGM in BigDecimal for real $u$ and $0 < m < 1$; complex $u$ and other $m$ stay unevaluated there rather than print a double's digits as more.
- Derivatives of every order in $u$ and in $m$ are closed forms in sn, cn, dn and the Jacobi epsilon $\mathcal{E}(u,m)=Z(u,m)+u\,E(m)/K(m)$ (DLMF 22.13): `D`, `Series` in $u$ at $0$ or at a symbolic point, and `Series` in $m$ at $m=0$ all give concrete coefficients. The $m$-derivatives evaluate numerically for real $u$ and $m$ between 0 and 1.
