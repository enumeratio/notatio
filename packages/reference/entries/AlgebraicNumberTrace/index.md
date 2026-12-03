---
name: AlgebraicNumberTrace
domain: Number theory
signature: AlgebraicNumberTrace(a)
primitive: kernel
summary: 'The trace of $a$ over $\mathbb{Q}$ in the field $\mathbb{Q}(a)$: the sum of its conjugates.'
signatures:
  - call: AlgebraicNumberTrace(a)
    description: the sum of $a$'s conjugates
bindings:
  - origin: mapped
    form: wolfram
    template: AlgebraicNumberTrace[$1]
    arity: 1
seeAlso:
  - AlgebraicNumberNorm
  - MinimalPolynomial
names:
  wolframIdentity: true
---

- In $\mathbb{Q}(a)$, the field $a$ generates
