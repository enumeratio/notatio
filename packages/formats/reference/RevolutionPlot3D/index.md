---
name: RevolutionPlot3D
domain: Graphics
signature: RevolutionPlot3D(...)
summary: A curve turned about the z axis into a surface.
names:
  wolframIdentity: true
options:
  - Axes
  - BoxRatios
  - ColorFunction
  - Gpu
  - Mesh
  - PlotLabel
  - PlotPoints
  - PlotStyle
signatures:
  - call: RevolutionPlot3D(...)
    description: A curve turned about the z axis into a surface.
    library: enumeratio-formats
    type: (any*) -> any
---

`RevolutionPlot3D(f, (t, a, b))` turns the curve `z = f(t)` about the z axis, and `RevolutionPlot3D((r, h), (t, a, b))` the curve with radius `r(t)` at height `h(t)`; a third argument `(θ, c, d)` limits the angle. It takes the options of `ParametricPlot3D`, and `"r"` colors by the distance from the axis.
