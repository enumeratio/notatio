---
name: Graphics3D
domain: Graphics
signature: Graphics3D(primitives, options)
summary: Primitives drawn in space, each styled by the directives before it.
names:
  wolframIdentity: true
attributes:
  - HoldAll
options:
  - Axes
  - AxesLabel
  - Boxed
  - Caption
  - Clock
  - Closed
  - ColorFunction
  - Lighting
  - Phase
  - PlotLabel
  - PlotLegends
  - ScalingFunctions
  - Spin
  - Torus
  - ViewPoint
  - Zoom
signatures:
  - call: Graphics3D(primitives, options)
    description: Primitives drawn in space, each styled by the directives before it.
    library: enumeratio-formats
    type: (any*) -> any
seeAlso:
  - Graphics
  - Cuboid
  - Line
  - Plot3D
---

The primitives are `Point`, `Line`, `Arrow`, `Polygon`, `Triangle`, `Text`, and the solids `Cuboid`,
`Parallelepiped`, `Tetrahedron`, `Hexahedron`, `Prism`, `Pyramid` and `Polyhedron`, and the round ones
`Sphere`, `Ball`, `Ellipsoid`, `Cylinder`, `Cone` and `Tube`, alone or in a list. A directive
(`Red`, `Opacity(0.6)`, `Thick`, `PointSize(0.03)`, `EdgeForm(…)`, `FaceForm(…)`) holds for the
primitives after it in its list. `Translate`, `Rotate` (an angle and an axis), `Scale` and
`GeometricTransformation` (a matrix) move what they hold, and `GraphicsComplex(points, primitives)`
names its points by number. The figure is drawn at true scale, in a cube that holds it; `Boxed -> False`
leaves the frame out. A face is shaded by how it faces a fixed light.

A round primitive is a smooth mesh, welded at its seams and lit by its normals; `EdgeForm` does not
outline it. A primitive that is not read (`Disk`, `Inset`, `Texture`, `BSplineSurface`, `InfinitePlane`) is named
under the figure.

A lone `Line` whose points are an expression is a curve the page evaluates:
`Graphics3D(Line(KnotCurve(TorusKnot(2, 3))), Closed -> True)`. The nearer strand passes in front of
the farther, and color runs along the parameter (`ColorFunction -> "Viridis"` changes the gradient).
`Torus -> (2, 1)` draws the tube the curve lies on, faintly behind it, and `Clock -> True` sends a
marker along the curve with the page's clock.

`ViewPoint` is the direction the viewer looks from (a triple, or `Top`, `Front` and the like; the camera is orthographic, so the distance does not count), and `AxesLabel` names the axes. `Zoom` is ours; `Closed` is ours too, as a
knot is a loop and Wolfram repeats the first point. Wolfram draws no axes around a `Graphics3D`
unless asked; ours labels the box's ranges, and `Axes -> False` leaves them out with the box.

`Spin -> True` turns the view on its own, `Caption` is a line under the figure, and `Phase` pins the clock's marker at a place along the curve, from 0 to 1; all three are ours. An option the record does not list is said, not read.
