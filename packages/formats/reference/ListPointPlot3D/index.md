---
name: ListPointPlot3D
domain: Graphics
signature: ListPointPlot3D(...)
summary: Triples (x, y, z) as points in space.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - PlotLabel
  - ScalingFunctions
signatures:
  - call: ListPointPlot3D(...)
    description: Triples (x, y, z) as points in space.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPointPlot3D(points)` draws a list of triples `(x, y, z)` as points, nearer ones larger; `ListPlot3D` joins them into a surface instead. `ColorFunction` names the gradient.
