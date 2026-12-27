---
name: QPochhammer
domain: Special functions
signature: QPochhammer(a, q, n)
summary: The q-Pochhammer symbol $(a; q)_n = \prod_{k=0}^{n-1} (1 - a q^k)$, for a nonnegative integer $n$ or $n = \infty$. Provided by `@notatio/analytic`.
signatures:
  - call: QPochhammer(a, q, n)
    description: the q-Pochhammer symbol $(a; q)_n$.
    library: "@notatio/analytic"
    type: (broadcastable<complex>, broadcastable<complex>, broadcastable<infinity | integer>) -> number
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/q-series.ts
    note: "finite n: exact boxed Multiply/Subtract/Power, evaluated in place. Infinite n: a capped product until |q^k| underflows."
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: QPochhammer[a, q, n]; mpmath.qp(a, q, n).
  - origin: mapped
    form: sage
    template: enumeratio_q_pochhammer($1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: "10.9"
      on: 2026-10-16
seeAlso:
  - QFactorial
  - QBinomial
names:
  wolframIdentity: true
---

- Finite $n \ge 0$ builds the product from exact boxed arithmetic — an exact rational $a$ or $q$ stays exact, and $n = 0$ gives the empty product, 1, even for symbolic $a$ and $q$.
- $n = \infty$ is Euler's infinite product, numeric-only and only where it converges ($|q| < 1$); it stays symbolic for exact operands (use `N()`) and for $|q| \ge 1$.
- Negative or symbolic $n$ is not implemented and stays symbolic — Wolfram's extension to negative $n$ via $(a;q)_{-n} = 1/\prod_{k=1}^n(1 - a q^{-k})$ is not carried here.
