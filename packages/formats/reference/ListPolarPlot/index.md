---
name: ListPolarPlot
domain: Graphics
signature: ListPolarPlot(...)
summary: A list of (angle, radius) points drawn in polar form; `Closed -> True` joins the last point to the first.
names:
  wolframIdentity: true
options:
  - Axes
  - Closed
  - PlotLabel
  - PlotMarkers
  - PlotStyle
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

`Closed` is ours: Wolfram has no option that joins the last point to the first, and `ListPolarPlot(points, Closed -> True)` draws the loop (`Closed -> False` is the default).
