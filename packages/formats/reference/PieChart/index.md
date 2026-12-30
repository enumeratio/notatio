---
name: PieChart
domain: Graphics
signature: PieChart(...)
summary: A pie with a wedge for each value in a list.
names:
  wolframIdentity: true
signatures:
  - call: PieChart(...)
    description: A pie with a wedge for each value in a list.
    library: enumeratio-formats
    type: (any*) -> any
options:
  - ChartLabels
  - ChartStyle
  - PlotLabel
---

`ChartStyle -> "Dark2"` names the discrete scheme the wedges take their colors from in turn: one of `glasbey`, `tableau10` (the default), `observable10`, `set1`, `set2` and `dark2`, our own schemes and not Wolfram's `ColorData` names. A color or a list of colors is not read.
