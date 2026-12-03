---
name: Histogram
domain: Graphics
signature: Histogram(data, bins)
summary: Given data alone, held inert and drawn as a histogram picture; given a bin spec too, computed as compute-engine's own $\mathrm{Histogram}$ does.
options:
  - Bins
  - PlotLabel
signatures:
  - call: Histogram(data, bins)
    description: with one argument held inert and drawn as a picture; with a bin spec, computed as compute-engine's own $\mathrm{Histogram}$ does
    library: enumeratio-formats
    type: "((collection<any>, (list<number> | number)?) -> any) & ((xs: collection<number>, bins: list<number> | number) -> list<tuple<number, integer>>)"
    overrides: compute-engine
---

`Bins` is ours: the number of bars of the drawn histogram. Wolfram gives the bin spec as the second argument, `Histogram(data, bins)`, and that form here computes compute-engine's counts instead of drawing, so `Bins` stays an option until it draws.
