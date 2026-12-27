---
name: JacobiDN
domain: Special functions
signature: JacobiDN(u, m)
summary: The Jacobi elliptic function $\operatorname{dn}(u,m)$, one of the three primary Jacobi elliptic functions, in Wolfram/mpmath's $m=k^2$ parameter convention.
signatures:
  - call: JacobiDN(u, m)
    description: the Jacobi elliptic delta amplitude, argument u, parameter m.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - JacobiSN
  - JacobiCN
  - JacobiAmplitude
  - EllipticK
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mpmath
    template: ellipfun('dn', $1, m=$2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: jacobi_dn($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_jacobi(:dn, $1, $2)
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
- Numeric evaluation shares [[JacobiSN]]'s descending Landen/arithmetic-geometric-mean kernel; for real u, dn comes from $\operatorname{dn}^2 = 1-m\operatorname{sn}^2$ (exact, no branch ambiguity there). For complex u, dn comes from DLMF 22.8's real addition formulas instead (real-u sn/cn/dn combined algebraically) — verified against mpmath to ~1e-13 relative across all four quadrants, large $\operatorname{Im}(u)$, and close to dn's own pole structure.
- A genuinely complex m stays unevaluated.
- Exact at u = 0 (dn = 1, for any m), m = 0 (dn = 1), m = 1 (dn = 1/[[Cosh]](u)), and the quarter period u = [[EllipticK]](m) (dn = $\sqrt{1-m}$).
- Numeric only — a symbolic argument (outside the exact table above) stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
- `N(x, d)` past a double's digits runs the same AGM in BigDecimal for real $u$ and $0 < m < 1$; complex $u$ and other $m$ stay unevaluated there rather than print a double's digits as more.
- Derivatives of every order in $u$ and in $m$ are closed forms in sn, cn, dn and the Jacobi epsilon $\mathcal{E}(u,m)=Z(u,m)+u\,E(m)/K(m)$ (DLMF 22.13): `D`, `Series` in $u$ at $0$ or at a symbolic point, and `Series` in $m$ at $m=0$ all give concrete coefficients. The $m$-derivatives evaluate numerically for real $u$ and $m$ between 0 and 1.
