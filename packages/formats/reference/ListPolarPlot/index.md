---
name: ListPolarPlot
domain: Graphics
signature: ListPolarPlot(...)
summary: Wolfram's own ListPolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
names:
  wolframIdentity: true
options:
  - AspectRatio
  - Axes
  - AxesOrigin
  - Closed
  - Frame
  - GridLines
  - Joined
  - PlotLabel
  - PlotMarkers
  - PlotRange
  - PlotRangePadding
  - PlotStyle
  - PolarAxes
  - PolarGridLines
  - Ticks
optionValues:
  Closed:
    - true
    - false
signatures:
  - call: ListPolarPlot(...)
    description: Wolfram's own ListPolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

A list is drawn as plain dots on Cartesian axes and ticks, with the data's own extent as the window and equal scales; `Joined -> True` joins them by a line (`PlotMarkers -> Automatic` keeps a dot at each point of a joined list). `PolarGridLines -> {angles, radii}` and `PolarAxes -> True` draw the polar grid as they do for `PolarPlot`: faint spokes and rings, then the radii written, no Cartesian axes and a square window out to the first ring past the largest radius.

`Closed` is ours: Wolfram has no option that joins the last point to the first, and `ListPolarPlot(points, Closed -> True)` draws the loop (`Closed -> False` is the default). `Closed -> True` adds the closing line to the dots without `Joined`.
