---
name: LogLogPlot
domain: Graphics
signature: LogLogPlot(...)
summary: Wolfram's own LogLogPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesLabel
  - AxesOrigin
  - ColorFunction
  - Epilog
  - Exclusions
  - Filling
  - FillingStyle
  - Frame
  - GridLines
  - MaxRecursion
  - PlotLabel
  - PlotLabels
  - PlotLegends
  - PlotPoints
  - PlotRange
  - PlotRangePadding
  - PlotStyle
  - Prolog
  - ScalingFunctions
  - Ticks
optionValues:
  ScalingFunctions:
    - Linear
    - Log
    - Log10
    - Log2
    - Sqrt
  GridLines:
    - true
    - false
  Filling:
    - true
    - false
signatures:
  - call: LogLogPlot(...)
    description: Wolfram's own LogLogPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

`Plot` with log x and log y axes: a power law draws as a straight line, and the curve is sampled evenly in `Log(x)`. Every option of `Plot` passes through.
