---
name: ComplexPlot3D
domain: Graphics
signature: ComplexPlot3D(...)
summary: The modulus of a complex function as a surface, colored by phase.
names:
  wolframIdentity: true
options:
  - Axes
  - ColorFunction
  - Gpu
  - MaxHeight
  - PlotLabel
  - Samples
signatures:
  - call: ComplexPlot3D(...)
    description: The modulus of a complex function as a surface, colored by phase.
    library: enumeratio-formats
    type: (any*) -> any
---

`ComplexPlot3D(f, (z, zmin, zmax))` raises the surface to `|f|` over the rectangle and colors each face by the argument of `f`; a pole rises to a fixed height (`MaxHeight`) rather than tearing a hole. `Samples` is the grid on each side, `ColorFunction` names the gradient the argument is colored with (`"phase"`, the hue wheel, by default), and `Gpu -> False` samples on the CPU. It draws as any figure in space does: lit, with a depth buffer, and turned by dragging.
