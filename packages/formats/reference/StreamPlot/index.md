---
name: StreamPlot
domain: Graphics
signature: StreamPlot(...)
summary: The streamlines of a vector field.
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
  - Steps
  - StreamColorFunction
  - StreamColorFunctionScaling
  - StreamPoints
  - XLabel
  - YLabel
signatures:
  - call: StreamPlot(...)
    description: The streamlines of a vector field.
    library: enumeratio-formats
    type: (any*) -> any
---

`StreamPlot((fx, fy), (x, a, b), (y, c, d))` draws curves that follow the field, with arrowheads showing the direction. `ColorFunction` names the gradient, and `PlotLegends -> Automatic` adds a color bar for it.
`StreamColorFunction` is `None` for one color, a gradient's name, or a function of `(x, y, vx, vy, norm)` at a streamline's
seed, scaled to 0..1 over the figure unless `StreamColorFunctionScaling -> False`.

`Label` and `Legend` are our own names for `PlotLabel` and `PlotLegends`, `N` is `StreamPoints`, `Steps` caps the steps a line takes each way from its seed (60 unless given), and `Axes -> "false"` leaves the axes out.
