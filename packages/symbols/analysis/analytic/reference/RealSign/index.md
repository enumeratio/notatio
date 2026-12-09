---
name: RealSign
domain: Elementary functions
signature: RealSign(x)
summary: "The sign of a real number x: -1, 0 or 1, as a function defined only on the reals."
signatures:
  - call: RealSign(x)
    description: -1, 0 or 1, according to the sign of the real number x.
    library: "@notatio/analytic"
    type: (broadcastable<number>) -> number
names:
  wolframIdentity: true
---

- Restricted to the reals, the sign is always decidable, so RealSign always resolves to an exact -1, 0 or 1 -- unlike native [[Sign]], which stays symbolic at an exact expression it cannot immediately classify (e.g. $\mathrm{Sign}(\sqrt2 - 2)$ stays unevaluated under plain evaluation).
- A concretely complex argument is outside RealSign's domain and is left unevaluated.
