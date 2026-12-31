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
  - Frame
  - FrameLabel
  - PlotLabel
  - PlotLegends
  - RegionFunction
signatures:
  - call: ListContourPlot(...)
    description: Contours of a grid of values.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListContourPlot(rows)` draws the levels of a matrix of numbers, row 0 at the bottom, the bands between them filled and each level's line over them. It takes `ContourPlot`'s options for levels and shading (`ContourShading -> False` or `None` leaves the lines alone, each in its level's color), and `ContourStyle` and `ContourLines` for its lines.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
