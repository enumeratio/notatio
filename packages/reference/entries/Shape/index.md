---
name: Shape
domain: Compute engine
signature: Shape(value) -> tuple
summary: Return the shape tuple of an expression.
signatures:
  - call: Shape(value) -> tuple
    description: as compute-engine declares it
  - call: Shape(value) -> tuple
    description: Return the shape tuple of an expression.
    library: enumeratio-combinatorics
    type: ((plane_partition) -> integer_partition) & ((semistandard_tableau) -> integer_partition) & ((set_partition) -> integer_partition) & ((standard_tableau) -> integer_partition)
    overrides: compute-engine
    on:
      - PlanePartition
      - SemistandardTableau
      - SetPartition
      - StandardTableau
names:
  wolfram: Dimensions
stub: engine
mapOn:
  - PlanePartition
  - SemistandardTableau
  - SetPartition
  - StandardTableau
---
