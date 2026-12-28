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
  - GraphLayout
  - PlotLabel
  - VertexLabels
optionValues:
  Directed:
    - true
    - false
  DirectedEdges:
    - true
    - false
  GraphLayout:
    - Automatic
    - CircularEmbedding
    - LayeredEmbedding
    - LayeredDigraphEmbedding
    - SpringElectricalEmbedding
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

`GraphLayout` says where the vertices go. `Automatic`, the default, layers a tree (a connected graph with one edge
fewer than vertices) and puts any other graph on a circle. `"CircularEmbedding"` is the circle, in the order the
vertices are first named. `"LayeredEmbedding"` hangs each connected part from a root, every vertex at its distance
below it: the root is the one vertex no edge is written into, else a tree's center, else the first vertex named;
`["LayeredEmbedding", "RootVertex" -> v]` makes `v` the root of its part, and a `v` that is no vertex is said.
`"LayeredDigraphEmbedding"` reads the edges as written, `a -> b` putting `b` below `a`, each vertex under the longest
path into it. `"SpringElectricalEmbedding"` is a force layout, edges pulling and vertices repelling; it starts from
the circle and runs a fixed number of steps, so a graph always draws the same.
