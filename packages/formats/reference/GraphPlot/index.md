---
name: GraphPlot
domain: Graphics
signature: GraphPlot(...)
summary: A graph drawn as nodes and edges, laid out by the head; it takes a graph or a list of edges.
names:
  wolframIdentity: true
options:
  - Caption
  - Directed
  - DirectedEdges
  - PlotLabel
  - VertexLabels
optionValues:
  Directed:
    - true
    - false
  DirectedEdges:
    - true
    - false
  VertexLabels:
    - Name
    - Automatic
    - None
signatures:
  - call: GraphPlot(...)
    description: A graph drawn as nodes and edges, laid out by the head; it takes a graph or a list of edges.
    library: enumeratio-formats
    type: (any*) -> any
---

The graph is a list of edges, `[1 -> 2, 2 -> 3]` (also `DirectedEdge(a, b)` and `UndirectedEdge(a, b)`), a
`Graph(edges)` or `Graph(vertices, edges)`, or a dictionary `{edges: [[a, b]], nodes: […]}`. A bare list's rules are
undirected unless `DirectedEdges -> True`; a `Graph`'s rules are directed unless it says `DirectedEdges -> False`.
Vertex names are drawn unless `VertexLabels -> None`. Anything else is said in place of the figure.
