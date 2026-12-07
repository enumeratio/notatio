---
name: PerfectNumber
domain: Number theory
signature: PerfectNumber(n)
summary: The $n$th perfect number.
signatures:
  - call: PerfectNumber(n)
    description: $2^{p-1}(2^p-1)$ for the $n$th known Mersenne prime exponent $p$
    library: enumeratio-number-theory
    type: (broadcastable<integer>) -> integer
seeAlso:
  - MersennePrimeExponent
  - IsPerfect
names:
  wolframIdentity: true
---

- Every even perfect number has this form (Euclid–Euler); whether an odd one exists is open. From the same table as [[MersennePrimeExponent]], so it stays unevaluated past it.
