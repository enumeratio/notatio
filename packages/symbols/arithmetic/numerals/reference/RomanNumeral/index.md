---
name: RomanNumeral
domain: Numeral systems
signature: RomanNumeral(n)
summary: The Roman numeral for a non-negative integer, as a string.
signatures:
  - call: RomanNumeral(n)
    description: the Roman numeral for $0 \le n \le 3999$, the largest with the standard symbols
    library: enumeratio-numerals
    type: (broadcastable<integer>) -> string
seeAlso:
  - IntegerString
names:
  wolframIdentity: true
---

- Written subtractively: 4 is `IV`, not `IIII`; 1988 is `MCMLXXXVIII`
- 0 is `N`, for the Latin *nulla* — Roman numerals otherwise have no zero
