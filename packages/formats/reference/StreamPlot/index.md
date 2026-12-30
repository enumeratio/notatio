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

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `StreamPoints -> n` is the count of seeds a side, `Steps` is ours and caps the steps a line takes each way from its seed (60 unless given), and `Axes -> "false"` leaves the axes out.
