---
name: BarChart3D
domain: Graphics
signature: BarChart3D(...)
summary: A matrix as bars on a grid.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - Boxed
  - ColorFunction
  - Lighting
  - PlotLabel
  - PlotLegends
  - ScalingFunctions
  - ViewPoint
signatures:
  - call: BarChart3D(...)
    description: A matrix as bars on a grid.
    library: enumeratio-formats
    type: (any*) -> any
---

`BarChart3D(rows)` draws one bar for each entry of a matrix, and a flat list is a single row. `ColorFunction` names the gradient, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.
