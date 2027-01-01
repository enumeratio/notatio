---
name: LogLogPlot
domain: Graphics
signature: LogLogPlot(...)
summary: "A function drawn with log x and log y axes, sampled evenly in `Log(x)`: a power law draws as a straight line. It takes the options of `Plot`."
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesLabel
  - AxesOrigin
  - ColorFunction
  - Discrete
  - Epilog
  - Exclusions
  - Filling
  - FillingStyle
  - Frame
  - GridLines
  - MaxRecursion
  - Mode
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
    description: "A function drawn with log x and log y axes, sampled evenly in `Log(x)`: a power law draws as a straight line. It takes the options of `Plot`."
    library: enumeratio-formats
    type: (any*) -> any
---

`Plot` with log x and log y axes: a power law draws as a straight line, and the curve is sampled evenly in `Log(x)`. Every option of `Plot` passes through.
