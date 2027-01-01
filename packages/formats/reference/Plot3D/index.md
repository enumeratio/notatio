---
name: Plot3D
domain: Graphics
signature: Plot3D(...)
summary: A function of two variables as a surface.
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
  - Filling
  - FillingStyle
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
  - ScalingFunctions
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: Plot3D(...)
    description: A function of two variables as a surface.
    library: enumeratio-formats
    type: (any*) -> any
---

`Plot3D(f, (x, a, b), (y, c, d))` draws the surface `z = f(x, y)`, and a list of expressions draws one surface each, lit, with `Mesh -> 15` lines of constant `x` and `y` each way (`None`, a count, a pair of counts or `All`; `MeshStyle` is their look). `PlotPoints` is the samples along each variable, `PlotRange` a window for the height or for the three axes (`Automatic` drops outliers, `All` keeps every sample) and what leaves it is cut at the box, `PlotStyle` the color and opacity of the surface, `ColorFunction` a gradient by height and `PlotLegends -> True` its color bar. `ViewPoint` is the direction the viewer looks from (a triple, or `Top`, `Front` and the like), `BoxRatios` the sides of the box, `Boxed -> False` leaves out the floor's outline, `AxesLabel` names the axes, and `Gpu -> True` evaluates on the graphics card.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
