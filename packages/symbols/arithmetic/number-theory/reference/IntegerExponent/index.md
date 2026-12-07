---
name: IntegerExponent
domain: Number theory
signature: IntegerExponent(n, b?)
summary: The largest $k$ with $b^k \mid n$ — the $b$-adic valuation of $n$ as an integer.
signatures:
  - call: IntegerExponent(n, b)
    description: the multiplicity of $b$ in $n$
    library: enumeratio-number-theory
    type: (broadcastable<number>, broadcastable<number>?) -> integer | number
  - call: IntegerExponent(n)
    description: base 10
    library: enumeratio-number-theory
seeAlso:
  - AdicValuation
  - FactorInteger
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: wolfram
    template: IntegerExponent[$1, $2]
    arity: 2
  - origin: mapped
    form: sympy
    template: multiplicity($2, $1)
    arity: 2
  - origin: mapped
    form: sage
    template: Integer($1).valuation(10)
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sage
    template: enumeratio_valuation($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: valuation(ZZ($1), ZZ($2))
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- Integers only: a rational's $p$-adic valuation is [[AdicValuation]]'s, over [[AdicNumeral]].
- $n = 0$ has every power of $b$ as a divisor, so `IntegerExponent(0, b)` is `PositiveInfinity`.
- $b$ need not be prime — `IntegerExponent(n, 6)` is the largest $k$ with $6^k \mid n$, not the 2-adic or 3-adic valuation.
