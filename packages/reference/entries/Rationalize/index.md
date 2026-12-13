---
name: Rationalize
domain: Arithmetic
signature: Rationalize(x, tolerance?)
summary: Finds a simple rational number near x.
signatures:
  - call: Rationalize(x)
    description: the simplest rational within about one machine epsilon of x.
  - call: Rationalize(x, tolerance)
    description: the simplest rational within the given tolerance of x.
  - call: Rationalize(x, tolerance?)
    description: Finds a simple rational number near x.
    library: enumeratio-analytic
    type: "((value, number?) -> value) & ((x: broadcastable<real>, tolerance: real<0..>?) -> rational)"
    overrides: compute-engine
  - call: Rationalize(x, tolerance?)
    description: Finds a simple rational number near x.
    library: enumeratio-combinatorics
    type: (value, number?) -> value
    overrides: enumeratio-analytic
seeAlso:
  - Round
names:
  wolframIdentity: true
---

- Finds a simple rational number near x.
- With one argument, it finds the simplest fraction within about one machine epsilon of x's current value; a second argument sets an explicit tolerance instead.
- An already-exact rational (or integer) is returned unchanged.
- Builds the approximation via continued fractions, the same technique behind classic approximations like $\pi \approx 355/113$.
