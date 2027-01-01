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
  - Caption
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
  - PlotRange
  - PlotStyle
  - ScalingFunctions
  - Spin
  - ViewPoint
  - Wireframe
  - Zoom
signatures:
  - call: ListPlot3D(...)
    description: A surface through a grid of heights or a set of points.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPlot3D(rows)` draws the surface through a matrix of heights, and a list of triples `(x, y, z)` is joined into a surface of the Delaunay triangles of their `(x, y)` (so a few points still draw one; fewer than three positions, or all on a line, draw nothing, and of triples at one position the first stands); `ListPointPlot3D` draws them as a scatter instead. `Mesh` draws lines through the data (`Full` and `All` the grid's lines or the triangles' edges, a count or a pair of counts; none by default) in the look `MeshStyle` gives, `PlotRange` cuts the surface at a window as `Plot3D`'s does, `PlotStyle` colors it, `ColorFunction` names a gradient by height or is a function of the node, `(x, y, z)` as the data's indices and heights, scaled to 0..1 (a color, a number placed on the gradient, or `Hue` or `RGBColor` alone, applied to the three; `ColorFunctionScaling -> False` gives them as they are), `MeshFunctions` draws the level sets of such functions in place of the lines through the data, and `ViewPoint`, `BoxRatios`, `Boxed` and `AxesLabel` set the view and the box as on `Plot3D`.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. So is `Wireframe -> True`, which draws the surface as its outlines only. An option the record does not list is said, not read.
