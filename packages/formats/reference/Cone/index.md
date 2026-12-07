---
name: Cone
domain: Graphics
signature: Cone([p1, p2], r)
summary: The solid with its base of radius r about p1 and its apex at p2.
names:
  wolframIdentity: true
seeAlso:
  - Cylinder
  - Tube
  - Sphere
signatures:
  - call: Cone([p1, p2], r)
    description: The solid with its base of radius r about p1 and its apex at p2.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: a solid, drawn as its side and its flat base, each lit by the one light. The base is about the first point and the apex is the second. `Cone()` is the one of radius 1 from `(0, 0, -1)` to `(0, 0, 1)`; a list of axes draws one cone on each.
