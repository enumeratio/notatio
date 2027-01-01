---
name: BarChart3D
domain: Graphics
signature: BarChart3D(...)
summary: A matrix as bars on a grid.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - BarSpacing
  - Boxed
  - Caption
  - ChartLabels
  - ColorFunction
  - Lighting
  - PlotLabel
  - PlotLegends
  - PlotRange
  - ScalingFunctions
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: BarChart3D(...)
    description: A matrix as bars on a grid.
    library: enumeratio-formats
    type: (any*) -> any
---

`BarChart3D(rows)` draws one bar for each entry of a matrix, and a flat list is a single row. `ColorFunction` names the gradient, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.

`ChartLabels -> [rows, columns]` names the categories along the two near floor edges, either side `None`, and a single list names the columns. `BarSpacing -> s` is the space between neighboring bars as a fraction of a bar's width (`None` for bars that touch); Wolfram's named sizes and its `(s, sg)` pair are not read. `PlotRange -> (zmin, zmax)` pins the heights the box spans.

`PlotLegends -> True` (or `Automatic`) draws a key of the heights the bars' colors stand for, as on a surface. The bars are colored by height and not by series, so a list of names and a `Placed` legend are reported, not drawn.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
