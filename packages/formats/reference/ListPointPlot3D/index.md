---
name: ListPointPlot3D
domain: Graphics
signature: ListPointPlot3D(...)
summary: Triples (x, y, z) as points in space.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - Boxed
  - Caption
  - ColorFunction
  - DepthCue
  - Lighting
  - PlotLabel
  - PlotStyle
  - ScalingFunctions
  - Size
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: ListPointPlot3D(...)
    description: Triples (x, y, z) as points in space.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPointPlot3D(points)` draws a list of triples `(x, y, z)` as points, nearer ones larger; `ListPlot3D` joins them into a surface instead. The points are one color, `PlotStyle`'s or a default that reads on a light and a dark page; `ColorFunction` names a gradient to color them by height, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. So are `Size`, a point's size, and `DepthCue`, how much a far point shrinks and fades (`0` is not at all). An option the record does not list is said, not read.
