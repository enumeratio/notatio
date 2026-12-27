---
name: NorlundB
domain: Special functions
signature: NorlundB(n, a)
summary: The Nörlund polynomial $B_n^{(a)}$, from the generating function $(t/(e^t-1))^a$. At $a=1$ it is the ordinary Bernoulli number; in general, an exact polynomial in $a$ with bigint-rational coefficients, from a power-series log/exp of the Bernoulli EGF.
signatures:
  - call: NorlundB(n, a)
    description: $B_n^{(a)}$, exact.
    library: "@notatio/analytic"
    type: (broadcastable<integer>, broadcastable<number>) -> number
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/norlund.ts
seeAlso:
  - BernoulliB
names:
  wolframIdentity: true
---

- Computed by logging the EGF $t/(e^t-1) = \sum B_k t^k/k!$ into a power series $g(t)$ (the standard power-series-logarithm recurrence), then exponentiating $a \cdot g(t)$ back — a genuine polynomial identity in $a$, since each convolution step contributes one more factor of $a$. Every step is exact bigint-rational arithmetic; no float is involved until $a$ itself is one.
- At a symbolic $a$, returns the polynomial as a MathJSON expression in $a$; at a concrete rational $a$, an exact rational number; at a float $a$, a float.
- Checked directly against Wolfram's own `NorlundB` at several $(n, a)$ pairs, including $n = 6, a = 4$ ($221/42$).
