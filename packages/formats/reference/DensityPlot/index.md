---
name: DensityPlot
domain: Graphics
signature: DensityPlot(...)
summary: A function of two variables as a field of color.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - ColorFunctionScaling
  - Exclusions
  - Frame
  - FrameLabel
  - Gpu
  - PlotLabel
  - PlotLegends
  - PlotPoints
  - PlotRange
  - RegionFunction
signatures:
  - call: DensityPlot(...)
    description: A function of two variables as a field of color.
    library: enumeratio-formats
    type: (any*) -> any
---

`DensityPlot(f, (x, a, b), (y, c, d))` colors each cell by the value of `f`. `ColorFunction` names the gradient or is a function of the value, scaled to 0..1 over the plot (`Hue(z)`, a `Function` of one parameter, or `Hue` or `GrayLevel` alone, applied to it; `ColorFunctionScaling -> False` gives it as it is), `PlotRange` pins the scale, `PlotLegends -> True` adds a color bar and `RegionFunction` leaves clear whatever lies outside a predicate. An equation or an inequality in place of `f` has no values to color: nothing is drawn and the plot says so, an equation's curve being `ContourPlot`'s and where an inequality holds `RegionPlot`'s. The page colors every pixel on the graphics card when there is one; `Gpu -> False` colors the sampled cells.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `PlotRange -> (0, 30)` pins the scale. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
