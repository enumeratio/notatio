---
name: JacobiCN
domain: Special functions
signature: JacobiCN(u, m)
summary: The Jacobi elliptic function $\operatorname{cn}(u,m)$, one of the three primary Jacobi elliptic functions, in Wolfram/mpmath's $m=k^2$ parameter convention.
signatures:
  - call: JacobiCN(u, m)
    description: the Jacobi elliptic cosine, argument u, parameter m.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - JacobiSN
  - JacobiDN
  - JacobiAmplitude
  - EllipticK
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mpmath
    template: ellipfun('cn', $1, m=$2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: jacobi_cn($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_jacobi(:cn, $1, $2)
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

- $m = k^2$, the same convention [[EllipticK]] / [[EllipticF]] use — not the elliptic modulus k itself.
- Numeric evaluation shares [[JacobiSN]]'s descending Landen/arithmetic-geometric-mean kernel (Abramowitz & Stegun 16.4); see there for the m-outside-[0,1] and complex-u coverage this rests on.
- A genuinely complex m stays unevaluated.
- Exact at u = 0 (cn = 1, for any m), m = 0 (cn = [[Cos]](u)), m = 1 (cn = 1/[[Cosh]](u)), and the quarter period u = [[EllipticK]](m) (cn = 0).
- Numeric only — a symbolic argument (outside the exact table above) stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
- `N(x, d)` past a double's digits runs the same AGM in BigDecimal for real $u$ and $0 < m < 1$; complex $u$ and other $m$ stay unevaluated there rather than print a double's digits as more.
- Derivatives of every order in $u$ and in $m$ are closed forms in sn, cn, dn and the Jacobi epsilon $\mathcal{E}(u,m)=Z(u,m)+u\,E(m)/K(m)$ (DLMF 22.13): `D`, `Series` in $u$ at $0$ or at a symbolic point, and `Series` in $m$ at $m=0$ all give concrete coefficients. The $m$-derivatives evaluate numerically for real $u$ and $m$ between 0 and 1.
