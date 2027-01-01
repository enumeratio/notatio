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
  - Caption
  - ColorFunction
  - ColorFunctionScaling
  - Lighting
  - MaxRecursion
  - Mesh
  - PlotLabel
  - PlotPoints
  - PlotRange
  - PlotStyle
  - Spin
  - ViewPoint
  - Zoom
seeAlso:
  - RegionPlot
  - ContourPlot3D
signatures:
  - call: RegionPlot3D(pred, (x, xmin, xmax), (y, ymin, ymax), (z, zmin, zmax))
    description: The surface of the region of space where a predicate holds.
    library: enumeratio-formats
    type: (any*) -> any
---

`RegionPlot3D(pred, (x, a, b), (y, c, d), (z, e, g))` draws the surface of the region of the box where inequalities, chained or joined by `&&`, `||` and `!`, are true. Where the region reaches a wall of the box it is closed by its face on that wall, so the surface is closed. An equation holds on a surface at most, which has no volume: it counts as false (and `!=` as true), and a predicate that is false for that reason is said and not drawn; `ContourPlot3D` draws where an equation holds. `PlotStyle` is one color and opacity for the surface. `ColorFunction` colors along the surface and wins over `PlotStyle`'s color: an expression over `x`, `y`, `z` or the call's own variables, a `Function` of `(x, y, z)`, or `Hue` or `RGBColor` alone, applied to the three, each scaled to 0 to 1 over the box unless `ColorFunctionScaling -> False`; a gradient's name alone colors by height. `PlotRange` is `(x, y, z)`, each `(lo, hi)`, `Full` for the iterator's range, or `Automatic` or `All` for what the surface spans, and one of those words alone is all three: the box drawn is the range, and the region is sampled, and closed, where the range and the iterators' box overlap. The predicate is sampled on a grid of `PlotPoints` a side (20 unless given; a count, or one for each variable) and each cell is cut where the boundary crosses it, so a feature finer than a cell is missed: `MaxRecursion` is said and not read, and `PlotPoints` is what refines. Where two comparisons meet (in a chain, or joined by `&&`, `||` and `!`) the surface keeps their edge, and a corner where three do: each comparison is sampled on its own, and a cell the edge passes is cut about the point where the comparisons' tangent planes meet, which is on the edge itself where they are flat. A comparison that bends is sampled piece by piece, so it keeps its edges too (`Abs(x) + Abs(y) + Abs(z) <= 1`): `Abs`, `Max` and `Min` are read under sums, differences and multiples by a number, into eight pieces at most. An edge under anything else (`Sin(Abs(x)) <= z`) is cut off within a cell, as is every edge where a comparison has a value that is not finite on the grid. The point an edge is cut about is held to its cell, so an edge askew to the grid is cut off at a cell's wall where it reaches into a cell past none of its nodes, and a corner narrower than a cell is cut short. No mesh lines are drawn, so `Mesh -> None` is the only `Mesh` read. `BoxRatios` is the sides of the box, a cube unless given, and `ViewPoint`, `Boxed`, `Axes`, `AxesLabel`, `Lighting` and `PlotLabel` are `Plot3D`'s.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
