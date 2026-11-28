---
name: GeometricTransformation
domain: Graphics
signature: GeometricTransformation(g, m)
summary: "Wolfram's GeometricTransformation, held inert: the primitives g with every point sent through the matrix m, or through [m, v]: the matrix, then a shift."
names:
  wolframIdentity: true
seeAlso:
  - Rotate
  - Translate
  - Scale
signatures:
  - call: GeometricTransformation(g, m)
    description: "Wolfram's GeometricTransformation, held inert: the primitives g with every point sent through the matrix m, or through [m, v]: the matrix, then a shift."
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`, with a 3 by 3 matrix.
