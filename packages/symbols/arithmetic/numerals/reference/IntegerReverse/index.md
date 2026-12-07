---
name: IntegerReverse
domain: Numeral systems
signature: IntegerReverse(n, base?, len?)
summary: The integer whose digits are those of $n$ in reverse order.
signatures:
  - call: IntegerReverse(n)
    description: the base-10 digits of $n$, reversed
    library: enumeratio-numerals
    type: (broadcastable<integer>, broadcastable<any>?, broadcastable<integer>?) -> integer
  - call: IntegerReverse(n, base)
    description: reversed in the given base
  - call: IntegerReverse(n, base, len)
    description: padded to `len` digits (leading zeros) before reversing
seeAlso:
  - IntegerDigits
  - IntegerLength
names:
  wolframIdentity: true
---

- A trailing zero of $n$ becomes a leading zero of the reversal, which then simply vanishes — `IntegerReverse(1200)` is 21, not 0021
- The sign of $n$ is not carried through; the digits reverse as if $n$ were non-negative
