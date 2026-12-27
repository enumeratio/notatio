---
name: Hypergeometric1F1Regularized
domain: Special functions
signature: Hypergeometric1F1Regularized(a, b, z)
summary: The regularized Kummer confluent hypergeometric function ${}_1F_1(a,b;z) / \Gamma(b)$ — entire in $b$ and $z$. Provided by `@notatio/analytic`.
signatures:
  - call: Hypergeometric1F1Regularized(a, b, z)
    description: ${}_1F_1(a,b;z) / \Gamma(b)$.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>, broadcastable<number>) -> number
primitive: numeric
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/hypergeometric.ts
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: Hypergeometric1F1Regularized[a,b,z]; mpmath's own regularized series (rgamma per term).
  - origin: mapped
    form: mpmath
    template: enumeratio_hyperreg([$1], [$2], $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: julia
    template: enumeratio_ball(hypergeometric_1f1_regularized, $1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: sympy
    template: N(hyper([$1], [$2], $3) / gamma($2))
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: 1.14.0
      on: 2026-10-21
    note: SymPy has no regularized hypergeometric, so this divides by Γ(b); at a pole of Γ(b) (b a non-positive integer) the quotient is not the limit that ours is.
seeAlso:
  - Hypergeometric2F1Regularized
  - HypergeometricU
names:
  wolframIdentity: true
---

- compute-engine declares `Hypergeometric1F1` itself (real and complex $z$) but not this regularized form. Computed by the same $1/\Gamma$-per-term series as [[Hypergeometric0F1Regularized]], so it stays finite at $b$ a nonpositive integer rather than dividing by `Gamma(b)`'s pole there.
- Entire in $z$ ($p = q$ for this series), so never declines on $z$.
- `N(x, d)` past a double's digits runs a BigDecimal series for real arguments, to $d$ digits; a complex argument stays unevaluated there rather than print a double's digits as if they were $d$.
