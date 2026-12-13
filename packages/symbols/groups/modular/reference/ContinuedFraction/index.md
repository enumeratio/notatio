---
name: ContinuedFraction
domain: The modular group
signature: ContinuedFraction(x)
summary: The regular continued fraction $[a_0; a_1, a_2, \dots]$ of $p/q$. Its partial quotients are the run lengths of the rational's Stern–Brocot path, and the $T$-exponents of its matrix — one object under three names.
signatures:
  - call: ContinuedFraction(x)
    description: the partial quotients of a rational — compute-engine's own head
  - call: ContinuedFraction(x)
    description: for a quadratic irrational, the exact eventually-periodic expansion $[a_0, \overline{a_1,\dots,a_k}]$, the period written as a nested list
    library: enumeratio-modular
    type: "(x: broadcastable<real>, count: integer?) -> list<integer | list<integer>>"
    overrides: compute-engine
  - call: ContinuedFraction(x, n)
    description: the first $n$ terms — exact for a quadratic irrational, certified-precision otherwise (compute-engine's own signature, extended)
  - call: FromContinuedFraction(list)
    description: back to the rational — compute-engine's own
  - call: FromContinuedFraction([a0, [period]])
    description: back to the quadratic irrational, from its periodic-tail shape
    library: enumeratio-modular
  - call: SternBrocotPath(p, q)
    description: the same data as a word in $L$ and $R$
    library: enumeratio-modular
  - call: FareySequence(n)
    description: every reduced $p/q$ in $[0,1]$ with $q \le n$, in order
    library: enumeratio-modular
  - call: ContinuedFraction(x)
    description: The regular continued fraction $[a_0; a_1, a_2, \dots]$ of $p/q$. Its partial quotients are the run lengths of the rational's Stern–Brocot path, and the $T$-exponents of its matrix — one object under three names.
    library: enumeratio-number-theory
    type: "((list<integer>) -> continued_fraction) & ((x: broadcastable<real>, count: integer?) -> list<integer | list<integer>>)"
    overrides: enumeratio-modular
seeAlso:
  - ModularWord
  - IntegerDigits
  - Convergents
references:
  - system: wikipedia
    identity: Continued fraction
  - system: mathworld
    identity: ContinuedFraction
  - system: rosettacode
    identity: Continued fraction
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: wolfram
    template: ContinuedFraction[$1]
    arity: 1
    note: Sage's continued_fraction returns a ContinuedFraction object (str() is '[3; 7, 16]'); list(...) gives the plain quotients, like the SymPy row.
  - origin: mapped
    form: sympy
    template: list(continued_fraction($1))
    arity: 1
    note: Sage's continued_fraction returns a ContinuedFraction object (str() is '[3; 7, 16]'); list(...) gives the plain quotients, like the SymPy row.
  - origin: mapped
    form: sage
    template: list(continued_fraction($1))
    arity: 1
    note: Sage's continued_fraction returns a ContinuedFraction object (str() is '[3; 7, 16]'); list(...) gives the plain quotients, like the SymPy row.
  - origin: mapped
    form: sympy
    template: "[t for _, t in zip(range($2), continued_fraction_iterator($1))]"
    arity: 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: "The first n terms of the expansion, as ours is (an irrational's is not folded into a periodic tail, which the one-argument form does). Exact arguments only: continued_fraction_iterator(3.245) expands the binary double, where ours reads a float as the rational it prints."
catalogCarrier: true
---

- `ContinuedFraction` and `FromContinuedFraction` are compute-engine's heads, extended in place rather than redeclared — pass the RATIONAL, not a numerator and denominator, since the two-argument form means "the first $n$ terms"
- For a quadratic irrational $(a+b\sqrt d)/c$, the one-argument form runs the exact PQa algorithm over bigints and returns the eventually-periodic expansion; the two-argument form truncates it. Anything else irrational — $\pi$, $e$, a cube root, a sum of surds, the named `GoldenRatio` — goes through a BigDecimal extraction certified by agreement across two working precisions, so it isn't limited to double precision
- The expansion is made unique by never ending in $1$: $[\ldots, k, 1]$ is rewritten $[\ldots, k+1]$
- The path is $R^{a_0}L^{a_1}R^{a_2}\cdots$ with the LAST exponent one short — the final step is the arrival, not a turn
- Consecutive Farey fractions satisfy $ps - qr = -1$, which is a determinant, which is a group element
- The Fibonacci fractions alternate $RLRL\dots$, the sense in which $\varphi$ is the most irrational number
