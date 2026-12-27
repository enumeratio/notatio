---
name: Polyhedron
domain: Graphics
signature: Polyhedron(points, faces)
summary: The solid bounded by the faces, each a list of point numbers.
names:
  wolframIdentity: true
seeAlso:
  - Tetrahedron
  - Pyramid
  - Polygon
signatures:
  - call: Polyhedron(points, faces)
    description: The solid bounded by the faces, each a list of point numbers.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D`: each face is a list of at least three point numbers, counted from 1, drawn flat. A face naming a point that is not there leaves the whole solid out. Faces with holes are not read.
