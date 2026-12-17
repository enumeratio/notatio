---
name: ComponentPreservingSpanningSubgraphCount
domain: Graph statistics
signature: ComponentPreservingSpanningSubgraphCount(graph)
summary: The sets of edges that leave the graph with the same connected components.
catalog:
  - system: findstat
    identity: St000266
    url: https://www.findstat.org/St000266
    on: LabeledGraph
statOn:
  - LabeledGraph
signatures:
  - call: ComponentPreservingSpanningSubgraphCount(graph)
    description: The sets of edges that leave the graph with the same connected components.
    library: enumeratio-combinatorics
    type: (labeled_graph) -> number
---

- Defined over `LabeledGraph` as an expression in `_x`, evaluated by compute-engine — the definition IS the implementation.
- Takes a `LabeledGraph` and nothing else — it reads values against their positions, or walks the orbits, so it needs the bijection. Applying it to a bare list is a type error, not a wrong answer.
- Defined where `Length(_x[2]) <= 21 and _x[1] <= 42` holds; elsewhere the call stays unevaluated.
- FindStat's St000266, the Tutte polynomial at x = 1, y = 2. The graph with no vertices has one, the empty graph, so 1.
