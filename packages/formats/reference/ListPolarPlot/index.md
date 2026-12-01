---
name: ListPolarPlot
domain: Graphics
signature: ListPolarPlot(...)
summary: Wolfram's own ListPolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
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
    description: Wolfram's own ListPolarPlot, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---

`Closed` is ours: Wolfram has no option that joins the last point to the first, and `ListPolarPlot(points, Closed -> True)` draws the loop (`Closed -> False` is the default).
