---
name: Cylinder
domain: Graphics
signature: Cylinder([p1, p2], r)
summary: The solid of radius r on the axis from p1 to p2.
names:
  wolframIdentity: true
seeAlso:
  - Cone
  - Tube
  - Sphere
signatures:
  - call: Cylinder([p1, p2], r)
    description: The solid of radius r on the axis from p1 to p2.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: a solid, drawn as its side and its two flat ends, each lit by the one light. `Cylinder()` is the one of radius 1 on the axis from `(0, 0, -1)` to `(0, 0, 1)`; a list of axes draws one cylinder on each.
