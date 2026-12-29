---
name: ComplexContourPlot
domain: Graphics
signature: ComplexContourPlot(f, (z, zmin, zmax))
summary: Contours of a function over the complex plane, a real function's levels or a complex one's real and imaginary parts.
names:
  wolframIdentity: true
attributes:
  - HoldAll
options:
  - ColorFunction
  - ContourShading
  - Contours
  - FrameLabel
  - PlotLabel
  - PlotPoints
seeAlso:
  - ReImPlot
  - AbsArgPlot
  - ComplexPlot
  - ContourPlot
signatures:
  - call: ComplexContourPlot(f, (z, zmin, zmax))
    description: Contours of a function over the complex plane, a real function's levels or a complex one's real and imaginary parts.
    library: enumeratio-formats
    type: (any*) -> any
---

`ComplexContourPlot(f, (z, zmin, zmax))` draws the contours of `f` over the rectangle with corners `zmin` and `zmax`. A function whose values are real, such as `Abs(z)`, is drawn as `ContourPlot` draws it: the bands between its levels filled and each level's line over them, and `ContourShading -> False` or `None` leaves the lines alone. Any other function is drawn by the level curves of `Re f` and of `Im f`, a color each and never filled, where Wolfram, which reads only real values, leaves the plot empty. `Contours -> n` asks for about `n` levels (of each part), and `PlotPoints` is the samples per side.
