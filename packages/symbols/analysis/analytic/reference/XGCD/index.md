---
name: XGCD
domain: Number theory
signature: XGCD(a, b)
summary: The extended Euclidean algorithm -- $(g, x, y)$ with $g = \gcd(a, b) = ax + by$.
signatures:
  - call: XGCD(a, b) -> Tuple(g, x, y)
    description: Bezout coefficients alongside the gcd
    library: "@notatio/analytic"
    type: (integer, integer) -> tuple<integer, integer, integer>
seeAlso:
  - GCD
  - ExtendedGCD
---

- Fungrim's `XGCD` is the flat triple $(g, x, y)$. [[ExtendedGCD]] answers the nested $(g, (x, y))$, the shape Wolfram uses, and this head unpacks it.
