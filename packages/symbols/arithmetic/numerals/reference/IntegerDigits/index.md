---
name: IntegerDigits
domain: Numeral systems
signature: IntegerDigits(n, base?, width?)
summary: The digits of $n$, most significant first — base 10 by default. The base slot takes a whole numeral SYSTEM, not only an integer — factorial, Zeckendorf, Ostrowski, balanced, negative, bijective, mixed-radix, primorial, combinatorial or residue.
signatures:
  - call: IntegerDigits(n)
    description: digits of $n$ in base 10, most significant first.
  - call: IntegerDigits(n, base)
    description: digits of $n$ in the given base.
  - call: IntegerDigits(n, base, len)
    description: the $len$ least-significant digits, zero-padded if needed.
  - call: IntegerDigits(n, system)
    description: digits in any of the systems below
    library: enumeratio-numerals
    type: "((integer, any?, integer?) -> list<integer>) & ((n: broadcastable<integer>, base: integer?, length: integer?) -> list<integer>)"
    overrides: compute-engine
  - call: IntegerDigits(n, system, width)
    description: left-padded with zeros to `width` digits
    library: enumeratio-numerals
seeAlso:
  - FromDigits
  - NumeralSystemShape
  - DigitCount
  - IntegerString
references:
  - system: wikipedia
    identity: Numerical digit
  - system: rosettacode
    identity: Sum digits of an integer
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: oscar
    template: reverse(digits(BigInt($1)))
    arity: 1
  - origin: mapped
    form: oscar
    template: reverse(digits(BigInt($1), base=$2))
    arity: 2
  - origin: mapped
    form: sympy
    template: digits($1)[1:]
    arity: 1
    threadArgOnly: 1
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: SymPy's digits returns the base first, then the digits, so the template drops that leading base; for a negative n the base is negated and the digits are those of |n|. A numeral system in the base slot has no counterpart.
  - origin: mapped
    form: sympy
    template: digits($1, $2)[1:]
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: SymPy's digits returns the base first, then the digits, so the template drops that leading base; for a negative n the base is negated and the digits are those of |n|. A numeral system in the base slot has no counterpart.
  - origin: mapped
    form: sage
    template: (Integer(abs($1)).digits(10) or [0])[::-1]
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sage
    template: (Integer(abs($1)).digits($2) or [0])[::-1]
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: reverse(digits(abs(BigInt($1))))
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: integer_digits($1, n(10))
    arity: 1
    threadArgOnly: 1
    note: The digits of the magnitude.
    checked:
      version: num-bigint 0.4.8
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: integer_digits($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    note: The digits of the magnitude; a base from 2 to 256.
    checked:
      version: num-bigint 0.4.8
      on: 2026-10-16
  - origin: mapped
    form: mathlib4
    template: "(let n : ℕ := $1; if n = 0 then [0] else (Nat.digits 10 n).reverse)"
    arity: 1
    note: Nat.digits is little-endian and gives [] for 0, so the template reverses it and answers [0] at 0, as ours does; natural n only, so a negative n (whose sign ours discards) is a domain error.
  - origin: mapped
    form: mathlib4
    template: "(let n : ℕ := $1; if n = 0 then [0] else (Nat.digits $2 n).reverse)"
    arity: 2
    note: As the one-argument row, in an integer base; Nat.digits also takes a base of 0 or 1, which ours leaves unevaluated, and no example uses one.
  - origin: mapped
    form: mathlib4
    template: (((Nat.digits $2 $1) ++ List.replicate $3 0).take $3).reverse
    arity: 3
    note: The least-significant digits, zero-padded to the width and truncated to it, reversed to most significant first.
---

- Digits come out most significant first, matching ordinary positional notation.
- In a fixed base the sign of n is discarded, so negative integers give the same digits as their absolute value.
- IntegerDigits(0) is $\{0\}$ -- there's always at least one digit.
- The 3-argument form keeps only the len least-significant digits, truncating or zero-padding as needed.
- Systems: `PositionalNumerals(b)`, `MixedRadixNumerals([…])`, `FactorialNumerals`, `PrimorialNumerals`, `BalancedNumerals(b)`, `NegativeNumerals(b)`, `BijectiveNumerals(k)`, `ZeckendorfNumerals`, `OstrowskiNumerals([…])`, `CombinatorialNumerals(k)`, `ResidueNumerals([…])`, `AdicNumerals(b, prec?)` — also written `Radix`, `MixedRadix`, `Factoradic`, `PrimorialRadix`, `BalancedRadix`, `NegativeRadix`, `BijectiveRadix`, `Zeckendorf`, `Ostrowski`, `CombinatorialSystem`, `ResidueSystem`
- `PositionalNumerals(b)` is ordinary base-$b$ notation, $b\ge2$ — the same digits an integer base already gives, wrapped as a system value so it can stand wherever the others do (`NumeralSystemShape`, a constant-radix `MixedRadixNumerals` comparison)
- `OstrowskiNumerals([a₁, …])` is the numeral system a CONTINUED FRACTION defines: place values are the convergents' denominators, and a digit at its ceiling forbids a non-zero digit below it. All quotients 1 is $\varphi$, and that case IS Zeckendorf
- `BalancedNumerals` and `NegativeNumerals` represent NEGATIVE integers with no sign at all; fixed radix drops the sign instead
- The factoradic digits of $n$ are the Lehmer code of the $n$-th permutation, so padding to the permutation's size makes the two line up
- An integer with no numeral in a system — anything past $\prod m_i$ in a residue system, say — leaves the call standing rather than answering
- Bijective bases have no zero DIGIT, but zero itself is the empty numeral: that is what makes the correspondence with strings a bijection
- Inverted by [[FromDigits]] with the same system
