---
name: Join
domain: Collections
signature: Join(a, b, …)
summary: The concatenation of the argument collections, in order.
signatures:
  - call: Join(a, b, …)
    description: the concatenation of the collections, in order.
  - call: Join(a, b, …, n)
    description: corresponding sublists n-1 levels down joined pairwise, instead of the top level.
    library: enumeratio-combinatorics
    type: "((T+) -> T where T: string) & (((collection<any> | tuple)*) -> collection) & (((character | collection<any> | tuple)*) -> collection) & ((collection<any>, collection<any>, integer) -> collection) & ((collection<any>, collection<any>, collection<any>, integer) -> collection) & ((collection<any>, collection<any>, collection<any>, collection<any>, integer) -> collection)"
    overrides: compute-engine
seeAlso:
  - Flatten
  - Append
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: mathlib4
    template: (($1) ++ ($2))
    arity: 2
    note: Two lists of one element type concatenated; a trailing level integer, or a non-list operand, fails to elaborate.
  - origin: mapped
    form: mathlib4
    template: (($1) ++ ($2) ++ ($3))
    arity: 3
    note: Three lists of one element type concatenated; a trailing level integer, or a non-list operand, fails to elaborate.
---

- $Join(A, B) = Flatten(\{A, B\}, 1)$. See [[Flatten]].
- The argument collections don't need to be $List$, but must all share the same head.
- A trailing integer argument joins at that level instead of the top level.
- See [[Append]] for adding a single element rather than concatenating collections.
