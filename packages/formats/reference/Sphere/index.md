---
name: Sphere
domain: Graphics
signature: Sphere(c, r)
summary: A sphere with a center and a radius.
names:
  wolframIdentity: true
signatures:
  - call: Sphere(c, r)
    description: A sphere with a center and a radius.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: a surface of the radius about a centre, lit by the one light. `Sphere()` is the unit sphere at the origin, and a list of centres draws one sphere at each.
