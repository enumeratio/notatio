---
name: HeavisideTheta
domain: Elementary functions
signature: HeavisideTheta(x1, x2, …)
summary: "The Heaviside step function: 0 for x < 0, 1 for x > 0, unevaluated at x = 0."
signatures:
  - call: HeavisideTheta(x)
    description: 0 if x < 0, 1 if x > 0, and unevaluated (stays symbolic) at x = 0.
    library: "@notatio/analytic"
    type: (broadcastable<real>, broadcastable<real>*) -> number
  - call: HeavisideTheta(x1, x2, …)
    description: the product of the individual steps -- 0 as soon as any argument is negative, unevaluated if none is negative but at least one is exactly 0.
    library: "@notatio/analytic"
    arity: 2
names:
  wolframIdentity: true
---

- Deliberately distinct from compute-engine's own native `Heaviside`, which this package does not touch: `Heaviside(0)` evaluates to 0 there, not Wolfram's convention. `HeavisideTheta` is a separate head so both conventions stay available.
- Also distinct from [[UnitStep]] (declared in unit-step.ts), which takes the value 1 at exactly 0 rather than staying unevaluated.
- D(HeavisideTheta(x), x) = DiracDelta(x).
