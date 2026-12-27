---
name: NMaximize
domain: Calculus
signature: NMaximize({f, cons}, x)
summary: A numeric global maximum of f over a BOUNDED interval, as {value, {x -> point}} -- dense sampling plus a golden-section refinement, not an exact answer.
signatures:
  - call: NMaximize({f, cons}, x)
    description: the numeric global maximum of f over the bounded interval cons implies, for any real-valued f (not just the exact core [[Maximize]] covers).
    library: "@notatio/analytic"
    type: (expression, list<symbol> | symbol) -> expression
seeAlso:
  - NMinimize
  - Maximize
  - MaxValue
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- [[NMinimize]]'s exact mirror image -- same method (201-point sampling plus a golden-section refinement, converged to a bracket width under 1e-11 relative to the interval), same fallback to the exact [[Maximize]] where there is no bounded interval, same declines. See its `details` for the full account.
- When f has more than one point attaining the same global maximum, this reports whichever the sampling grid's basin of attraction happens to land on first -- a different, equally valid witness than another correct implementation (or Wolfram's own NMaximize) might report for the same value.
