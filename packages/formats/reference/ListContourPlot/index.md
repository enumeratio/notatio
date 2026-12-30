---
name: ListContourPlot
domain: Graphics
signature: ListContourPlot(...)
summary: Contours of a grid of values.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - ContourLines
  - ContourShading
  - ContourStyle
  - Contours
  - FrameLabel
  - Label
  - Legend
  - PlotLabel
  - PlotLegends
  - RegionFunction
  - XLabel
  - YLabel
signatures:
  - call: ListContourPlot(...)
    description: Contours of a grid of values.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListContourPlot(rows)` draws the levels of a matrix of numbers, row 0 at the bottom, the bands between them filled and each level's line over them. It takes `ContourPlot`'s options for levels and shading (`ContourShading -> False` or `None` leaves the lines alone, each in its level's color), and `ContourStyle` and `ContourLines` for its lines.

`Label` and `Legend` are our own names for `PlotLabel` and `PlotLegends`, and `Axes -> "false"` leaves the frame out.
