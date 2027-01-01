---
name: DiscretePlot3D
domain: Graphics
signature: DiscretePlot3D(...)
summary: A function of two integers, as points on stems or as bars.
names:
  wolframIdentity: true
options:
  - Axes
  - AxesLabel
  - Boxed
  - Caption
  - ColorFunction
  - ExtentSize
  - Lighting
  - PlotLabel
  - PlotStyle
  - ScalingFunctions
  - Spin
  - ViewPoint
  - Zoom
signatures:
  - call: DiscretePlot3D(...)
    description: A function of two integers, as points on stems or as bars.
    library: enumeratio-formats
    type: (any*) -> any
---

`DiscretePlot3D(f, (i, a, b), (j, c, d))` evaluates `f` at the integers of each iterator, from `a` to `b` and from `c` to `d`, and draws a point on a stem for each; `(i, b)` starts at 1 and `(i, a, b, di)` steps by `di`. `ExtentSize -> Full` draws a bar to each point instead, and the bars meet. A side takes at most fifty values. `ColorFunction` names a gradient to color by height, `PlotStyle` gives one color, and `ViewPoint`, `Boxed` and `AxesLabel` set the view and the box.

`Zoom`, `Spin` and `Caption` are ours: the scale the view starts at, `Spin -> True` to turn it on its own, and a line under the figure. An option the record does not list is said, not read.
