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

A polar plot is drawn as `Plot` and `ParametricPlot` are: Cartesian axes and ticks, the data's own extent as the window, and equal scales (`AspectRatio -> Automatic`). `PolarGridLines -> {angles, radii}` draws faint spokes at the angles and rings at the radii, each list `Automatic` (spokes every 15 degrees, rings at nice radii) or `None` or listed; `PolarGridLines -> Automatic` is both automatic. A bare list is no grid and is reported, as Wolfram's `PolarAxes::polargrid` says. `PolarAxes -> True` draws that grid with its radii written, turns the Cartesian axes off (unless `Axes -> True`) and shows a square window out to the first ring past the largest radius. Both default to off, as Wolfram's do.

`Filled` is ours: Wolfram's `PolarPlot` has no option that shades the inside of the curve (it has no `Filling`), and `PolarPlot(r, (theta, 0, 2 Pi), Filled -> True)` draws the enclosed region under the curve.
