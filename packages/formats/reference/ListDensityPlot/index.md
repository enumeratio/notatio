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
  - FrameLabel
  - Label
  - Legend
  - PlotLabel
  - PlotLegends
  - PlotRange
  - RegionFunction
  - XLabel
  - YLabel
  - ZRange
signatures:
  - call: ListDensityPlot(...)
    description: A grid of values as colored cells.
    library: enumeratio-formats
    type: (any*) -> any
---

`ListDensityPlot(rows)` colors one cell per entry of a matrix, row 0 at the bottom. It takes `DensityPlot`'s options for the gradient, the scale and the color bar.

`Label` and `Legend` are our own names for `PlotLabel` and `PlotLegends`, `ZRange -> "0,30"` pins the scale as `PlotRange -> (0, 30)` does, and `Axes -> "false"` leaves the frame out.
