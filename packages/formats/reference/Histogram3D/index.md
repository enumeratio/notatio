---
name: Histogram3D
domain: Graphics
signature: Histogram3D(...)
summary: Pairs binned on a grid, a bar for each count.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - Boxed
  - Caption
  - ColorFunction
  - Lighting
  - PlotLabel
  - PlotLegends
  - ScalingFunctions
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: Histogram3D(...)
    description: Pairs binned on a grid, a bar for each count.
    library: enumeratio-formats
    type: (any*) -> any
---

`Histogram3D(pairs)` bins a list of pairs `(x, y)` on a grid and draws a bar for the number of pairs in each cell; `BarChart3D` draws a matrix you have already counted. A second argument is a count of bins for each variable, or a pair of them, and the edges fall on round numbers, so a count is the most bins asked for. Without one, each variable takes Wand's rule (Scott's below ten values), integer data bin on the half-integers, a bar to a value, and equal values share one bin. The bars stand on data x and y axes, each centered on its bin. A third argument scales the height: `"Count"`, `"Probability"` or `"PDF"`. `ColorFunction` names the gradient, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
