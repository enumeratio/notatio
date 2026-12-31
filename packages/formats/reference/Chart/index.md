---
name: Chart
domain: Graphics
signature: Chart(…)
summary: The family chart head, drawn as whichever chart the data (or an explicit second argument naming the kind, e.g. `"pie"`) calls for.
options:
  - ChartLabels
  - ChartStyle
  - ColorFunction
  - PlotLabel
signatures:
  - call: Chart(…)
    description: The family chart head, drawn as whichever chart the data (or an explicit second argument naming the kind, e.g. `"pie"`) calls for.
    library: enumeratio-formats
    type: (any*) -> any
---

`ChartStyle -> "Dark2"` names the discrete scheme the chosen chart's categories take their colors from, as on `BarChart`, `PieChart` and `BoxWhiskerChart`: one of `glasbey`, `tableau10` (the default), `observable10`, `set1`, `set2` and `dark2`, our own schemes and not Wolfram's `ColorData` names. A color or a list of colors is not read. An array plot's cells are values on the gradient, so there `ChartStyle` is reported and `ColorFunction` names the gradient.
