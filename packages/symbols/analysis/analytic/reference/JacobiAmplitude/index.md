---
name: JacobiAmplitude
domain: Special functions
signature: JacobiAmplitude(u, m)
summary: The Jacobi amplitude $\operatorname{am}(u,m)$ — the angle $\varphi$ inverting $u = F(\varphi,m)$ ([[EllipticF]]) — in Wolfram/mpmath's $m=k^2$ convention.
signatures:
  - call: JacobiAmplitude(u, m)
    description: the Jacobi amplitude, argument u, parameter m.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
seeAlso:
  - JacobiSN
  - JacobiCN
  - JacobiZN
  - EllipticF
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sage
    template: jacobi_am($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
---

- $m = k^2$, the same convention [[EllipticK]] / [[EllipticF]] use.
- $\operatorname{sn}(u,m) = \sin(\operatorname{am}(u,m))$, $\operatorname{cn}(u,m) = \cos(\operatorname{am}(u,m))$ — the amplitude is what the descending Landen/AGM recursion behind [[JacobiSN]]/[[JacobiCN]]/[[JacobiDN]] computes directly (Abramowitz & Stegun 16.4), continuously (not just modulo $\pi$, unlike reconstructing it from $\arcsin$ of sn alone).
- Real m between 0 and 1 only — unlike the pq family, no parameter transform for m outside [0,1] has been verified for the amplitude itself, so this head declines there.
- am(0,m) = 0, for any m in range; am(u,0) = u, for any u.
- Numeric only — a symbolic argument (outside the exact table above) stays unevaluated; a floating-point argument (or `N()`) evaluates directly.
- Derivatives of every order in $u$ and in $m$ are closed forms in sn, cn, dn and the Jacobi epsilon $\mathcal{E}(u,m)=Z(u,m)+u\,E(m)/K(m)$ (DLMF 22.13): `D`, `Series` in $u$ at $0$ or at a symbolic point, and `Series` in $m$ at $m=0$ all give concrete coefficients. The $m$-derivatives evaluate numerically for real $u$ and $m$ between 0 and 1.
