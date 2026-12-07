---
name: ListPolarPlot
domain: Graphics
signature: ListPolarPlot(...)
summary: Wolfram's own ListPolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesOrigin
  - Closed
  - Frame
  - GridLines
  - PlotLabel
  - PlotMarkers
  - PlotRange
  - PlotRangePadding
  - PlotStyle
  - PolarAxes
  - PolarGridLines
  - Ticks
optionValues:
  Closed:
    - true
    - false
signatures:
  - call: ListPolarPlot(...)
    description: Wolfram's own ListPolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

The points are drawn on Cartesian axes and ticks, with the data's own extent as the window and equal scales. `PolarAxes -> True` adds the polar grid (rings, 30-degree spokes and the outer radius) under them, and `PolarGridLines -> Automatic` (or a list of radii) the faint rings and spokes alone; both default to off.

`Closed` is ours: Wolfram has no option that joins the last point to the first, and `ListPolarPlot(points, Closed -> True)` draws the loop (`Closed -> False` is the default).
