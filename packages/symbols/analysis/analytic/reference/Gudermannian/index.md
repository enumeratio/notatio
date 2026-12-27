---
name: Gudermannian
domain: Elementary functions
signature: Gudermannian(x)
summary: The Gudermannian function $\operatorname{gd}(x) = 2\arctan(\tanh(x/2)) = \arctan(\sinh(x))$, linking circular and hyperbolic functions without complex numbers.
signatures:
  - call: Gudermannian(x)
    description: the Gudermannian function of x.
    library: "@notatio/analytic"
    type: (broadcastable<number>) -> number
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: julia
    template: enumeratio_ball(x -> 2 * atan(tanh(x / 2)), $1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- $\operatorname{gd}(0) = 0$, and $\operatorname{gd}(x) \to \pm\pi/2$ as $x \to \pm\infty$ -- the horizontal asymptotes.
- An odd function: $\operatorname{gd}(-x) = -\operatorname{gd}(x)$.
- $\operatorname{gd}'(x) = \operatorname{sech}(x)$; differentiable via [[D]].
- Numeric only past the special values above, and real domain -- no reference example calls for a complex argument.
