---
name: ListLogPlot
domain: Graphics
signature: ListLogPlot(...)
summary: Wolfram's own ListLogPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesLabel
  - AxesOrigin
  - Epilog
  - Filling
  - FillingStyle
  - Frame
  - GridLines
  - PlotLabel
  - PlotLabels
  - PlotLegends
  - PlotRange
  - PlotRangePadding
  - PlotStyle
  - Prolog
  - ScalingFunctions
  - Ticks
signatures:
  - call: ListLogPlot(...)
    description: Wolfram's own ListLogPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPlot` with a log y axis: a geometric sequence draws as points on a line. Every option of `ListPlot` passes through.
