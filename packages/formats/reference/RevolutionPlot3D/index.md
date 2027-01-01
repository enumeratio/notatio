---
name: RevolutionPlot3D
domain: Graphics
signature: RevolutionPlot3D(...)
summary: A curve turned about the z axis into a surface.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - BoxRatios
  - Boxed
  - Caption
  - ClippingStyle
  - ColorFunction
  - ColorFunctionScaling
  - Exclusions
  - Gpu
  - Lighting
  - Mesh
  - MeshFunctions
  - MeshShading
  - MeshStyle
  - PlotLabel
  - PlotLegends
  - PlotPoints
  - PlotRange
  - PlotStyle
  - RegionFunction
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: RevolutionPlot3D(...)
    description: A curve turned about the z axis into a surface.
    library: enumeratio-formats
    type: (any*) -> any
---

`RevolutionPlot3D(f, (t, a, b))` turns the curve `z = f(t)` about the z axis, and `RevolutionPlot3D((r, h), (t, a, b))` the curve with radius `r(t)` at height `h(t)`; a third argument `(θ, c, d)` limits the angle. It takes the options of `ParametricPlot3D`, and `ColorFunction -> "r"` colors by the distance from the axis. `Gpu -> n` evaluates the grid on the graphics card and, where `PlotPoints` is absent, is the grid side (`Gpu -> True` is 120); with both, `PlotPoints` is the grid and `Gpu` only chooses where it is evaluated.

`PlotLegends -> True` (or `Automatic`) draws a key of the heights where `ColorFunction` names a gradient, as on `ParametricPlot3D`.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
