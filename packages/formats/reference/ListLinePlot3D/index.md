---
name: ListLinePlot3D
domain: Graphics
signature: ListLinePlot3D(...)
summary: Triples (x, y, z) joined in order as a line in space.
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
  - call: ListLinePlot3D(...)
    description: Triples (x, y, z) joined in order as a line in space.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListLinePlot3D(points)` joins a list of triples `(x, y, z)` in order, and a list of such lists draws one line each, in colors that tell them apart; `ListPointPlot3D` marks the points alone. A line is one color, `PlotStyle`'s or a default that reads on a light and a dark page; `ColorFunction` names a gradient to color it by height, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.
