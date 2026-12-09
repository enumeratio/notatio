---
name: PolarPlot
domain: Graphics
signature: PolarPlot(...)
summary: A curve r(theta) drawn in polar form over a range of angles; `Filled -> True` shades the enclosed region.
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesOrigin
  - Filled
  - Frame
  - GridLines
  - MaxRecursion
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
    description: A curve r(theta) drawn in polar form over a range of angles; `Filled -> True` shades the enclosed region.
    library: enumeratio-formats
    type: (any*) -> any
---

A polar plot is drawn as `Plot` and `ParametricPlot` are: Cartesian axes and ticks, the data's own extent as the window, and equal scales (`AspectRatio -> Automatic`). `PolarGridLines -> {angles, radii}` draws faint spokes at the angles and rings at the radii, each list `Automatic` (spokes every 15 degrees, rings at nice radii) or `None` or listed; `PolarGridLines -> Automatic` is both automatic. A bare list is no grid and is reported, as Wolfram's `PolarAxes::polargrid` says. `PolarAxes -> True` draws that grid with its radii written, turns the Cartesian axes off (unless `Axes -> True`) and shows a square window out to the first ring past the largest radius. Both default to off, as Wolfram's do.

`PlotPoints` is the angles sampled before refinement, and the curve is then sampled again where it bends, as `Plot`'s is (`MaxRecursion` bounds the halving).

`Filled` is ours: Wolfram's `PolarPlot` has no option that shades the inside of the curve (it has no `Filling`), and `PolarPlot(r, (theta, 0, 2 Pi), Filled -> True)` draws the enclosed region under the curve.
