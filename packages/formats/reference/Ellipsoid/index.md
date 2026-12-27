---
name: Ellipsoid
domain: Graphics
signature: Ellipsoid(c, radii)
summary: The solid ellipsoid about c with the given semi-axes.
names:
  wolframIdentity: true
seeAlso:
  - Ball
  - Sphere
signatures:
  - call: Ellipsoid(c, radii)
    description: The solid ellipsoid about c with the given semi-axes.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: the solid with semi-axes `(r1, r2, r3)` along the coordinate axes, drawn as its surface. A 3 by 3 weight matrix `Σ` in place of the radii gives the solid `(x - c)ᵀ Σ⁻¹ (x - c) ≤ 1`, tilted; it has to be symmetric positive definite.
