---
name: NextPrime
domain: Number theory
signature: NextPrime(n, k?)
summary: The next prime strictly greater than n, or the kth prime after n.
signatures:
  - call: NextPrime(n)
    description: smallest prime strictly greater than $n$.
  - call: NextPrime(n, k)
    description: the $k$th prime after $n$; negative $k$ walks backward.
  - call: NextPrime(n, k?)
    description: The next prime strictly greater than n, or the kth prime after n.
    library: enumeratio-number-theory
    type: "((n: real, k: integer?) -> integer) & ((number, number?) -> integer)"
    overrides: compute-engine
seeAlso:
  - NthPrime
  - PrimePi
references:
  - system: wikipedia
    identity: Prime number
  - system: mathworld
    identity: NextPrime
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sympy
    template: nextprime($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: nextprime(n) is the least prime above n.
  - origin: mapped
    form: sympy
    template: nextprime($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: nextprime(n, i) is the i-th prime above n; i must be positive, where ours takes a negative step to the primes below.
  - origin: mapped
    form: sage
    template: enumeratio_next_prime($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: next_prime(ZZ($1))
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: next_prime($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: primal 0.3.3
      on: 2026-10-16
---

- NextPrime(n) is the $(m+1)$th prime, where $m$ is the count of primes $\le n$.
- NextPrime(n, k) generalizes to the $(m+k)$th prime, so a negative $k$ steps backward to a prime below $n$.
- n need not be prime or even an integer; compute-engine simply finds the next prime above it.
- Threads element-wise over a list, as Wolfram's Listable heads do.
