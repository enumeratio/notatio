---
name: MatrixExp
domain: Linear algebra
signature: MatrixExp(A)
summary: The matrix exponential $e^A = \sum_{k \ge 0} A^k / k!$, for a square matrix A.
signatures:
  - call: MatrixExp(A)
    description: the matrix exponential of the square matrix `A`.
    library: "@notatio/analytic"
    type: ((matrix) -> matrix) & ((matrix, list<number>) -> list<number>)
    overrides: compute-engine
  - call: MatrixExp(A, v)
    description: "$e^A v$: `A`'s matrix exponential applied to the vector `v`."
    library: "@notatio/analytic"
seeAlso:
  - Exp
  - MatrixPower
  - Inverse
  - Determinant
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sage
    template: "[list(r) for r in matrix(SR, $1).exp().rows()]"
    arity: 1
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sympy
    template: Matrix($1).exp().tolist()
    arity: 1
    checked:
      version: 1.14.0
      on: 2026-10-21
  - origin: mapped
    form: sympy
    template: list(Matrix($1).exp() * Matrix($2))
    arity: 2
    checked:
      version: 1.14.0
      on: 2026-10-21
    note: Applied to a vector, e^A v, flattened as ours is.
---

- NOT [[Exp]] of a matrix, which broadcasts element-wise instead -- see that entry's divergence note.
- Exact where the structure gives one: a diagonal A reduces to elementwise Exp on the diagonal; a 2×2 A reduces to a closed form in Cosh, Sinh and Sqrt of its trace and determinant (which also covers every 2×2 nilpotent and repeated-eigenvalue case, and -- written to recognize a provably negative discriminant -- every 2×2 rotation generator, in Cos and Sin instead); a nilpotent A of any size, with exact entries, reduces to its truncated Taylor series.
- Otherwise numeric only, produced under N(): scaling-and-squaring, in double precision.
- Rejects a non-square argument, same as [[MatrixRank]]'s siblings [[Inverse]], [[MatrixPower]], and [[Determinant]].
- MatrixExp(A, v) computes $e^A$ first (via whichever path above applies) and multiplies by `v`; it is not a matrix-free method, just a shorter call.
