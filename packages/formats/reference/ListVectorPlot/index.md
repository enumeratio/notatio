---
name: ListVectorPlot
domain: Graphics
signature: ListVectorPlot(data)
summary: A vector field given as data, drawn as arrows.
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
seeAlso:
  - VectorPlot
  - ListStreamPlot
signatures:
  - call: ListVectorPlot(data)
    description: A vector field given as data, drawn as arrows.
    library: enumeratio-formats
    type: (any*) -> any
---

The data is vectors at points, `[[(x, y), (vx, vy)], …]`, or a grid of vectors, `[[(vx, vy), …], …]`,
its rows up the page and its columns across, at the whole numbers from 1. A list in which every
entry is a pair of pairs is read as vectors at points.

Between the samples the field is interpolated: bilinearly on a grid, and from points by the average
weighted by inverse squared distance, which is ours (Wolfram fits an interpolating function). The
field is then drawn as `VectorPlot` draws one, over the rectangle the data spans. `DataRange` is not read.

`Label` and `Legend` are our own names for `PlotLabel` and `PlotLegends`, `N` is one count for both sides of the grid, as `VectorPoints -> n` is, and `Axes -> "false"` leaves the axes out.
