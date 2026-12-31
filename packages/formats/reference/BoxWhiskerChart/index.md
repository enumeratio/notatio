---
name: BoxWhiskerChart
domain: Graphics
signature: BoxWhiskerChart(...)
summary: A box-and-whisker summary of a list of numbers, or one for each list in a list of lists.
names:
  wolframIdentity: true
signatures:
  - call: BoxWhiskerChart(...)
    description: A box-and-whisker summary of a list of numbers, or one for each list in a list of lists.
    library: enumeratio-formats
    type: (any*) -> any
options:
  - ChartLabels
  - ChartStyle
  - PlotLabel
---

`ChartStyle -> "Dark2"` names the discrete scheme the boxes take their colors from in turn: one of `glasbey`, `tableau10` (the default), `observable10`, `set1`, `set2` and `dark2`, our own schemes and not Wolfram's `ColorData` names. A color or a list of colors is not read.
