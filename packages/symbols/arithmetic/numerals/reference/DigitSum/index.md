---
name: DigitSum
domain: Numeral systems
signature: DigitSum(n, base?, k?)
summary: The sum of the digits of n in the given base (default 10).
signatures:
  - call: DigitSum(n)
    description: sum of the digits of $n$, base 10.
  - call: DigitSum(n, base)
    description: sum of the digits of $n$ in the given base.
  - call: DigitSum(n, base, k)
    description: sum of just the first $k$ digits (most significant first); a negative $k$ sums the last $|k|$ instead (least significant first).
    library: enumeratio-numerals
    type: "((integer, integer?, integer?) -> integer) & ((n: integer, base: integer?, count: integer?) -> integer)"
    overrides: compute-engine
seeAlso:
  - DigitCount
references:
  - system: wikipedia
    identity: Digit sum
  - system: mathworld
    identity: DigitSum
  - system: rosettacode
    identity: Sum digits of an integer
names:
  wolframIdentity: true
statOn:
  - Numeric
bindings:
  - origin: mapped
    form: sage
    template: sum(Integer(abs($1)).digits(10))
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sage
    template: sum(Integer(abs($1)).digits($2))
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sympy
    template: sum(digits(abs($1))[1:])
    arity: 1
    threadArgOnly:
      - 1
    checked:
      version: 1.14.0
      on: 2026-10-28
  - origin: mapped
    form: sympy
    template: sum(digits(abs($1), $2)[1:])
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-28
  - origin: mapped
    form: mathlib4
    template: ((Nat.digits 10 $1).sum)
    arity: 1
    note: The sum of Nat.digits; natural n only, so a negative n (whose sign ours discards) is a domain error.
  - origin: mapped
    form: mathlib4
    template: ((Nat.digits $2 $1).sum)
    arity: 2
    note: As the one-argument row, in an integer base.
  - origin: mapped
    form: mathlib4
    template: (((Nat.digits $2 $1).reverse.take $3).sum)
    arity: 3
    note: The first k digits, most significant first; k past the digit count is the plain sum. A negative k (the last |k| digits) is a domain error, as is a negative n.
---

- Equivalent to summing [[IntegerDigits]](n, base).
- In base 2, the digit sum is the number of set bits (population count).
- $n\equiv\mathrm{DigitSum}(n)\pmod9$ in base 10 -- the basis of the classic divisibility-by-9 check and digital root.
- The sign of n is discarded before summing.
