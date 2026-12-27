---
name: First
domain: Collections
signature: First(collection)
summary: The first element of a collection.
signatures:
  - call: First(collection)
    description: the first element of the collection.
  - call: First(collection, default)
    description: "`default` when the collection is empty, instead of the first element."
    library: enumeratio-combinatorics
    type: "((any, any?) -> any) & ((xs: indexed_collection<any> | tuple, default: any?) -> any)"
    overrides: compute-engine
  - call: First(expr)
    description: the first operand of any expression, not just a collection.
    library: enumeratio-combinatorics
seeAlso:
  - Last
  - At
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mathlib4
    template: (($1)[0]'(by decide +kernel))
    arity: 1
    note: The head of a list; an empty list fails to elaborate (ours is Missing) rather than defaulting, and so does an expression that is not a list.
---

- $First(c) = At(c, 1)$. See [[At]].
- Positional indexing from the front (index 1) and back (negative indices).
- On an empty collection with no default given, returns the symbol $Missing$ rather than raising an error.
- A second argument supplies a default for an empty collection, instead of $Missing$.
- Works on the operands of any expression, not just a collection's elements.
