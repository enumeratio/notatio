---
name: ContourPlot
domain: Graphics
signature: ContourPlot(...)
summary: Contours of a function of two variables, or the curve where an equation holds.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - ColorFunctionScaling
  - ContourLines
  - ContourShading
  - ContourStyle
  - Contours
  - Exclusions
  - Frame
  - FrameLabel
  - Gpu
  - PlotLabel
  - PlotLegends
  - PlotPoints
  - RegionFunction
seeAlso:
  - RegionPlot
  - DensityPlot
signatures:
  - call: ContourPlot(...)
    description: Contours of a function of two variables, or the curve where an equation holds.
    library: enumeratio-formats
    type: (any*) -> any
---

`ContourPlot(f, (x, a, b), (y, c, d))` draws the levels of `f`, its bands filled, and `ContourPlot(f == g, …)` the curve where the two sides agree. `Contours` chooses the levels, `ColorFunction` names the gradient or is a function of the level, scaled to 0..1 over the plot (`Hue(z)`, a `Function` of one parameter, or `Hue` or `GrayLevel` alone, applied to it), `ContourStyle` styles the lines (a color, `Thick`, `Dashed`, `Opacity`, or a `Directive` of several; a list is cycled over the levels from the least up, or over the curves of a list of equations; `None` draws none, as `ContourLines -> False` does, and `None` in a list hides the lines it falls to), the bands between the levels are filled and each level's line drawn over them, thin, black and half transparent unless `ContourStyle` says otherwise (`ContourStyle -> None` or `ContourLines -> False` leaves the bands bare); `ContourShading -> False` or `None` leaves the bands unfilled, each line then in its level's color, and an equation's curve is never filled, `PlotLegends -> Automatic` adds a color bar for the levels, and `RegionFunction` keeps the plot to a region. An equation's curve is the one level where it holds, in a color of its own, so it reads `ContourStyle` and reports `Contours`, `ColorFunction`, `ColorFunctionScaling` and a `PlotLegends` that asks for a color bar. An inequality has no levels: nothing is drawn and the plot says so, where it holds being `RegionPlot`'s. The page draws the lines and bands at every pixel on the graphics card when there is one, so they stay sharp when zoomed; `Gpu -> False` draws them from the sampled grid. Dashed lines, and lines whose widths or opacities differ, are drawn from the grid too.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
