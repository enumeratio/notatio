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
  - call: Plot(...)
    description: One or more functions of x drawn over a range, as curves; it takes the plot options.
    library: enumeratio-formats
    type: (any*) -> any
---

`Mode -> "points"` and `Discrete -> "set1"` are ours: the first draws the samples as dots with no line through them, the second names the indexed scheme the curves take their colors from. An option the record does not list is said, not read.
