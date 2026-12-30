---
name: VectorPlot
domain: Graphics
signature: VectorPlot(...)
summary: A vector field as a grid of arrows.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - Label
  - Legend
  - N
  - PlotLabel
  - PlotLegends
  - VectorColorFunction
  - VectorColorFunctionScaling
  - VectorPoints
  - VectorScaling
  - XLabel
  - YLabel
signatures:
  - call: VectorPlot(...)
    description: A vector field as a grid of arrows.
    library: enumeratio-formats
    type: (any*) -> any
---

`VectorPlot((fx, fy), (x, a, b), (y, c, d))` draws an arrow at each grid point pointing along the field there, colored by its length. `ColorFunction` names the gradient, and `PlotLegends -> Automatic` adds a color bar for it.
`VectorColorFunction` is `None` for one color, a gradient's name, or a function of each arrow's `(x, y, vx, vy, norm)`, scaled
to 0..1 over the figure unless `VectorColorFunctionScaling -> False`.

`Label` and `Legend` are our own names for `PlotLabel` and `PlotLegends`, `N` is one count for both sides of the grid, as `VectorPoints -> n` is, and `Axes -> "false"` leaves the axes out.
