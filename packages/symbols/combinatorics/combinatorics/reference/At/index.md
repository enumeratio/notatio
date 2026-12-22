---
name: At
domain: Collections
signature: At(collection, index)
summary: The element at the given position; a negative index counts from the end.
signatures:
  - call: At(collection, index)
    description: the element at `index`; a negative index counts from the end.
  - call: At(collection, [i1, i2, …])
    description: the elements at several positions at once.
  - call: At(collection, Range(start, end))
    description: a contiguous slice selected by a [[Range]].
  - call: At(collection, Span(i, j, step))
    description: a contiguous (or stepped) slice selected by a [[Span]], negative step included.
    library: enumeratio-combinatorics
    type: "(value: any, index: (boolean | character | expression<By> | function | indexed_collection<any> | number | set | string)+) -> unknown"
    overrides: compute-engine
  - call: At(matrix, rows, columns)
    description: the submatrix at the given rows and columns; `rows` (or `columns`) as `All` takes every row (or column).
    library: enumeratio-combinatorics
  - call: At(expr, index)
    description: a part of ANY expression, not just a collection's — the second term of a sum, say.
    library: enumeratio-combinatorics
seeAlso:
  - First
  - Last
  - IndexOf
  - Span
names:
  wolfram: Part
bindings:
  - origin: mapped
    form: mathlib4
    template: "(($1)[(if ($2 : ℤ) > 0 then (($2 : ℤ).toNat - 1) else ((($1).length : ℤ) + ($2 : ℤ)).toNat)]'(by decide +kernel))"
    arity: 2
    note: "One integer index into a list: 1-based, a negative one counting from the end. Index 0 (ours is the head), an out-of-range index (ours is NaN) and a span or index list fail to elaborate rather than defaulting."
---

- Negative indices count from the end: $At(c, -1)$ is the last element. See [[Last]].
- Chaining reaches into nested collections, like indexing a matrix row then column.
- An out-of-range index evaluates to $NaN$ over a collection of numbers and to $Missing$ over any other, rather than raising an error (compute-engine's rule, which every collection here follows).- Index 0 is the collection's own head, matching Wolfram's Part[c, 0] — compute-engine gave $NaN$ before.
- Positional element access, 1-based; negative indices count from the end.
- Two index lists at the row and column positions extract a submatrix; a $Span$ takes a contiguous (optionally stepped or reversed) slice.
- Works on the operands of any expression, not just a collection's — Wolfram's Part reaches into any head.
