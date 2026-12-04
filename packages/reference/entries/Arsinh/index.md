---
name: Arsinh
domain: Compute engine
signature: Arsinh(complex | signed_infinity) -> number
summary: Inverse hyperbolic sine (area hyperbolic sine).
signatures:
  - call: Arsinh(complex | signed_infinity) -> number
    description: as compute-engine declares it
  - call: Arsinh(complex | signed_infinity | ~oo) -> number | signed_infinity | ~oo
    description: Inverse hyperbolic sine (area hyperbolic sine).
    library: enumeratio-analytic
    type: (complex | quantity | signed_infinity) -> number
    overrides: compute-engine
names:
  fungrim: Asinh
  dlmf: inverse hyperbolic sine function
  wolfram: ArcSinh
bindings:
  - origin: mapped
    form: sympy
    template: asinh($1)
    arity: 1
    threadArg: 1
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: asinh($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: arcsinh($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_ball(_asinh, $1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: asinh($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: rustc 1.98.1
      on: 2026-10-16
stub: engine
---
