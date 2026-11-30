---
name: Series
domain: Compute engine
signature: "Series(expression, variable: symbol?, point: value?, order: number?) -> number"
summary: 'Taylor series expansion of an expression about a point (or an asymptotic expansion at ±∞), including Laurent, Puiseux (fractional-power), and log-aware expansions at poles and branch points. Only essential singularities, irrational exponents, and nested/reciprocal logarithms are left unevaluated. Example: Series(\sin x, x) → x - x^3/6 + x^5/120 + O(x^7)'
signatures:
  - call: "Series(expression, variable: symbol?, point: value?, order: number?) -> number"
    description: as compute-engine declares it
  - call: "Series(expression, variable: symbol?, point: value?, order: number?) -> number"
    description: 'Taylor series expansion of an expression about a point (or an asymptotic expansion at ±∞), including Laurent, Puiseux (fractional-power), and log-aware expansions at poles and branch points. Only essential singularities, irrational exponents, and nested/reciprocal logarithms are left unevaluated. Example: Series(\sin x, x) → x - x^3/6 + x^5/120 + O(x^7)'
    library: enumeratio-analytic
    type: "(expression, variable: symbol?, point: value?, order: number?) -> number"
    overrides: enumeratio-evaluation
  - call: "Series(expression, variable: symbol?, point: value?, order: number?) -> number"
    description: 'Taylor series expansion of an expression about a point (or an asymptotic expansion at ±∞), including Laurent, Puiseux (fractional-power), and log-aware expansions at poles and branch points. Only essential singularities, irrational exponents, and nested/reciprocal logarithms are left unevaluated. Example: Series(\sin x, x) → x - x^3/6 + x^5/120 + O(x^7)'
    library: enumeratio-evaluation
    type: "(expression, variable: symbol?, point: value?, order: number?) -> number"
    overrides: compute-engine
stub: engine
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sympy
    template: series($1, $2, $3, $4 + 1)
    arity: 4
    checked:
      version: 1.14.0
      on: 2026-10-14
    note: Our order n keeps the terms through (x - x0)^n, as Wolfram's; SymPy's n is the order of its O-term, one past that. The scan compares the two up to the order both claim.
  - origin: mapped
    form: sage
    template: enumeratio_series($1, $2, $3, $4)
    arity: 4
    checked:
      version: "10.9"
      on: 2026-10-16
attributes:
  - HoldAll
---
