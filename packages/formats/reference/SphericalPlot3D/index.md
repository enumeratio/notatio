---
name: SphericalPlot3D
domain: Graphics
signature: SphericalPlot3D(...)
summary: A radius given by the polar and azimuthal angles, as a surface.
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
  - call: SphericalPlot3D(...)
    description: A radius given by the polar and azimuthal angles, as a surface.
    library: enumeratio-formats
    type: (any*) -> any
---

`SphericalPlot3D(r, (θ, a, b), (φ, c, d))` draws the surface at distance `r` from the origin in the direction with polar angle `θ` (from the pole) and azimuth `φ`; `SphericalPlot3D(r, θ, φ)` takes the whole sphere. It takes the options of `ParametricPlot3D`, and `"r"` colors by the distance from the origin.
