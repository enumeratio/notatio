---
name: IsMersennePrimeExponent
domain: Collections
signature: IsMersennePrimeExponent(p)
summary: Tests whether 2^p - 1 is prime, by the Lucas-Lehmer test.
signatures:
  - call: IsMersennePrimeExponent(p)
    description: True if p is prime and 2^p - 1 passes Lucas-Lehmer, False if p is not prime or fails it
    library: enumeratio-combinatorics
    type: (broadcastable<integer>) -> boolean
seeAlso:
  - MersennePrimeExponent
  - IsPrime
names:
  wolfram: MersennePrimeExponentQ
---

- Runs Lucas-Lehmer directly (s0 = 4, s(i+1) = s(i)^2 - 2 mod 2^p - 1, prime iff s(p-2) = 0) rather than a table lookup -- exact, not a probable-prime test.
- Capped at p <= 4423 (the 20th known Mersenne prime exponent, same bound number-theory's own MersennePrimeExponent table is complete to) -- past that, whether 2^p - 1 is prime is GIMPS-scale search, so the call stays unevaluated rather than running an arbitrarily expensive test.
- A non-prime p (or p < 2) answers False outright, without running Lucas-Lehmer -- a composite exponent's Mersenne number always has a proper factor.
