---
name: BesselI
domain: Compute engine
signature: "BesselI(order: complex, complex | infinity) -> number"
summary: Modified Bessel function of the first kind
signatures:
  - call: "BesselI(order: complex, complex | infinity) -> number"
    description: as compute-engine declares it
  - call: "BesselI(order: complex, complex | infinity) -> number"
    description: As native, and keeps its digits past a double's for integer order and real argument (N(BesselI(1, 1), 40)).
    library: enumeratio-analytic
    type: "(order: complex, z: complex | infinity) -> number"
    overrides: compute-engine
names:
  dlmf: modified Bessel function of the first kind
  wolframIdentity: true
stub: engine
bindings:
  - origin: mapped
    form: sympy
    template: besseli($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-21
  - origin: mapped
    form: mpmath
    template: besseli($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: bessel_I($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_ball(bessel_i, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---
