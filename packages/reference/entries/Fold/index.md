---
name: Fold
domain: Collections
signature: Fold(f, init, xs)
summary: Reduce a collection to one value, combining left to right from a seed.
signatures:
  - call: Fold(f, init, xs)
    description: $f(\ldots f(f(init, x_1), x_2)\ldots, x_n)$ — $init$ combined with each element of $xs$ in turn.
  - call: Fold(f)
    description: the operator form, $\mathrm{Fold}(f)(xs) = \mathrm{Fold}(f, xs)$.
    library: enumeratio-combinatorics
    type: "((reducer: (unknown, T) any -> unknown, initial: value, xs: collection<T>) -> value where T) & ((any) -> any)"
    overrides: compute-engine
  - call: Fold(f, xs)
    description: "the same fold with no seed, starting from $xs$'s own first element: $f(\\ldots f(x_1, x_2)\\ldots, x_n)$."
    library: enumeratio-combinatorics
seeAlso:
  - Scan
names:
  wolframIdentity: true
attributes:
  - HoldAll
bindings:
  - origin: mapped
    form: mathlib4
    template: (($3).foldl $1 $2)
    arity: 3
    note: A left fold from the seed, as ours, so f(acc, element). The seedless two-argument form is not bound.
---
