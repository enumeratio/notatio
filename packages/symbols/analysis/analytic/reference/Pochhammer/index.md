---
name: Pochhammer
domain: Combinatorics
signature: Pochhammer(a, n)
summary: The rising factorial (a)_n = a(a+1)(a+2)…(a+n−1).
signatures:
  - call: Pochhammer(a, n)
    description: the rising factorial $(a)_n$.
  - call: Pochhammer(a, n)
    description: The rising factorial (a)_n = a(a+1)(a+2)…(a+n−1).
    library: enumeratio-number-theory
    type: "(x: complex | infinity, n: complex | infinity) -> number"
    overrides: compute-engine
seeAlso:
  - Factorial
  - Binomial
references:
  - system: wikipedia
    identity: Falling and rising factorials
  - system: mathworld
    identity: PochhammerSymbol
  - system: dlmf
    identity: "5.2"
names:
  fungrim: RisingFactorial
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sympy
    template: rf($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: rf($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: rising_factorial($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_ball(_rising, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: mathlib4
    template: (Nat.ascFactorial $1 $2)
    arity: 2
    note: Nat.ascFactorial n k = n(n+1)...(n+k-1) since Mathlib's 2024 redefinition; natural arguments only, so a rational, real or negative argument fails to typecheck.
---

- Closed form via the Gamma function: $(a)_n = \frac{\Gamma(a+n)}{\Gamma(a)}$.
- $(1)_n = n!$, since the rising factorial from 1 just counts up to n.
- Negative order gives the falling reciprocal: $(a)_{-n} = \frac{1}{(a-1)(a-2)\cdots(a-n)}$.
- Dividing by $k!$ counts multisets: $\binom{n+k-1}{k} = \frac{(n)_k}{k!}$.
- If a is a non-positive integer with $|a| < n$, the product picks up a zero factor and vanishes.
- A building block of hypergeometric series, where it appears in both numerator and denominator terms.
