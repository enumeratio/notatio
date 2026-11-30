---
name: ListLogLogPlot
domain: Graphics
signature: ListLogLogPlot(...)
summary: Wolfram's own ListLogLogPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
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
  - call: ListLogLogPlot(...)
    description: Wolfram's own ListLogLogPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

`ListPlot` with log x and log y axes: a power law draws as points on a line. Every option of `ListPlot` passes through.
