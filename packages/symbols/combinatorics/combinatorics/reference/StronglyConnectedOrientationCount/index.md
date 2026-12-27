---
name: StronglyConnectedOrientationCount
domain: Graph statistics
signature: StronglyConnectedOrientationCount(graph)
summary: "The ways to direct every edge so that the result is strongly connected: the Tutte polynomial at x = 0, y = 2."
catalog:
  - system: findstat
    identity: St000268
    url: https://www.findstat.org/St000268
    on: LabeledGraph
statOn:
  - LabeledGraph
signatures:
  - call: StronglyConnectedOrientationCount(graph)
    description: "The ways to direct every edge so that the result is strongly connected: the Tutte polynomial at x = 0, y = 2."
    library: enumeratio-combinatorics
    type: (labeled_graph) -> number
---

- Defined over `LabeledGraph` as an expression in `_x`, evaluated by compute-engine — the definition IS the implementation.
- Takes a `LabeledGraph` and nothing else — it reads values against their positions, or walks the orbits, so it needs the bijection. Applying it to a bare list is a type error, not a wrong answer.
- Defined where `Length(_x[2]) <= 21 and _x[1] <= 42` holds; elsewhere the call stays unevaluated.
- FindStat's St000268. The graph with no vertices has one, the empty orientation, a convention and not a FindStat row: 1.
