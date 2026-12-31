---
name: BarChart
domain: Graphics
signature: BarChart(...)
summary: A bar for each value in a list, or a group of bars for each list in a list of lists.
names:
  wolframIdentity: true
options:
  - ChartLabels
  - ChartStyle
  - ColorFunction
  - GridLines
  - PlotLabel
signatures:
  - call: BarChart(...)
    description: A bar for each value in a list, or a group of bars for each list in a list of lists.
    library: enumeratio-formats
    type: (any*) -> any
---

`ChartStyle -> "Dark2"` names the discrete scheme the bars of a group take their colors from in turn, a flat list's bars all taking its first: one of `glasbey`, `tableau10` (the default), `observable10`, `set1`, `set2` and `dark2`, our own schemes and not Wolfram's `ColorData` names. A color or a list of colors is not read. A `ColorFunction` gradient colors the bars by value in its place.
