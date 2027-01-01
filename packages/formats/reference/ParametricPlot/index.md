---
name: ParametricPlot
domain: Graphics
signature: ParametricPlot(...)
summary: A curve (x(t), y(t)) drawn as t runs over a range; it takes the plot options.
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesLabel
  - AxesOrigin
  - Discrete
  - Epilog
  - Frame
  - GridLines
  - Mode
  - PlotLabel
  - PlotPoints
  - PlotRange
  - PlotRangePadding
  - PlotStyle
  - Prolog
  - Ticks
signatures:
  - call: ParametricPlot(...)
    description: A curve (x(t), y(t)) drawn as t runs over a range; it takes the plot options.
    library: enumeratio-formats
    type: (any*) -> any
---

`Mode -> "points"` and `Discrete -> "set1"` are ours: the first draws the samples as dots with no line through them, the second names the indexed scheme the curves take their colors from. An option the record does not list is said, not read.
