---
name: Ball
domain: Graphics
signature: Ball(c, r)
summary: The solid ball of radius r about c.
names:
  wolframIdentity: true
seeAlso:
  - Sphere
  - Ellipsoid
signatures:
  - call: Ball(c, r)
    description: The solid ball of radius r about c.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: the solid, drawn as its surface like a `Sphere`. `Ball()` is the unit ball at the origin, `Ball(c)` has radius 1, and a list of centers draws one ball at each.
