---
name: CarlsonRF
domain: Wolfram
signature: CarlsonRF(...)
summary: Wolfram's own CarlsonRF, mapped through for the transpiler and the oracle but not yet written up here.
names:
  wolframIdentity: true
stub: carrier
signatures:
  - call: CarlsonRF(...)
    description: Wolfram's own CarlsonRF, mapped through for the transpiler and the oracle but not yet written up here.
    library: enumeratio-analytic
    type: (broadcastable<number>, broadcastable<number>, broadcastable<number>) -> number
bindings:
  - origin: mapped
    form: mpmath
    template: elliprf($1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: 1.3.0
      on: 2026-10-15
---
