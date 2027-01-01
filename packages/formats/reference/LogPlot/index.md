---
name: LogPlot
domain: Graphics
signature: LogPlot(...)
summary: "A function drawn with a log y axis: an exponential draws as a straight line. It takes the options of `Plot`."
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
  - call: LogPlot(...)
    description: "A function drawn with a log y axis: an exponential draws as a straight line. It takes the options of `Plot`."
    library: enumeratio-formats
    type: (any*) -> any
---

`Plot` with a log y axis: an exponential draws as a straight line. Every option of `Plot` passes through.
