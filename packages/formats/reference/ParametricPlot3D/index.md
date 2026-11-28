---
name: ParametricPlot3D
domain: Graphics
signature: ParametricPlot3D(...)
summary: A surface or a curve in space from parametric components.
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
  - call: ParametricPlot3D(...)
    description: A surface or a curve in space from parametric components.
    library: enumeratio-formats
    type: (any*) -> any
---

`ParametricPlot3D((x, y, z), (u, a, b), (v, c, d))` draws the surface the three components trace as `u` and `v` run over their ranges, and `ParametricPlot3D((x, y, z), (t, a, b))` with one parameter draws a curve in space. `Mesh` sets the lines of constant `u` and `v`, `PlotPoints` the samples along each, `BoxRatios` the shape of the box (`Automatic` is true scale), `PlotStyle` one color for every face, and `ColorFunction` a gradient and the argument (`"x"`, `"z"`, `"u"`) it colors by.
