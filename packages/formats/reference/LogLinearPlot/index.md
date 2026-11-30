---
name: LogLinearPlot
domain: Graphics
signature: LogLinearPlot(...)
summary: Wolfram's own LogLinearPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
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
  - call: LogLinearPlot(...)
    description: Wolfram's own LogLinearPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

`Plot` with a log x axis: a logarithm draws as a straight line, and the curve is sampled evenly in `Log(x)`, so every decade gets its share of points. Every option of `Plot` passes through.
