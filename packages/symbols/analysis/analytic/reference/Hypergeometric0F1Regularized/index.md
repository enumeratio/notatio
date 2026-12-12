---
name: Hypergeometric0F1Regularized
domain: Special functions
signature: Hypergeometric0F1Regularized(b, z)
summary: The regularized confluent hypergeometric limit function ${}_0F_1(b; z) / \Gamma(b)$ — entire in both $b$ and $z$, unlike [[Hypergeometric0F1]] itself. Provided by `@notatio/analytic`.
signatures:
  - call: Hypergeometric0F1Regularized(b, z)
    description: ${}_0F_1(b; z) / \Gamma(b)$.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>) -> number
primitive: numeric
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/hypergeometric.ts
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: Hypergeometric0F1Regularized[b,z]; mpmath's own regularized series (rgamma per term).
  - origin: mapped
    form: mpmath
    template: enumeratio_hyperreg([], [$1], $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    note: Regularized by the limit at a pole of Γ(b), through hypercomb.
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sympy
    template: N(hyper([], [$1], $2) / gamma($1))
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-21
    note: SymPy has no regularized hypergeometric, so this divides by Γ(b); at a pole of Γ(b) (b a non-positive integer) the quotient is not the limit that ours is.
seeAlso:
  - Hypergeometric0F1
  - BesselJ
names:
  wolframIdentity: true
---

- Computed by its own series $\sum_{k\ge0} z^k / (\Gamma(b+k)\,k!)$ rather than dividing `Hypergeometric0F1` by `Gamma(b)`: at $b$ a nonpositive integer, `Gamma(b)` is itself a pole, and $1/\Gamma$ is taken directly (zero there, by the standard convention) so the sum stays finite exactly where the naive division would not.
- Entire in $z$ too ($p \le q$ for this series), so — unlike [[Hypergeometric2F1Regularized]] — never declines on $z$.
- `N(x, d)` past a double's digits runs a BigDecimal series for real arguments, to $d$ digits; a complex argument stays unevaluated there rather than print a double's digits as if they were $d$.
