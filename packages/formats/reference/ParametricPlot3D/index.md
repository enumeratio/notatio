---
name: ParametricPlot3D
domain: Graphics
signature: ParametricPlot3D(...)
summary: A surface or a curve in space from parametric components.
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
  - call: ParametricPlot3D(...)
    description: A surface or a curve in space from parametric components.
    library: enumeratio-formats
    type: (any*) -> any
---

`ParametricPlot3D((x, y, z), (u, a, b), (v, c, d))` draws the surface the three components trace as `u` and `v` run over their ranges, and `ParametricPlot3D((x, y, z), (t, a, b))` with one parameter draws a curve in space, which `ColorFunction` colors along its length as a function of `(x, y, z, u)`. `Mesh` sets the lines of constant `u` and `v` (a count, a pair of counts, `None` or `All`) in the look `MeshStyle` gives, `PlotPoints` the samples along each, `PlotRange` a window the surface is cut at, `ViewPoint` the direction the viewer looks from, `Boxed` and `AxesLabel` the box's outline and axis names, `BoxRatios` the shape of the box (`Automatic` is true scale), `PlotStyle` the one color every face takes (a blue, lit, by default), and `ColorFunction` a gradient name (applied to the height) or the name of an argument (`"x"`, `"z"`, `"u"`) to color by, scaled to 0 to 1, in place of the one color. `Gpu -> n` evaluates the grid on the graphics card and, where `PlotPoints` is absent, is the grid side (`Gpu -> True` is 120); with both, `PlotPoints` is the grid and `Gpu` only chooses where it is evaluated.

`PlotLegends -> True` (or `Automatic`) draws a key of the heights a gradient's colors stand for, where `ColorFunction` names the gradient and no `PlotStyle` is set, as on a `Plot3D`. A surface in one color or colored by a function of the point, a curve, and a list of names are reported, not drawn.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
