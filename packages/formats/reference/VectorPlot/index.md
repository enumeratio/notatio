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
  - Frame
  - FrameLabel
  - PlotLabel
  - PlotLegends
  - VectorColorFunction
  - VectorColorFunctionScaling
  - VectorPoints
  - VectorScaling
signatures:
  - call: VectorPlot(...)
    description: A vector field as a grid of arrows.
    library: enumeratio-formats
    type: (any*) -> any
---

`VectorPlot((fx, fy), (x, a, b), (y, c, d))` draws an arrow at each grid point pointing along the field there, colored by its length. `ColorFunction` names the gradient, and `PlotLegends -> Automatic` adds a color bar for it.
`VectorColorFunction` is `None` for one color, a gradient's name, or a function of each arrow's `(x, y, vx, vy, norm)`, scaled
to 0..1 over the figure unless `VectorColorFunctionScaling -> False`.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `VectorPoints -> n` is one count for both sides of the grid and `VectorPoints -> (nx, ny)` one for each. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
