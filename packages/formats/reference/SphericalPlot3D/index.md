---
name: SphericalPlot3D
domain: Graphics
signature: SphericalPlot3D(...)
summary: A radius given by the polar and azimuthal angles, as a surface.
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
  - call: SphericalPlot3D(...)
    description: A radius given by the polar and azimuthal angles, as a surface.
    library: enumeratio-formats
    type: (any*) -> any
---

`SphericalPlot3D(r, (θ, a, b), (φ, c, d))` draws the surface at distance `r` from the origin in the direction with polar angle `θ` (from the pole) and azimuth `φ`; `SphericalPlot3D(r, θ, φ)` takes the whole sphere. It takes the options of `ParametricPlot3D`, and `ColorFunction -> "r"` colors by the distance from the origin. `Gpu -> n` evaluates the grid on the graphics card and, where `PlotPoints` is absent, is the grid side (`Gpu -> True` is 120); with both, `PlotPoints` is the grid and `Gpu` only chooses where it is evaluated.

`PlotLegends -> True` (or `Automatic`) draws a key of the heights where `ColorFunction` names a gradient, as on `ParametricPlot3D`.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
