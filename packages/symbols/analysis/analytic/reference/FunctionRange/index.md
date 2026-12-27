---
name: FunctionRange
domain: Elementary functions
signature: FunctionRange(f, x, y)
summary: The set of values f takes as x ranges over its domain, as a condition in y.
signatures:
  - call: FunctionRange(f, x, y)
    description: the range of f as a function of the real variable x, expressed as a condition in y.
    library: "@notatio/analytic"
    type: (expression, symbol, symbol) -> expression
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- Uses the same classifier as [[FunctionDomain]]. An odd-degree polynomial is onto $\mathbb R$ by the intermediate value theorem regardless of its other coefficients; a degree-2 polynomial's range comes from its vertex.
- Covers: odd-degree polynomials (True); degree-2 polynomials (from the vertex); a nonzero constant over an affine denominator ($y \ne 0$); Sqrt of an affine or quadratic argument; Ln of an affine argument (True); Exp of an affine argument ($y>0$); Sin/Cos of an affine argument ($-1\le y\le1$); Tan of an affine argument (True).
- Declines for even-degree polynomials above degree 2 (no general closed-form extremum here), and for a rational function whose denominator is a quadratic (needs the same vertex analysis compounded with the reciprocal, left for later).
- [[AiryAi]], [[AiryBi]] and [[BesselY]] of integer order 0 to 20 (domain $x>0$) answer numerically: the extremes are the first zeros of the derivative, found by a sign scan, and an energy bound ($y^2+y'^2/|x|$ for Airy, the Liouville-normal form of Bessel) keeps every later oscillation inside them. Ai is bounded both ways, Bi only below, $Y_n$ only above. A bound that does not clear the extremes declines.
- `FunctionRange({f, cons}, x, y)` restricts `x` to a simple interval or a polynomial constraint that leaves one interval (`x > 1`, `-1 <= x <= 2`, `x^3 >= 8`): the range runs from the infimum to the supremum of `f` there, closed at an end exactly when it is attained. `f` must be a shape [[Minimize]] covers and continuous on the interval (a pole inside, or a domain split in two, declines); a constraint that leaves several intervals declines.
