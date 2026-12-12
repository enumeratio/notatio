---
name: RiemannSiegelTheta
domain: Special functions
signature: RiemannSiegelTheta(t)
summary: The Riemann–Siegel theta function $\vartheta(t) = \operatorname{Im}\ln\Gamma(\tfrac14 + \tfrac{it}{2}) - \tfrac{t}{2}\ln\pi$, for real $t$. Provided by `@notatio/analytic`.
signatures:
  - call: RiemannSiegelTheta(t)
    description: the Riemann–Siegel theta function $\vartheta(t)$.
    library: "@notatio/analytic"
    type: (broadcastable<number>) -> number
primitive: numeric
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/riemann-siegel.ts
    note: built directly on the LogGamma kernel; no new zeta or gamma evaluation of its own.
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: RiemannSiegelTheta[t]; mpmath.siegeltheta(t).
  - origin: mapped
    form: mpmath
    template: siegeltheta($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: 1.3.0
      on: 2026-10-15
seeAlso:
  - RiemannSiegelZ
  - Zeta
  - LogGamma
names:
  wolframIdentity: true
---

- Reuses the existing log-gamma continuation ([[LogGamma]]) rather than deriving one — $\vartheta$ is just its imaginary part on the $\operatorname{Re} = \tfrac14$ line, minus the linear term.
- Real $t$ only; a complex argument stays symbolic. $\vartheta(0) = 0$ exactly (no `N()` needed) since $\ln\Gamma(\tfrac14)$ is real.
- Numeric otherwise: `N()`, or an inexact $t$, is required to reduce.
