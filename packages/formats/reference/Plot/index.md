---
name: Plot
domain: Graphics
signature: Plot(...)
summary: One or more functions of x drawn over a range, as curves; it takes the plot options.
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
  - call: Plot(...)
    description: One or more functions of x drawn over a range, as curves; it takes the plot options.
    library: enumeratio-formats
    type: (any*) -> any
---
