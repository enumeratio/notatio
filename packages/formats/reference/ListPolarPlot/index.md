---
name: ListPolarPlot
domain: Graphics
signature: ListPolarPlot(...)
summary: A list of (angle, radius) points drawn in polar form; `Closed -> True` joins the last point to the first.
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
    description: A list of (angle, radius) points drawn in polar form; `Closed -> True` joins the last point to the first.
    library: enumeratio-formats
    type: (any*) -> any
---

A list is drawn as plain dots on Cartesian axes and ticks, with the data's own extent as the window and equal scales; `Joined -> True` joins them by a line (`PlotMarkers -> Automatic` keeps a dot at each point of a joined list). `PolarGridLines -> {angles, radii}` and `PolarAxes -> True` draw the polar grid as they do for `PolarPlot`: faint spokes and rings, then the radii written, no Cartesian axes and a square window out to the first ring past the largest radius.

`Closed` is ours: Wolfram has no option that joins the last point to the first, and `ListPolarPlot(points, Closed -> True)` draws the loop (`Closed -> False` is the default). `Closed -> True` adds the closing line to the dots without `Joined`.
