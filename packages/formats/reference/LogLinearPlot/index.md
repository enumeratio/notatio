---
name: LogLinearPlot
domain: Graphics
signature: LogLinearPlot(...)
summary: "A function drawn with a log x axis, sampled evenly in `Log(x)`: a logarithm draws as a straight line. It takes the options of `Plot`."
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
  - call: LogLinearPlot(...)
    description: "A function drawn with a log x axis, sampled evenly in `Log(x)`: a logarithm draws as a straight line. It takes the options of `Plot`."
    library: enumeratio-formats
    type: (any*) -> any
---

`Plot` with a log x axis: a logarithm draws as a straight line, and the curve is sampled evenly in `Log(x)`, so every decade gets its share of points. Every option of `Plot` passes through.
