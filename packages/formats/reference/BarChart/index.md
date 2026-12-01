---
name: BarChart
domain: Graphics
signature: BarChart(...)
summary: Wolfram's own BarChart, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
names:
  wolframIdentity: true
options:
  - ChartLabels
  - ColorFunction
  - GridLines
  - PlotLabel
signatures:
  - call: BarChart(...)
    description: Wolfram's own BarChart, held inert -- the expression is what a worksheet or REPL draws, not something this library computes (see @notatio/formats/src/graphics.ts).
    library: enumeratio-formats
    type: (any*) -> any
---
