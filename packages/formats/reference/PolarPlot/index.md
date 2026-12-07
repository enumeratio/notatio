---
name: PolarPlot
domain: Graphics
signature: PolarPlot(...)
summary: A curve r(theta) drawn in polar form over a range of angles; `Filled -> True` shades the enclosed region.
names:
  wolframIdentity: true
options:
  - Axes
  - Filled
  - PlotLabel
  - PlotPoints
  - PlotStyle
optionValues:
  Filled:
    - true
    - false
signatures:
  - call: PolarPlot(...)
    description: A curve r(theta) drawn in polar form over a range of angles; `Filled -> True` shades the enclosed region.
    library: enumeratio-formats
    type: (any*) -> any
---

`Filled` is ours: Wolfram's `PolarPlot` has no option that shades the inside of the curve (it has no `Filling`), and `PolarPlot(r, (theta, 0, 2 Pi), Filled -> True)` draws the enclosed region under the curve.
