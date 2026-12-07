---
name: IsCoprime
domain: Number theory
signature: IsCoprime(a, b, …)
summary: Tests whether the arguments are pairwise relatively prime.
signatures:
  - call: IsCoprime(a, b, …)
    description: true when every pair of arguments is coprime
    library: enumeratio-number-theory
    type: (broadcastable<number>+) -> boolean
seeAlso:
  - GCD
  - IsPrime
names:
  wolfram: CoprimeQ
bindings:
  - origin: mapped
    form: sympy
    template: (igcd($1, $2) == 1)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: sage
    template: "enumeratio_broadcast(lambda _a, _b: _enumeratio_gcd(_a, _b) == 1, $1, $2)"
    arity: 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: (gcd(ZZ($1), ZZ($2)) == 1)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: is_coprime($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: num-integer 0.1.47
      on: 2026-10-16
  - origin: mapped
    form: mathlib4
    template: (decide (Int.gcd $1 $2 = 1))
    arity: 2
    note: Int.gcd a b = 1, defined on every integer pair (gcd 0 0 = 0, so (0, 0) is not coprime); binary only.
---

- Pairwise, not collectively: $\gcd$ of the whole set being 1 is not enough — every pair must itself be coprime.
- Extends to Gaussian integers, over the same [[GCD]] this widens.
- Wolfram's `CoprimeQ`.
