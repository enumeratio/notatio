---
name: NMinimize
domain: Calculus
signature: NMinimize({f, cons}, x)
summary: A numeric global minimum of f over a BOUNDED interval, as {value, {x -> point}} -- dense sampling plus a golden-section refinement, not an exact answer.
signatures:
  - call: NMinimize({f, cons}, x)
    description: the numeric global minimum of f over the bounded interval cons implies, for any real-valued f (not just the exact core [[Minimize]] covers).
    library: "@notatio/analytic"
    type: (expression, list<symbol> | symbol) -> expression
seeAlso:
  - NMaximize
  - Minimize
  - MinValue
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- Method: sample f at 201 points across the interval (endpoints included), then refine the best sample with a golden-section search bracketed by its two neighbours (or use it as-is when the best sample IS an endpoint, with no interior bracket to refine into). Converges to a bracket width under 1e-11 (relative to the interval).
- Always numeric -- unlike [[Minimize]], never returns an exact closed form, and works on any real-valued f, not just a recognized shape.
- Without a bounded interval to sample (`NMinimize(f, x)`, or a constraint with an unbounded side) it answers from [[Minimize]] when that has an exact attained optimum, reading its value and point as numbers (`NMinimize(x^2, x)` is `{0, {x -> 0}}`). An objective unbounded in the asked direction (`x` on the whole line) answers `{-Infinity, {x -> Indeterminate}}`, as Wolfram does (the point is NaN here); only an unattained infimum (`Exp(x)`) stays unevaluated.
- Declines on more than one variable.
- A function that packs more variation into the interval than the 201-point grid resolves (many tightly-spaced local minima, or a spike narrower than the grid) can still be missed -- a real limitation of a sampling-based search, not hidden here.
