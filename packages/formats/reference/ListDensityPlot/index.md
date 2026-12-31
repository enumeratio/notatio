---
name: ListDensityPlot
domain: Graphics
signature: ListDensityPlot(...)
summary: A grid of values as colored cells.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - Frame
  - FrameLabel
  - PlotLabel
  - PlotLegends
  - PlotRange
  - RegionFunction
signatures:
  - call: ListDensityPlot(...)
    description: A grid of values as colored cells.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListDensityPlot(rows)` colors one cell per entry of a matrix, row 0 at the bottom. It takes `DensityPlot`'s options for the gradient, the scale and the color bar.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `PlotRange -> (0, 30)` pins the scale. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
