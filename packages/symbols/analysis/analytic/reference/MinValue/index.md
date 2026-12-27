---
name: MinValue
domain: Calculus
signature: MinValue(f, x)
summary: The global minimum VALUE of f -- Minimize's value alone, without the witnessing point.
signatures:
  - call: MinValue(f, x)
    description: the global minimum of f over its own natural domain.
    library: "@notatio/analytic"
    type: (expression, list<symbol> | symbol) -> expression
  - call: MinValue({f, cons}, x)
    description: the global minimum of f restricted to a simple interval constraint cons.
    library: "@notatio/analytic"
seeAlso:
  - Minimize
  - MaxValue
  - Maximize
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- A projection of [[Minimize]] onto just the value -- same scope, same machinery; see [[Minimize]]'s `details` for the full account.
- The one case this covers that Minimize itself declines -- Sin/Cos of an affine argument, unconstrained -- because a value alone doesn't need a witnessing point Wolfram's own choice of (among infinitely many) isn't reproducible here. Its exact amplitude, +-1, is well defined regardless.
- The constraint may be a polynomial relation in `x` as well as a bound: `x^2 >= 4`, `x^3 - x < 2`, an `And` of them. Its real roots (exact) cut the line into intervals, the objective is optimized over each, and the best wins; `MinValue({x, x^2 >= 4}, x)` is `-Infinity`. [[Minimize]] and [[Maximize]] decline when two intervals reach the same value at different points, because Wolfram's choice between them is its own. A constraint with an `Or`, a non-polynomial relation, or roots that are not exact declines.
