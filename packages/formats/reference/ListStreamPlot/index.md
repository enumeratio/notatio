---
name: ListStreamPlot
domain: Graphics
signature: ListStreamPlot(data)
summary: A vector field given as data, drawn as streamlines.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - Frame
  - FrameLabel
  - PlotLabel
  - PlotLegends
  - Steps
  - StreamColorFunction
  - StreamColorFunctionScaling
  - StreamPoints
seeAlso:
  - StreamPlot
  - ListVectorPlot
signatures:
  - call: ListStreamPlot(data)
    description: A vector field given as data, drawn as streamlines.
    library: enumeratio-formats
    type: (any*) -> any
---

The data is vectors at points, `[[(x, y), (vx, vy)], …]`, or a grid of vectors, `[[(vx, vy), …], …]`,
its rows up the page and its columns across, at the whole numbers from 1. A list in which every
entry is a pair of pairs is read as vectors at points.

Between the samples the field is interpolated: bilinearly on a grid, and from points by the average
weighted by inverse squared distance, which is ours (Wolfram fits an interpolating function). The
field is then drawn as `StreamPlot` draws one, over the rectangle the data spans. `DataRange` is not read.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `StreamPoints -> n` is the count of seeds a side, `Steps` is ours and caps the steps a line takes each way from its seed (60 unless given). `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
