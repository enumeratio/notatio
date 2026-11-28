---
name: Square
domain: Arithmetic
signature: Square(x)
summary: "The second power of x: $x^2$."
signatures:
  - call: Square(x)
    description: the second power $x^2$.
seeAlso:
  - Sqrt
  - Root
bindings:
  - origin: mapped
    form: wolfram
    template: ($1)^2
    arity: 1
  - origin: mapped
    form: sympy
    template: ($1)**2
    arity: 1
  - origin: mapped
    form: mpmath
    template: ($1)**2
    arity: 1
  - origin: mapped
    form: sage
    template: ($1)^2
    arity: 1
    threadArgOnly: 1
  - origin: mapped
    form: julia
    template: enumeratio_pow($1, 2)
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: power($1, n(2))
    arity: 1
    threadArgOnly: 1
    checked:
      version: num-integer 0.1.47
      on: 2026-10-16
---

- Canonicalizes to $x^2$: $\mathrm{Square}(x)$ and $\mathrm{Power}(x, 2)$ are the same expression. See [[Sqrt]].
- Even function: $(-x)^2 = x^2$, so the sign of the input is lost.
- Always non-negative for real x; for a complex number it need not be, e.g. $(1+i)^2 = 2i$.
- Threads element-wise over a list.
- Square is purely a convenience head: it canonicalizes away to $x^2$ (Power).
