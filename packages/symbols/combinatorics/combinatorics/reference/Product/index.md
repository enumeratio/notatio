---
name: Product
domain: Collections
signature: Product(collection)
summary: The product of all elements in the collection.
signatures:
  - call: Product(collection)
    description: the product of all elements in the collection.
  - call: Product(body, Tuple(index, lo, hi))
    description: a symbolic product over a range, closed-form whenever `body` is a power of the index (a factorial power) or a power WITH the index in the exponent (folds to a single power via a closed-form sum of the exponent); nested `Tuple` clauses reduce inner-first, so an inner limit depending on the outer index still closes. With `hi = PositiveInfinity` and `body` a ratio of polynomials in the index of equal degree and leading coefficient, closes via a Gamma-function product over the roots whenever those roots are exact (rational, Gaussian, or a quadratic surd) and the series converges; declines otherwise.
    library: enumeratio-combinatorics
    type: (any, tuple*) -> number
    overrides: compute-engine
  - call: Product(body, Tuple(index))
    description: an index with neither bound stays unevaluated (an indefinite product is defined only up to a constant), where compute-engine read it as a degenerate range.
    library: enumeratio-analytic
    type: (any, tuple*) -> number
    overrides: compute-engine
  - call: Product(collection)
    description: The product of all elements in the collection.
    library: enumeratio-evaluation
    type: (any, tuple*) -> number
    overrides: compute-engine
  - call: Product(finset)
    description: the product of the members of a [[Finset]], 1 for the empty one.
    library: enumeratio-combinatorics
    type: (any, tuple*) -> number
    overrides: compute-engine
    on:
      - Finset
seeAlso:
  - Length
names:
  wolframIdentity: true
attributes:
  - HoldAll
bindings:
  - origin: mapped
    form: sage
    template: product($1, $2)
    arity: 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: sympy
    template: product($1, $2)
    arity: 2
    checked:
      version: 1.14.0
      on: 2026-10-28
  - origin: mapped
    form: mathlib4
    template: ((Finset.Icc $2 $3).prod $1)
    arity: 3
    note: As Sum; an empty range is 1, as ours.
---

- The empty product is 1 by convention, matching $Factorial(0)$. See [[Factorial]].
- The product of $1$ through $n$ is $n!$: $Product(Range(1, n)) = Factorial(n)$.
- Applies $\mathrm{Times}$ across the list's elements (the product of a list).
- Forces evaluation of a lazy collection like [[Range]], which otherwise stays unevaluated on its own.
- A symbolic bound closes in two general shapes: $\prod i^m = (\prod i)^m$ for $m$ free of the index (a factorial power), and $\prod c^{f(i)} = c^{\sum f(i)}$ for $c$ free of the index, the sum found by Faulhaber's formula for any polynomial $f$. A product with more than one `Tuple` clause reduces inner-first, so a triangular product (an inner limit depending on the outer index) closes too, once the inner reduction leaves a shape the outer sum recognises.
- An infinite product $\prod_{k=k_0}^{\infty} P(k)/Q(k)$, for $P$ and $Q$ polynomials of equal degree and equal leading coefficient, factors both over $\mathbb{C}$ and rewrites the ratio as a Gamma-function product via the Pochhammer identity $\prod_{k=k_0}^{N}(k-a) = \Gamma(N+1-a)/\Gamma(k_0-a)$; the series converges exactly when the roots' sums agree, which cancels the $N \to \infty$ tail. Each factor then closes either straight to a factorial (a real integer root) or, paired with its negation, via Gamma recursion and the reflection formula $\Gamma(z)\Gamma(1-z) = \pi/\sin(\pi z)$. Roots come from `Factor`'s own linear and irreducible-quadratic pieces (rational, Gaussian, or quadratic-surd only); anything past that -- an unresolved root, a pole, or an unpaired leftover -- leaves the product unevaluated rather than guess.
