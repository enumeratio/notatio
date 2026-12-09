---
name: MersennePrimeExponent
domain: Number theory
signature: MersennePrimeExponent(n)
summary: The exponent $p$ of the $n$th Mersenne prime $2^p-1$.
signatures:
  - call: MersennePrimeExponent(n)
    description: the $n$th known Mersenne prime's exponent
    library: enumeratio-number-theory
    type: (broadcastable<integer>) -> integer
seeAlso:
  - PerfectNumber
  - IsPrime
names:
  wolframIdentity: true
---

- From a fixed table of the first 20 known Mersenne prime exponents, proven complete this far since the 1950s — well short of GIMPS's ongoing search. Past the table the call stays unevaluated rather than searching.
- Feeds [[PerfectNumber]]: the $n$th even perfect number is $2^{p-1}(2^p-1)$.
