---
name: PolarPlot
domain: Graphics
signature: PolarPlot(...)
summary: Wolfram's own PolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesOrigin
  - Filled
  - Frame
  - GridLines
  - PlotLabel
  - PlotPoints
  - PlotRange
  - PlotRangePadding
  - PlotStyle
  - PolarAxes
  - PolarGridLines
  - Ticks
optionValues:
  Filled:
    - true
    - false
signatures:
  - call: PolarPlot(...)
    description: Wolfram's own PolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

A polar plot is drawn as `Plot` and `ParametricPlot` are: Cartesian axes and ticks, the data's own extent as the window, and equal scales (`AspectRatio -> Automatic`). `PolarAxes -> True` adds the polar grid (rings, 30-degree spokes and the outer radius) under them, and `PolarGridLines -> Automatic` (or a list of radii) the faint rings and spokes alone; both default to off, as Wolfram's do.

`Filled` is ours: Wolfram's `PolarPlot` has no option that shades the inside of the curve (it has no `Filling`), and `PolarPlot(r, (theta, 0, 2 Pi), Filled -> True)` draws the enclosed region under the curve.
