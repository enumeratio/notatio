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
  - ColorFunction
  - Lighting
  - PlotLabel
  - PlotStyle
  - ScalingFunctions
  - ViewPoint
signatures:
  - call: ListPointPlot3D(...)
    description: Triples (x, y, z) as points in space.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPointPlot3D(points)` draws a list of triples `(x, y, z)` as points, nearer ones larger; `ListPlot3D` joins them into a surface instead. The points are one color, `PlotStyle`'s or a default that reads on a light and a dark page; `ColorFunction` names a gradient to color them by height, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.
