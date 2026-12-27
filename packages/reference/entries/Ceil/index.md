---
name: Ceil
domain: Arithmetic
signature: Ceil(x)
summary: 'The least integer greater than or equal to x: $\lceil x \rceil$.'
signatures:
  - call: Ceil(x)
    description: the least integer $\ge x$, $\lceil x \rceil$.
  - call: Ceil(x, step)
    description: the least multiple of `step` at or above x.
  - call: Ceil(x)
    description: 'The least integer greater than or equal to x: $\lceil x \rceil$.'
    library: enumeratio-analytic
    type: "(x: broadcastable<real | signed_infinity | ~oo>, step: real?) -> real | signed_infinity | ~oo"
    overrides: compute-engine
  - call: Ceil(x)
    description: in a floor ring (Mathlib's), the least integer at or above x; in a floor order, the least tick at or above x; in a product order, coordinate by coordinate, so a complex number's real and imaginary parts are rounded up separately.
    library: enumeratio-structures
    type: "((any, any?) -> any) & ((x: broadcastable<real | signed_infinity | ~oo>, step: real?) -> real | signed_infinity | ~oo)"
    overrides: enumeratio-analytic
seeAlso:
  - Floor
  - Round
references:
  - system: wikipedia
    identity: Floor and ceiling functions
  - system: mathworld
    identity: CeilingFunction
names:
  wolfram: Ceiling
bindings:
  - origin: mapped
    form: oscar
    template: ceil(BigInt, $1)
    arity: 1
  - origin: mapped
    form: wolfram
    template: Ceiling[$1]
    arity: 1
  - origin: mapped
    form: sympy
    template: ceiling($1)
    arity: 1
    threadArg: 1
  - origin: mapped
    form: mpmath
    template: ceil($1)
    arity: 1
  - origin: mapped
    form: sage
    template: enumeratio_ceil($1)
    arity: 1
  - origin: mapped
    form: rust
    template: ceil($1)
    arity: 1
    threadArgOnly: 1
  - origin: mapped
    form: julia
    template: enumeratio_ceil($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- The least integer $\ge x$: $\lceil x \rceil$.
- Rounds toward $+\infty$, not toward 0 -- so $\lceil -3.7 \rceil = -3$, not $-4$.
- For a non-integer x, $\lceil x \rceil = \lfloor x \rfloor + 1$. See [[Floor]].
- Agrees with [[Floor]] exactly on integers.
- Threads element-wise over a list.
- A second argument rounds up to the nearest multiple of it -- the step needn't be an integer.
- The second argument is a step, a multiple to ceil to, as in Wolfram's `Ceiling[x, a]`: $\mathrm{Ceil}(226, 10) = 230$. [[Round]]'s second argument is a step too. Round breaks ties to even, as Wolfram does (see [[Round]]).
