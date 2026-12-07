---
name: ListPlot3D
domain: Graphics
signature: ListPlot3D(...)
summary: A surface through a grid of heights or a set of points.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - BoxRatios
  - Boxed
  - ClippingStyle
  - ColorFunction
  - ColorFunctionScaling
  - Filling
  - FillingStyle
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
  - ScalingFunctions
  - ViewPoint
signatures:
  - call: ListPlot3D(...)
    description: A surface through a grid of heights or a set of points.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPlot3D(rows)` draws the surface through a matrix of heights, and a list of triples `(x, y, z)` is binned onto a grid of `PlotPoints` cells a side and joined into a surface; `ListPointPlot3D` draws them as a scatter instead. `Mesh` draws lines through the data (`Full`, `All`, a count or a pair of counts; none by default) in the look `MeshStyle` gives, `PlotRange` cuts the surface at a window as `Plot3D`'s does, `PlotStyle` colors it, `ColorFunction` names a gradient by height or is a function of the node, `(x, y, z)` as the data's indices and heights, scaled to 0..1 (a color, or a number placed on the gradient; `ColorFunctionScaling -> False` gives them as they are), `MeshFunctions` draws the level sets of such functions in place of the lines through the data, and `ViewPoint`, `BoxRatios`, `Boxed` and `AxesLabel` set the view and the box as on `Plot3D`.
