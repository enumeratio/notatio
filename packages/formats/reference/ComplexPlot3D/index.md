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
  - ColorFunctionScaling
  - Filling
  - FillingStyle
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

`ComplexPlot3D(f, (z, zmin, zmax))` raises the surface to `|f|` over the rectangle and colors each face by the argument of `f`; a pole rises to a fixed height (`MaxHeight`) rather than tearing a hole. `Samples` is the grid on each side, `ColorFunction` names the gradient the argument is colored with (`"phase"`, the hue wheel, by default) or is a function of the point as Wolfram's is: eight arguments, `z` and `f(z)` each as real part, imaginary part, modulus and argument (written `x, y, r, θ, u, v, ρ, φ` in an expression, by position in a `Function`), scaled to 0..1 over the figure unless `ColorFunctionScaling -> False`, `Filling` walls the surface's boundary down to the zero plane (`Bottom` and `Axis`, as |f| starts at 0), to the top of the figure (`Top`) or to a height, and `FillingStyle` looks the walls, and `Gpu -> False` samples on the CPU. It draws as any figure in space does: lit, with a depth buffer, and turned by dragging.
