---
name: DirichletL
domain: Special functions
signature: DirichletL(k, j, s)
summary: The Dirichlet L-function $L(s, \chi) = \sum_{n\ge1} \chi(n)\,n^{-s}$ of the $j$-th character mod $k$ — the family that contains $\zeta$, $\eta$ and $\beta$, and the setting of Dirichlet's theorem on primes in arithmetic progressions.
signatures:
  - call: DirichletL(k, j, s)
    description: the L-function of [[DirichletCharacter]] $\chi_j \bmod k$.
    type: (integer, integer, number) -> number
  - call: DirichletL(k, j, s)
    description: widened past the native handler.
    library: enumeratio-analytic
    type: "(k: integer, j: integer, s: broadcastable<number>) -> number"
    overrides: compute-engine
    on:
      - Around
      - CenteredInterval
      - Interval
bindings:
  - origin: reference
    form: notatio
    environment: engine
    expr:
      [
        Multiply,
        [Sum, [Multiply, [DirichletCharacter, _k, _j, r], [HurwitzZeta, _s, [Divide, r, _k]]], [Triple, r, 1, _k]],
        [Power, _k, [Negate, _s]],
      ]
    note: The Hurwitz decomposition — the definition the kernel evaluates, away from s = 1.
  - origin: native
    form: typescript
    environment: engine
    source: packages/ce-patches/src/compute-engine/numerics/dirichlet-l.ts
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: DirichletL[k, j, s]; mpmath has dirichlet(s, chi) but takes the character as a period, with no indexing of its own.
seeAlso:
  - DirichletCharacter
  - DirichletBeta
  - DirichletEta
  - HurwitzZeta
  - Zeta
references:
  - system: wikipedia
    identity: Dirichlet L-function
  - system: mathworld
    identity: DirichletL-Series
  - system: dlmf
    identity: "25.15"
names:
  wolframIdentity: true
---

- $L(s, \chi_1 \bmod 1) = \zeta(s)$, and for the principal character mod $k$ the Euler factors at the primes dividing $k$ drop out: $L(s, \chi_1) = \zeta(s)\prod_{p \mid k}(1 - p^{-s})$ — so it inherits $\zeta$'s pole at $s = 1$. Every non-principal $L$ is entire.
- $L(s, \chi_2 \bmod 4) = \beta(s)$, the [[DirichletBeta]] function; $\eta(s)$ is not an L-function of this family (the alternating sign is not a character mod 2) but is $(1 - 2^{1-s})\zeta(s)$. See [[DirichletEta]].
- $L(1, \chi) \neq 0$ for every non-principal $\chi$ is the analytic heart of Dirichlet's theorem: each residue class coprime to $k$ contains infinitely many primes.
- Values at nonpositive integers are exact: $L(-n, \chi) = -k^n \sum_{r=1}^{k} \chi(r)\,B_{n+1}(r/k)/(n+1)$, an algebraic number in the character's roots of unity (generalized Bernoulli numbers). See [[BernoulliB]].
- Numerically, $L(s, \chi) = k^{-s}\sum_{r=1}^{k}\chi(r)\,\zeta(s, r/k)$ on the [[HurwitzZeta]] kernel, for complex $s$; near $s = 1$ the Hurwitz poles cancel against each other, so there the Laurent expansion in the generalized [[StieltjesGamma]] constants is summed instead.
