---
name: Surd
domain: Collections
signature: Surd(x, n)
summary: The real nth root of a real x, staying real for a negative x when n is odd.
signatures:
  - call: Surd(x, n)
    description: the real nth root of x
    library: enumeratio-combinatorics
    type: (broadcastable<number>, broadcastable<number>) -> number
names:
  wolframIdentity: true
---

- Differs from x^(1/n): that gives a complex principal root for a negative x, where Surd stays on the real line whenever a real root exists.
- An even n with a negative x has no real root and is left unevaluated.
