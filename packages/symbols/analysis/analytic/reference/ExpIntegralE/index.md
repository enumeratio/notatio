---
name: ExpIntegralE
domain: Special functions
signature: ExpIntegralE(n, z)
summary: "The generalized exponential integral $E_n(z) = \\int_1^\\infty e^{-zt}/t^n\\,dt$. Built on this package's generalized incomplete Gamma: $E_n(z) = z^{n-1}\\,\\Gamma(1-n, z)$."
signatures:
  - call: ExpIntegralE(n, z)
    description: $E_n(z)$, for any order $n$ (real, complex, or non-integer).
    library: "@notatio/analytic"
    type: "((broadcastable<number>, broadcastable<number>) -> number) & ((n: complex | infinity, z: complex | infinity) -> number)"
    overrides: compute-engine
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/exp-integral-e.ts
    note: z^(n-1)·Γ(1-n, z), with the n = 0 and z = 0 removable cases handled ahead of it.
  - origin: mapped
    form: sympy
    template: expint($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: expint($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: exp_integral_e($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_ball(exp_integral_e, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: exp_integral_e($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    note: A non-negative integer order and x >= 0 only.
    checked:
      version: statrs 0.18.0
      on: 2026-10-16
seeAlso:
  - Gamma
  - GammaRegularized
names:
  wolframIdentity: true
---

- compute-engine has no `ExpIntegralE`; this reduces it entirely to [[Gamma]]'s generalized incomplete form, already extended here for complex operands.
- Two identities are kept exact ahead of the general formula, which hits a genuine $0 \cdot \infty$ at each: $E_0(z) = e^{-z}/z$ (since $\Gamma(1,z) = e^{-z}$ exactly, symbolic $z$ included), and $E_n(0) = 1/(n-1)$ for $\operatorname{Re}(n) > 1$ — the removable limit the $z^{n-1}$ factor can't see through when $z$ actually is 0.
- Non-integer order (e.g. $n = 1/2$) works the same way, since the incomplete Gamma it reduces to does.
- `N(x, d)` past a double's digits sums the convergent series for integer $n \ge 1$ and real $0 < z \le 100$, in enough extra digits to cover its cancellation; other arguments stay unevaluated there.
- `FunctionExpand` rewrites $E_n$ by order, as Wolfram does: $e^{-z}$ times a Laurent polynomial for an integer $n \le 0$; $e^{-z}$ times a polynomial plus a multiple of $z^{n-1}E_1(z)$ for an integer $n \ge 2$; the same with $\sqrt\pi\,\operatorname{erfc}(\sqrt z)$ in place of $E_1$ for a half-integer $n$; and $z^{n-1}\,\Gamma(1-n, z)$ for any other order, symbolic included. $E_1$ itself and floating-point orders are left alone.
