---
name: Inverse
domain: Combinatorial maps
signature: Inverse(Permutation)
summary: "The inverse permutation: position of each value."
references:
  - system: wikipedia
    identity: Permutation#Composition of permutations
catalog:
  - system: findstat
    identity: Mp00066
    url: https://www.findstat.org/Mp00066
    on: Permutation
  - system: findstat
    identity: Mp00162
    url: https://www.findstat.org/Mp00162
    on: SignedPermutation
mapOn:
  - Permutation
  - SignedPermutation
signatures:
  - call: Inverse(Permutation)
    description: "The inverse permutation: position of each value."
    library: enumeratio-modular
    type: (expression<ModularMatrix> | matrix | string) -> expression<ModularMatrix> | matrix
    overrides: compute-engine
  - call: Inverse(Permutation)
    description: "The inverse permutation: position of each value."
    library: enumeratio-combinatorics
    type: ((permutation) -> permutation) & ((signed_permutation) -> signed_permutation)
    overrides: enumeratio-modular
    types:
      - permutation
      - signed_permutation
laws:
  - involution
  - graded:
      from: Permutations
      to: Permutations
    on: permutation
  - graded:
      from: SignedPermutations
      to: SignedPermutations
    on: signed_permutation
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sage
    template: "[list(r) for r in matrix($1).inverse().rows()]"
    arity: 1
    checked:
      version: "10.9"
      on: 2026-10-16
    note: The matrix inverse, for an operand that is not a permutation.
  - origin: mapped
    form: sage
    template: list(Permutation($1).inverse())
    arity: 1
    on: Permutation
    checked:
      version: "10.9"
      on: 2026-11-30
    note: The permutation inverse, 1-based in and out.
  - origin: mapped
    form: sage
    template: list(SignedPermutations(len($1))($1).inverse())
    arity: 1
    on: SignedPermutation
    checked:
      version: "10.9"
      on: 2026-11-30
    note: The signed permutation inverse, ±j to the position of j signed as the entry there.
  - origin: mapped
    form: wolfram
    template: With[{w = $1}, With[{p = Ordering[Abs[w]]}, p * Sign[w[[p]]]]]
    arity: 1
    on:
      - Permutation
      - SignedPermutation
    note: The position of each absolute value, signed as the entry there; for a permutation every sign is positive. Wolfram's `Inverse` of a list is a matrix inverse.
  - origin: mapped
    form: sympy
    template: "[_i + 1 for _i in (Permutation([_j - 1 for _j in $1]) ** -1).array_form]"
    arity: 1
    on:
      - Permutation
      - SignedPermutation
    checked:
      version: 1.14.0
      on: 2026-10-21
    note: The permutation inverse (`Permutation.__invert__`), 1-based in and out; not a matrix inverse.
---

- Takes a `Permutation` and returns a `Permutation` — a typed map, so a wrong carrier is a type error rather than a wrong answer.
- Also takes a `SignedPermutation`, returning a `SignedPermutation`: The inverse signed permutation: ±j goes to the position of j, signed as the entry there.
- FindStat's Mp00162.
