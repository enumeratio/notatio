---
name: InverseErfc
domain: Special functions
signature: InverseErfc(s)
summary: 'The inverse complementary error function: solves $\operatorname{erfc}(y) = s$ for $0 < s < 2$. Not simply `ErfInv(1 - s)` — that loses precision exactly in the tail ($s \to 0$) InverseErfc exists for.'
signatures:
  - call: InverseErfc(s)
    description: solves $\operatorname{erfc}(y) = s$ for $y$.
    library: "@notatio/analytic"
    type: (broadcastable<number>) -> number
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/inverse-erfc.ts
  - origin: mapped
    form: rust
    template: erfc_inv($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: statrs 0.18.0
      on: 2026-10-16
  - origin: mapped
    form: sympy
    template: erfcinv($1)
    arity: 1
    threadArgOnly:
      - 1
    checked:
      version: 1.14.0
      on: 2026-10-28
seeAlso:
  - Erfc
names:
  wolframIdentity: true
---

- Built on compute-engine's native `ErfInv`, but $1 - s$ is computed as a compute-engine expression (exact rational/bignum arithmetic) rather than a plain double, so the final `N()` sees a fully precise argument even at $s = 10^{-10}$ — where `ErfInv` of a *literal* double $1-s$ would already have dropped several digits.
- For $s > 1$, uses $\operatorname{erfc}(-y) = 2 - \operatorname{erfc}(y)$ to reduce to the $s \le 1$ case: $\operatorname{InverseErfc}(s) = -\operatorname{InverseErfc}(2-s)$.
- $\operatorname{Erfc}(\operatorname{InverseErfc}(x)) = x$ holds exactly, symbolic $x$ included — compute-engine has no general inverse-composition simplification (checked: `ErfInv(Erf(x))` stays unevaluated too), so `Erfc` is extended in place with this one structural cancellation.
