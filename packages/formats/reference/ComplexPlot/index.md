---
name: ComplexPlot
domain: Graphics
signature: ComplexPlot(...)
summary: A complex function of a complex variable, colored by phase.
names:
  wolframIdentity: true
options:
  - ColorFunction
  - Gpu
  - RegionFunction
signatures:
  - call: ComplexPlot(...)
    description: A complex function of a complex variable, colored by phase.
    library: enumeratio-formats
    type: (any*) -> any
---

`ComplexPlot(f, (z, zmin, zmax))` colors each point of the rectangle by the argument of `f` and its brightness by the modulus, so zeros are black and poles white. `RegionFunction` keeps the portrait to where a predicate of the point and the value holds: `Abs(z) < 1`, `1 <= Abs(f) <= 2` with `f` the value there, or a `Function` of the two, the point first. `Gpu -> False` draws it on the CPU, where it is drawn on the graphics card when there is one.
