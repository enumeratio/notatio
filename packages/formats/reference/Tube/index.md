---
name: Tube
domain: Graphics
signature: Tube([p1, …], r)
summary: A circle of radius r swept along a polyline, with rounded ends.
names:
  wolframIdentity: true
seeAlso:
  - Cylinder
  - Sphere
  - Line
signatures:
  - call: Tube([p1, …], r)
    description: A circle of radius r swept along a polyline, with rounded ends.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: a circle of the radius swept along a polyline, with a rounded end (half a sphere) at each end, lit by the one light. The circle is carried by parallel transport, so the tube does not twist, and at a bend it keeps its width. `Tube()` is the one of radius 1 along the segment from `(0, 0, -1)` to `(0, 0, 1)`; a list of polylines draws one tube on each.
