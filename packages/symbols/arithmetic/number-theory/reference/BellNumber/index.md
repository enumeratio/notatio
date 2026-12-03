---
name: BellNumber
domain: Combinatorics
signature: BellNumber(n)
summary: The nth Bell number, counting the ways to partition a set of n elements.
signatures:
  - call: BellNumber(n)
    description: the nth Bell number $B_n$, the number of partitions of an n-element set.
  - call: BellNumber(n, x)
    description: the Bell (Touchard) polynomial $B_n(x) = \sum_k S(n,k)\,x^k$, exact for a nonnegative integer n.
    library: enumeratio-number-theory
    type: "((integer, any?) -> any) & ((n: integer, x: number?) -> number)"
    overrides: compute-engine
seeAlso:
  - StirlingS1
references:
  - system: wikipedia
    identity: Bell number
  - system: mathworld
    identity: BellNumber
  - system: oeis
    identity: A000110
names:
  wolfram: BellB
bindings:
  - origin: mapped
    form: wolfram
    template: BellB[$1]
    arity: 1
    threadArg: 1
    note: Wolfram spells it BellB. Julia's bare bell(::Int) tries to fit an arbitrary-precision result into an Int64 past n≈25; ZZ keeps it exact.
  - origin: mapped
    form: sympy
    template: bell($1)
    arity: 1
    threadArg: 1
    note: Wolfram spells it BellB. Julia's bare bell(::Int) tries to fit an arbitrary-precision result into an Int64 past n≈25; ZZ keeps it exact.
  - origin: mapped
    form: sage
    template: bell_number($1)
    arity: 1
    threadArg: 1
    note: Wolfram spells it BellB. Julia's bare bell(::Int) tries to fit an arbitrary-precision result into an Int64 past n≈25; ZZ keeps it exact.
  - origin: mapped
    form: oscar
    template: bell($1)
    arity: 1
    threadArg: 1
    note: Wolfram spells it BellB. Julia's bare bell(::Int) tries to fit an arbitrary-precision result into an Int64 past n≈25; ZZ keeps it exact.
  - origin: mapped
    form: julia
    template: bell(ZZ($1))
    arity: 1
    threadArg: 1
    note: Wolfram spells it BellB. Julia's bare bell(::Int) tries to fit an arbitrary-precision result into an Int64 past n≈25; ZZ keeps it exact.
  - origin: mapped
    form: mathlib4
    template: (Nat.bell $1)
    arity: 1
    note: Nat.bell counts the partitions of an n-element set, B(0) = 1; natural n only.
catalog:
  - system: oeis
    identity: A000110
    url: https://oeis.org/A000110
  - system: wolfram
    identity: BellB
    url: https://reference.wolfram.com/language/ref/BellB.html
---

- Recurrence $B_{n+1} = \sum_{k=0}^{n} \binom{n}{k}\, B_k$, built from [[Binomial]] and the lower Bell numbers.
- Generating function $\sum_{n} B_n \frac{t^n}{n!} = e^{e^t - 1}$.
- Equals the sum of Stirling numbers of the second kind over all block counts, $B_n = \sum_{k=0}^{n} S(n, k)$.
- Also arise as the nth moment of a Poisson distribution with mean 1.
- compute-engine requires a nonnegative integer argument; a negative n is left unevaluated.
- The two-argument form $B_n(x)$ is the Bell (Touchard) polynomial; $B_n(1) = B_n$.
