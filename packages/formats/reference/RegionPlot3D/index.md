---
name: RegionPlot3D
domain: Graphics
signature: RegionPlot3D(pred, (x, xmin, xmax), (y, ymin, ymax), (z, zmin, zmax))
summary: The surface of the region of space where a predicate holds.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - BoxRatios
  - Boxed
  - Lighting
  - MaxRecursion
  - Mesh
  - PlotLabel
  - PlotPoints
  - PlotStyle
  - ViewPoint
seeAlso:
  - RegionPlot
  - ContourPlot3D
signatures:
  - call: RegionPlot3D(pred, (x, xmin, xmax), (y, ymin, ymax), (z, zmin, zmax))
    description: The surface of the region of space where a predicate holds.
    library: enumeratio-formats
    type: (any*) -> any
---

`RegionPlot3D(pred, (x, a, b), (y, c, d), (z, e, g))` draws the surface of the region of the box where inequalities, chained or joined by `&&`, `||` and `!`, are true. Where the region reaches a wall of the box it is closed by its face on that wall, so the surface is closed. An equation holds on a surface at most, which has no volume: it counts as false (and `!=` as true), and a predicate that is false for that reason is said and not drawn; `ContourPlot3D` draws where an equation holds. `PlotStyle` is one color and opacity for the surface. The predicate is sampled on a grid of `PlotPoints` a side (20 unless given; a count, or one for each variable) and each cell is cut where the boundary crosses it, so a feature finer than a cell is missed and a sharp edge between two conditions is cut off within a cell: `MaxRecursion` is said and not read, and `PlotPoints` is what refines. No mesh lines are drawn, so `Mesh -> None` is the only `Mesh` read. `BoxRatios` is the sides of the box, a cube unless given, and `ViewPoint`, `Boxed`, `Axes`, `AxesLabel`, `Lighting` and `PlotLabel` are `Plot3D`'s.
