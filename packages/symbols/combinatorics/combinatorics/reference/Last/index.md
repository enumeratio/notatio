---
name: Last
domain: Collections
signature: Last(collection)
summary: The last element of a collection.
signatures:
  - call: Last(collection)
    description: the last element of the collection.
  - call: Last(collection, default)
    description: "`default` when the collection is empty, instead of the last element."
    library: enumeratio-combinatorics
    type: "((any, any?) -> any) & ((xs: indexed_collection<any> | tuple, default: any?) -> any)"
    overrides: compute-engine
  - call: Last(expr)
    description: the last operand of any expression, not just a collection.
    library: enumeratio-combinatorics
seeAlso:
  - First
  - At
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mathlib4
    template: (($1)[(($1).length - 1)]'(by decide +kernel))
    arity: 1
    note: The last element of a list; an empty list fails to elaborate (ours is Missing) rather than defaulting, and so does an expression that is not a list.
---

- $Last(c) = At(c, -1)$. See [[At]].
- Positional indexing from the front (index 1) and back (negative indices).
- Complements [[First]] for the other end of a collection.
- A second argument supplies a default for an empty collection, instead of $Missing$.
- Works on the operands of any expression, not just a collection's elements.
