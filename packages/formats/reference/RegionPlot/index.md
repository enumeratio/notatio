---
name: RegionPlot
domain: Graphics
signature: RegionPlot(pred, (x, xmin, xmax), (y, ymin, ymax))
summary: The region of the plane where a predicate holds.
names:
  wolframIdentity: true
options:
  - Axes
  - BoundaryStyle
  - ColorFunction
  - ColorMixing
  - Exclusions
  - Frame
  - FrameLabel
  - Gpu
  - PlotLabel
  - PlotPoints
  - PlotStyle
  - RegionFunction
optionValues:
  ColorMixing:
    - Normal
    - Screen
    - Add
    - Multiply
seeAlso:
  - ContourPlot
  - DensityPlot
  - Show
signatures:
  - call: RegionPlot(pred, (x, xmin, xmax), (y, ymin, ymax))
    description: The region of the plane where a predicate holds.
    library: enumeratio-formats
    type: (any*) -> any
  - call: RegionPlot([pred1, pred2, ...], (x, xmin, xmax), (y, ymin, ymax))
    description: a region for each predicate, in the category colors, mixed where they overlap
    library: enumeratio-formats
    type: (any*) -> any
---

`RegionPlot(pred, (x, a, b), (y, c, d))` shades where inequalities, chained or joined by `&&`, `||` and `!`, are true, and outlines the boundary. A list of predicates draws one region each, `PlotStyle` sets the fill and `BoundaryStyle` the outline; an equation holds on no area, so it draws nothing here and says so, as does anything else no region is read from; use `ContourPlot` for an equation. The page draws a region at every pixel on the graphics card when there is one; `Gpu -> False` draws it from the sampled grid.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
