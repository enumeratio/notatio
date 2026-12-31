---
name: ComplexContourPlot
domain: Graphics
signature: ComplexContourPlot(...)
summary: Contours of a function over the complex plane, a real function's levels or a complex one's real and imaginary parts, or the curve where an equation holds.
names:
  wolframIdentity: true
attributes:
  - HoldAll
options:
  - Axes
  - ColorFunction
  - ColorFunctionScaling
  - ContourLines
  - ContourShading
  - ContourStyle
  - Contours
  - Frame
  - FrameLabel
  - Gpu
  - PlotLabel
  - PlotLegends
  - PlotPoints
  - RegionFunction
seeAlso:
  - ReImPlot
  - AbsArgPlot
  - ComplexPlot
  - ContourPlot
signatures:
  - call: ComplexContourPlot(...)
    description: Contours of a function over the complex plane, a real function's levels or a complex one's real and imaginary parts, or the curve where an equation holds.
    library: enumeratio-formats
    type: (any*) -> any
---

`ComplexContourPlot(f, (z, zmin, zmax))` draws the contours of `f` over the rectangle with corners `zmin` and `zmax`. A function whose values are real, such as `Abs(z)`, is drawn as `ContourPlot` draws it, and reads the contour options as `ContourPlot` does: the bands between its levels filled and each level's line over them, `ContourShading -> False` or `None` leaving the lines alone, `ContourStyle` styling the lines (`None` draws none, as `ContourLines -> False` does), `PlotLegends -> Automatic` adding a color bar, and `ColorFunction` naming the gradient or coloring by the level: a `Function` of one parameter (or `Hue` or `GrayLevel` alone, applied to it), the value scaled to 0..1 over the plot, or as it is under `ColorFunctionScaling -> False`. The value has no name of its own here, `z` being the point. Any other function is drawn by the level curves of `Re f` and of `Im f`, a color each and never filled, where Wolfram, which reads only real values, leaves the plot empty; of those options this form reads none, and says so of each one given that asks for anything else. `Contours -> n` asks for about `n` levels and a list for those levels (of each part), and `PlotPoints` is the samples per side. The page draws a real function's bands and lines at every pixel on the graphics card when there is one, so they stay sharp when zoomed; `Gpu -> False` draws them from the sampled grid.

`ComplexContourPlot([f1, f2, …], …)` draws the level curves of each function, a color each and never filled, and `ComplexContourPlot(f == g, …)` or a list of equations the curve where the two sides agree, as `ContourPlot` draws it; over either, a list given to `ContourStyle` is a look per function or curve. Both are drawn of functions whose values are real: a list or an equation of complex values is not drawn, an equation between complex values holding at points and not along a curve. Over either, `PlotLegends`, `ColorFunction`, `ColorFunctionScaling -> False` and `Gpu` are not read, the lines being a color each on the sampled grid with no color bar, nor is `Contours` over an equation, which has the one level; each one given is said.

`RegionFunction` keeps the plot to where a predicate holds, as `ComplexPlot`'s does: `Abs(z) < 1` of the point, `Abs(f) < 2` with `f` the function's value there, or a `Function` of the two, the point first. The samples outside it have no value, so the levels are fitted to the values inside, and a function is drawn as a real one where its values inside are real; a list's functions and an equation's curve stop at it too, and read a predicate of the point alone, having a value each. A predicate no margin is read from (a comparison, or comparisons joined by `And`, `Or` and `Not`, gives one) is said, and nothing is drawn.

`FrameLabel -> (x, y)` captions the bottom and left sides, one label the bottom alone, and `None` in the pair leaves a side bare; a label for each of the four sides is not read. `Frame -> False` leaves the frame out, and `Axes -> True` then draws the two axes through the origin; with the frame drawn `Axes -> True` is said, as `FrameLabel` is without it.
