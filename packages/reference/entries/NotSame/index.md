---
name: NotSame
domain: Compute engine
signature: NotSame(any, any*) -> boolean
primitive: kernel
summary: True iff no two operands are structurally identical (Wolfram's `UnsameQ`).
signatures:
  - call: NotSame(a, b, ...)
    description: True when no two operands are identical, as Same compares them; Not(Same(a, b)) for two. Unevaluated while any pair is undecided.
    library: enumeratio-evaluation
    type: (any, any*) -> boolean
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/ce-patches/src/compute-engine/library/not-same.ts
  - origin: mapped
    form: wolfram
    template: UnsameQ[$1, $2]
    arity: 2
seeAlso:
  - Same
  - NotEqual
names:
  wolfram: UnsameQ
---
