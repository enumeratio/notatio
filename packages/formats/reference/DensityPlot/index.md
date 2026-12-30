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
  - FrameLabel
  - Gpu
  - Label
  - Legend
  - PlotLabel
  - PlotLegends
  - PlotPoints
  - PlotRange
  - RegionFunction
  - XLabel
  - YLabel
  - ZRange
signatures:
  - call: DensityPlot(...)
    description: A function of two variables as a field of color.
    library: enumeratio-formats
    type: (any*) -> any
---

`DensityPlot(f, (x, a, b), (y, c, d))` colors each cell by the value of `f`. `ColorFunction` names the gradient or is a function of the value, scaled to 0..1 over the plot (`Hue(z)`, a `Function` of one parameter, or `Hue` or `GrayLevel` alone, applied to it; `ColorFunctionScaling -> False` gives it as it is), `PlotRange` pins the scale, `PlotLegends -> True` adds a color bar and `RegionFunction` leaves clear whatever lies outside a predicate. The page colors every pixel on the graphics card when there is one; `Gpu -> False` colors the sampled cells.

`Label` and `Legend` are our own names for `PlotLabel` and `PlotLegends`, `ZRange -> "0,30"` pins the scale as `PlotRange -> (0, 30)` does, and `Axes -> "false"` leaves the frame out.
