---
name: JacobiND
domain: Special functions
signature: JacobiND(u, m)
summary: The Jacobi elliptic function $\operatorname{nd}(u,m) = 1/\operatorname{dn}(u,m)$ (Glaisher's notation), in Wolfram/mpmath's $m=k^2$ convention.
signatures:
  - call: JacobiND(u, m)
    description: the Jacobi elliptic function nd, argument u, parameter m.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - JacobiDN
  - JacobiDC
  - JacobiDS
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mpmath
    template: ellipfun('nd', $1, m=$2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: jacobi_nd($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_jacobi(:nd, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: sympy
    counterpart: false
    arity: 2
    checked:
      version: 1.14.0
      on: 2026-10-21
    note: "SymPy has no Jacobi elliptic functions: `sympy.jacobi` is the Jacobi polynomial P_n^(a,b), not sn/cn/dn, and there is no `ellipfun` (mpmath, Sage and Nemo carry them)."
---

- $m = k^2$, the same convention [[EllipticK]] / [[EllipticF]] use.
- $\operatorname{nd}(u,m) = 1/\operatorname{dn}(u,m)$ — [[JacobiDN]] shares this head's numeric kernel and exact-value coverage (m outside [0,1] via the reciprocal- and imaginary-modulus transformations, complex u, a genuinely complex m declined).
- nd(0,m) = 1, for any m; nd(u,0) = 1, for any u (dn ≡ 1 at m = 0).
- Numeric only — a symbolic argument stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
- `N(x, d)` past a double's digits runs the same AGM in BigDecimal for real $u$ and $0 < m < 1$; complex $u$ and other $m$ stay unevaluated there rather than print a double's digits as more.
- Derivatives of every order in $u$ and in $m$ are closed forms in sn, cn, dn and the Jacobi epsilon $\mathcal{E}(u,m)=Z(u,m)+u\,E(m)/K(m)$ (DLMF 22.13): `D`, `Series` in $u$ at $0$ or at a symbolic point, and `Series` in $m$ at $m=0$ all give concrete coefficients. The $m$-derivatives evaluate numerically for real $u$ and $m$ between 0 and 1.
