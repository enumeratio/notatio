---
name: LiouvilleLambda
domain: Number theory
signature: LiouvilleLambda(n)
summary: The Liouville function $\lambda(n)=(-1)^{\Omega(n)}$.
signatures:
  - call: LiouvilleLambda(n)
    description: $(-1)^{\Omega(n)}$
    library: enumeratio-number-theory
    type: (broadcastable<integer>) -> integer
seeAlso:
  - MoebiusMu
  - PrimeOmega
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sage
    template: (-1)^sum(e for _, e in factor($1))
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_liouville($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: sympy
    template: (-1)**primeomega($1)
    arity: 1
    threadArgOnly:
      - 1
    checked:
      version: 1.14.0
      on: 2026-10-28
  - origin: mapped
    form: mathlib4
    template: (ArithmeticFunction.liouville $1)
    arity: 1
    note: ArithmeticFunction.liouville, (-1)^Omega(n), with lambda(0) = 0 by definition; natural n only.
---

- Completely multiplicative: $\lambda(mn)=\lambda(m)\lambda(n)$ for every $m,n$, not just coprime ones — unlike [[MoebiusMu]].
- $\sum_{d\mid n}\lambda(d)$ is 1 when $n$ is a perfect square and 0 otherwise.
