---
name: ContourPlot
domain: Graphics
signature: ContourPlot(...)
summary: Contours of a function of two variables, or the curve where an equation holds.
names:
  wolframIdentity: true
options:
  - ColorFunction
  - ColorFunctionScaling
  - ContourLines
  - ContourShading
  - ContourStyle
  - Contours
  - Exclusions
  - FrameLabel
  - Gpu
  - PlotLabel
  - PlotLegends
  - PlotPoints
  - RegionFunction
  - XLabel
  - YLabel
seeAlso:
  - RegionPlot
  - DensityPlot
signatures:
  - call: ContourPlot(...)
    description: Contours of a function of two variables, or the curve where an equation holds.
    library: enumeratio-formats
    type: (any*) -> any
---

`ContourPlot(f, (x, a, b), (y, c, d))` draws level curves of `f`, and `ContourPlot(f == g, …)` the curve where the two sides agree. `Contours` chooses the levels, `ColorFunction` names the gradient or is a function of the level, scaled to 0..1 over the plot (`Hue(z)`, or a `Function` of one parameter), `ContourStyle` styles the lines (a color, `Thick`, `Dashed`, `Opacity`, or a `Directive` of several; a list is cycled over the levels from the least up, or over the curves of a list of equations; `None` draws none, as `ContourLines -> False` does, and `None` in a list hides the lines it falls to), `ContourShading -> True` fills the bands between them and draws each level's line over them, thin, black and half transparent unless `ContourStyle` says otherwise (`ContourStyle -> None` or `ContourLines -> False` leaves the bands bare), `PlotLegends -> Automatic` adds a color bar for the levels, and `RegionFunction` keeps the plot to a region. The page draws the lines and bands at every pixel on the graphics card when there is one, so they stay sharp when zoomed; `Gpu -> False` draws them from the sampled grid. Dashed lines, and lines whose widths or opacities differ, are drawn from the grid too.
