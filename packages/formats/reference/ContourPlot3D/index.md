---
name: ContourPlot3D
domain: Graphics
signature: ContourPlot3D(...)
summary: The surfaces where a function of three variables is at a level.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - BoxRatios
  - Boxed
  - ContourStyle
  - Contours
  - Lighting
  - MaxRecursion
  - Mesh
  - PlotLabel
  - PlotPoints
  - ViewPoint
signatures:
  - call: ContourPlot3D(...)
    description: The surfaces where a function of three variables is at a level.
    library: enumeratio-formats
    type: (any*) -> any
---

`ContourPlot3D(f, (x, a, b), (y, c, d), (z, e, g))` draws the surface in the box where `f` is 0, and `ContourPlot3D(f == g, …)` the surface where the equation holds; a list draws one surface each. `Contours` lists other levels of `f`, or counts them, evenly spaced over its values in the box. `ContourStyle` is a color and opacity for every surface, or a list with one for each. The function is sampled on a grid of `PlotPoints` a side (20 unless given; a count, or one for each variable) and each cell is cut where the level crosses it, so a feature finer than a cell is missed: `MaxRecursion` is said and not read, and `PlotPoints` is what refines. No mesh lines are drawn, so `Mesh -> None` is the only `Mesh` read. `BoxRatios` is the sides of the box, a cube unless given, and `ViewPoint`, `Boxed`, `Axes`, `AxesLabel`, `Lighting` and `PlotLabel` are `Plot3D`'s.
