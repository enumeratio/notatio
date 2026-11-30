---
name: ListStreamPlot
domain: Graphics
signature: ListStreamPlot(data)
summary: "Wolfram's ListStreamPlot, held inert: a vector field given as data, drawn as streamlines."
names:
  wolframIdentity: true
options:
  - ColorFunction
  - PlotLabel
  - PlotLegends
  - StreamPoints
  - VectorColorFunction
  - XLabel
  - YLabel
seeAlso:
  - StreamPlot
  - ListVectorPlot
signatures:
  - call: ListStreamPlot(data)
    description: "Wolfram's ListStreamPlot, held inert: a vector field given as data, drawn as streamlines."
    library: enumeratio-formats
    type: (any*) -> any
---

The data is vectors at points, `[[(x, y), (vx, vy)], …]`, or a grid of vectors, `[[(vx, vy), …], …]`,
its rows up the page and its columns across, at the whole numbers from 1. A list in which every
entry is a pair of pairs is read as vectors at points.

Between the samples the field is interpolated: bilinearly on a grid, and from points by the average
weighted by inverse squared distance, which is ours (Wolfram fits an interpolating function). The
field is then drawn as `StreamPlot` draws one, over the rectangle the data spans. `DataRange` is not read.
