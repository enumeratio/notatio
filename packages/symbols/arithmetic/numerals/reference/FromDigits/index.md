---
name: FromDigits
domain: Numeral systems
signature: FromDigits(digits, base?)
summary: The integer a digit string denotes, in any numeral system. The inverse of [[IntegerDigits]] — and the round trip is the whole specification of a system.
signatures:
  - call: FromDigits([d1, d2, …])
    description: integer formed from a digit list in base 10.
  - call: FromDigits(string, base?)
    description: integer formed from a digit string, 0-9 then a-z.
    library: enumeratio-numerals
    type: "((collection<any>, any?) -> integer) & ((digits: collection<any>, base: number?) -> number)"
    overrides: compute-engine
  - call: FromDigits([d1, d2, …], base)
    description: integer formed from a digit list in the given base.
  - call: FromDigits(digits, system)
    description: read the digits in that system
    library: enumeratio-numerals
  - call: FromDigits(roman, "Roman")
    description: the integer a Roman numeral spells, the inverse of [[RomanNumeral]].
    library: enumeratio-numerals
  - call: FromDigits(digits, x)
    description: a symbolic base gives the polynomial the digits spell in x.
    library: enumeratio-numerals
  - call: FromDigits(digits, negativeBase)
    description: a negative base reads with the same Horner reduction as a positive one.
    library: enumeratio-numerals
  - call: FromDigits({digits, exponent})
    description: reads the single `{digits, exponent}` pair [[RealDigits]] itself returns, base 10.
    library: enumeratio-numerals
seeAlso:
  - IntegerDigits
  - NumeralSystemShape
  - ChineseRemainder
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sage
    template: sum(d * 10^k for k, d in enumerate(reversed($1)))
    arity: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sage
    template: sum(d * ($2)^k for k, d in enumerate(reversed($1)))
    arity: 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: from_digits($1, $2)
    arity: 2
    note: A list of digits and an integer base from 2 to 256.
    checked:
      version: num-bigint 0.4.8
      on: 2026-10-16
  - origin: mapped
    form: mathlib4
    template: "(Nat.ofDigits (10 : ℤ) (List.reverse ($1 : List ℕ)))"
    arity: 1
    note: Nat.ofDigits is Horner's rule over a little-endian list, so the list is reversed; digits past the base carry as ours do. Natural digits only, and an empty list is 0 where ours stays unevaluated.
  - origin: mapped
    form: mathlib4
    template: "(Nat.ofDigits ($2 : ℤ) (List.reverse ($1 : List ℕ)))"
    arity: 2
    note: As the one-argument row, in an integer base read over ℤ so a negative base is the same Horner reduction; a digit string or symbolic base is a type error.
---

- A digit string that denotes NO integer leaves the call standing: two adjacent Zeckendorf ones, an out-of-range mixed-radix digit, residues that no integer satisfies
- In a residue system with moduli that are not pairwise coprime the map is not a bijection, and an inconsistent string has no value
- Zeckendorf is the clearest case of a system whose digits are constrained by a forbidden PATTERN rather than a per-place bound
- Reading a `ResidueNumerals` numeral IS the Chinese remainder theorem: the digits are the [[ResidueClass]] classes of $n$, and [[ChineseRemainder]] of those classes gives it back
- In a fixed base, the inverse of [[IntegerDigits]]: $\mathrm{FromDigits}(\mathrm{IntegerDigits}(n))=n$ for $n\ge0$.
- Digits need not be restricted to $0..\mathrm{base}-1$ -- a digit $\ge$ base simply carries into higher place values.
- An empty digit list has no natural value; compute-engine leaves it unevaluated rather than returning 0.
- compute-engine's FromDigits takes a list of digits, not a digit string.
