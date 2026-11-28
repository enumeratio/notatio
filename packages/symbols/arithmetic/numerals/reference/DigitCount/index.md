---
name: DigitCount
domain: Numeral systems
signature: DigitCount(n, base?)
summary: Counts of each digit (1 through 9, then 0) occurring in n, base 10 by default.
signatures:
  - call: DigitCount(n)
    description: counts of each digit 1-9 then 0, base 10.
  - call: DigitCount(n, base)
    description: counts of each digit in the given base, highest digit value first.
  - call: DigitCount(n, base, digit)
    description: count of just one digit value.
  - call: DigitCount(n, base, digit(s), width)
    description: counted over exactly `width` digits, padded or truncated to fit.
    library: enumeratio-numerals
    type: "((integer, integer?, (integer | list<integer>)?, integer?) -> integer | list<integer>) & ((n: integer, base: integer?, digit: integer?, length: integer?) -> integer | list<integer>)"
    overrides: compute-engine
seeAlso:
  - IntegerDigits
  - DigitSum
names:
  wolframIdentity: true
statOn:
  - Numeric
---

- Equivalent to tallying [[IntegerDigits]](n, base) bucket by bucket.
- The default base-10 form orders counts 1 through 9, then 0 last.
- The 3-argument form isolates the count of a single digit value.
- Trailing zeros count individually -- 122000 has three trailing 0 digits, not a single "trailing zeros" tally.
