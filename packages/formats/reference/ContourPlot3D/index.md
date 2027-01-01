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
  - Caption
  - ColorFunction
  - ColorFunctionScaling
  - ContourStyle
  - Contours
  - Lighting
  - MaxRecursion
  - Mesh
  - PlotLabel
  - PlotPoints
  - PlotRange
  - RegionFunction
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: ContourPlot3D(...)
    description: The surfaces where a function of three variables is at a level.
    library: enumeratio-formats
    type: (any*) -> any
---

`ContourPlot3D(f, (x, a, b), (y, c, d), (z, e, g))` draws the surface in the box where `f` is 0, and `ContourPlot3D(f == g, …)` the surface where the equation holds; a list draws one surface each. `Contours` lists other levels of `f`, or counts them, evenly spaced over its values in the box. `ContourStyle` is a color and opacity for every surface, or a list with one for each, where `None` draws no surface for its level; `None` alone draws none, and a value that is no style is said and not read. `ColorFunction` colors a surface along it and wins over `ContourStyle`'s color: an expression over `x`, `y`, `z` or the call's own variables, or a `Function` of `(x, y, z, f)`, `f` the function's value, each scaled to 0 to 1 over the box unless `ColorFunctionScaling -> False`; a gradient's name alone colors each surface by its level. A drawing that shades blends the colors between a triangle's corners, and the flat one fills each triangle with the color at its middle. `RegionFunction` is a predicate of the same four, as they are, and the surface is trimmed where it stops holding: a triangle the edge crosses is cut, the predicate taken to change evenly across it. `PlotRange` is `(x, y, z)`, each `(lo, hi)`, `Full` for the iterator's range, or `Automatic` or `All` for what the surface spans, and one of those words alone is all three: the box drawn is the range, and the function is sampled where the range and the iterators' box overlap. The function is sampled on a grid of `PlotPoints` a side (20 unless given; a count, or one for each variable) and each cell is cut where the level crosses it, so a feature finer than a cell is missed: `MaxRecursion` is said and not read, and `PlotPoints` is what refines. No mesh lines are drawn, so `Mesh -> None` is the only `Mesh` read. `BoxRatios` is the sides of the box, a cube unless given, and `ViewPoint`, `Boxed`, `Axes`, `AxesLabel`, `Lighting` and `PlotLabel` are `Plot3D`'s.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
