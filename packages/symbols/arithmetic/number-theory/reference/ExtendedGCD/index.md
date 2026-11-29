---
name: ExtendedGCD
domain: Number theory
signature: ExtendedGCD(a, b, …)
summary: The GCD of the arguments together with Bézout coefficients x₁, x₂, … such that a₁·x₁ + a₂·x₂ + … = GCD(a₁, a₂, …).
signatures:
  - call: ExtendedGCD(a, b)
    description: $\gcd(a,b)$ together with Bézout coefficients $x,y$ satisfying $ax+by=\gcd(a,b)$.
  - call: ExtendedGCD(a, b, c, …)
    description: $\gcd$ of any number of arguments, together with one Bézout coefficient per argument, folded pairwise from the two-argument case.
    library: enumeratio-number-theory
    type: ((number, number) -> tuple<number, tuple>) & ((number, number*) -> tuple<number, tuple>)
    overrides: compute-engine
seeAlso:
  - GCD
references:
  - system: wikipedia
    identity: Extended Euclidean algorithm
  - system: rosettacode
    identity: Modular inverse
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: oscar
    template: (t -> Any[t[1], [t[2], t[3]]])(gcdx(ZZ($1), ZZ($2)))
    arity: 2
  - origin: mapped
    form: wolfram
    template: ExtendedGCD[$1, $2]
    arity: 2
    checked:
      version: 15.0.0
      on: 2026-09-28
    note: Wolfram's ExtendedGCD returns {g, {s, t}}, the shape ours has. The Bezout coefficients are not unique, so an occasional case lands on another valid (s, t) pair than Wolfram's Euclid would pick; ours still satisfies s*a + t*b = g.
  - origin: mapped
    form: sympy
    template: "(lambda s, t, g: (g, (s, t)))(*gcdex($1, $2))"
    arity: 2
    threadArgOnly: 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: SymPy's gcdex returns (s, t, g); the template reorders it to (g, (s, t)), ours. The Bezout pair is whichever the Euclidean algorithm reaches, and its sign convention for a negative argument is SymPy's own.
  - origin: mapped
    form: sympy
    counterpart: false
    arity: 3
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: SymPy's gcdex takes two arguments and has no n-ary form; folding it pairwise would test our fold against itself, so the three-argument call is left unmapped.
  - origin: mapped
    form: sage
    template: "(lambda g, s, t: (g, (s, t)))(*xgcd($1, $2))"
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: (t -> Any[t[1], [t[2], t[3]]])(gcdx(ZZ($1), ZZ($2)))
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: extended_gcd($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    note: Bézout coefficients are the algorithm's choice among many, so a pair can differ from ours. The helper answers [g, [x, y]], as ours does.
    checked:
      version: num-integer 0.1.47
      on: 2026-10-16
  - origin: mapped
    form: mathlib4
    template: "((Int.gcd $1 $2 : ℤ), [Int.gcdA $1 $2, Int.gcdB $1 $2])"
    arity: 2
    note: Int.gcd with its Bezout coefficients Int.gcdA and Int.gcdB, as the pair (g, [s, t]); the pair is whichever the Euclidean algorithm reaches, which need not be the one ours picks.
---

- Implements the extended Euclidean algorithm, the standard way to compute modular inverses. See [[PowerMod]].
- The coefficients are not unique; the algorithm returns one particular solution, by folding the two-argument case pairwise across the arguments left to right.
- The answer is nested, as in Wolfram: the gcd, then the tuple of coefficients, $(g, (x_1, \ldots, x_n))$, for any number of arguments. One argument answers $(a, (1))$. [[XGCD]] is the flat $(g, x, y)$.
- When $a=0$, the coefficients reduce to $x=0,\,y=1$.
