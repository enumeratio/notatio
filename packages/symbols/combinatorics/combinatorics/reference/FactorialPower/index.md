---
name: FactorialPower
domain: Collections
signature: FactorialPower(x, n)
summary: The falling factorial x(x-1)…(x-n+1), n factors, for a concrete-number x.
signatures:
  - call: FactorialPower(x, n)
    description: x(x-1)(x-2)…(x-n+1)
    library: enumeratio-combinatorics
    type: (broadcastable<number>, broadcastable<number>, broadcastable<number>?) -> number
  - call: FactorialPower(x, n, h)
    description: x(x-h)(x-2h)…(x-(n-1)h), stepping by h instead of 1
    library: enumeratio-combinatorics
names:
  wolframIdentity: true
---

- A negative integer n inverts the product -- FactorialPower(x, -m, h) = 1 / ((x+h)(x+2h)…(x+mh)).
- A non-integer n (step h = 1 only) generalizes via Gamma(x+1)/Gamma(x-n+1).
- A symbolic x is left unevaluated -- Wolfram itself only opens the product via FunctionExpand, not by default.
