---
name: NowhereZeroFiveFlowCount
domain: Graph statistics
signature: NowhereZeroFiveFlowCount(graph)
summary: "The nowhere-zero flows with values in the integers modulo 5: the absolute value of the Tutte polynomial at x = 0, y = -4."
catalog:
  - system: findstat
    identity: St001477
    url: https://www.findstat.org/St001477
    on: LabeledGraph
statOn:
  - LabeledGraph
signatures:
  - call: NowhereZeroFiveFlowCount(graph)
    description: "The nowhere-zero flows with values in the integers modulo 5: the absolute value of the Tutte polynomial at x = 0, y = -4."
    library: enumeratio-combinatorics
    type: (labeled_graph) -> number
---

- Defined over `LabeledGraph` as an expression in `_x`, evaluated by compute-engine — the definition IS the implementation.
- Takes a `LabeledGraph` and nothing else — it reads values against their positions, or walks the orbits, so it needs the bijection. Applying it to a bare list is a type error, not a wrong answer.
- Defined where `Length(_x[2]) <= 21 and _x[1] <= 42` holds; elsewhere the call stays unevaluated.
- FindStat's St001477, the flow polynomial at 5: (-1)^nullity times that evaluation, which is never negative. The graph with no vertices has one flow, the empty one, so 1.
