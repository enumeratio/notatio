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
  - EdgeLabels
  - EdgeStyle
  - EdgeWeight
  - GraphLayout
  - PlotLabel
  - VertexLabels
  - VertexSize
  - VertexStyle
optionValues:
  Directed:
    - true
    - false
  DirectedEdges:
    - true
    - false
  EdgeLabels:
    - Name
    - Index
    - EdgeWeight
    - None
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
Vertices are bare, as in Wolfram (`VertexLabels -> None`, the default); `VertexLabels -> "Name"` or `Automatic` writes
each one's name. Anything else is said in place of the figure.

`GraphLayout` says where the vertices go. `Automatic`, the default, layers a tree (a connected graph with one edge
fewer than vertices) and puts any other graph on a circle. `"CircularEmbedding"` is the circle, in the order the
vertices are first named. `"LayeredEmbedding"` hangs each connected part from a root, every vertex at its distance
below it: the root is the one vertex no edge is written into, else a tree's center, else the first vertex named;
`["LayeredEmbedding", "RootVertex" -> v]` makes `v` the root of its part, and a `v` that is no vertex is said.
`"LayeredDigraphEmbedding"` reads the edges as written, `a -> b` putting `b` below `a`, each vertex under the longest
path into it. `"SpringElectricalEmbedding"` is a force layout, edges pulling and vertices repelling; it starts from
the circle and runs a fixed number of steps, so a graph always draws the same.

`EdgeStyle` and `VertexStyle` take the directives a plot's `PlotStyle` does: one for every edge or vertex, or a list
of rules for some, `[UndirectedEdge(1, 2) -> Red]` and `[1 -> Red]`. An edge's style reads a color, `Opacity`,
`Thickness` and `Dashing`; a vertex's a color and `Opacity` for the disk, `EdgeForm` for its rim and `FaceForm`. A rule
names an edge as `(a -> b)`, `DirectedEdge(a, b)` or `UndirectedEdge(a, b)`: an undirected edge either way round, a
directed one the way it points. `VertexSize -> s` makes each disk `s` of the least distance between two vertices
across, so at 1 the nearest two touch; `[v -> s]` sizes some, and `Tiny`, `Small`, `Medium` and `Large` are 0.1, 0.2,
0.4 and 0.7 (ours: Wolfram gives the words no numbers). `EdgeLabels -> "Name"` writes each edge's name beside its
middle, `"Index"` its place in the list of edges, from 1, and `[edge -> label]` labels some. `"EdgeWeight"` writes
each edge's weight, of `EdgeWeight`: `[w1, w2, …]` gives one for each edge in their order, and `[edge -> w]` weighs
the edges it names, the others having no such label. A graph with no weights has none, and that is said. A rule that
names no vertex or edge, and any value not read, is said.

An edge of the list may be wrapped: `Style(edge, style…)` is that edge's style and `Labeled(edge, label)` its label,
and `Style(vertex, style…)` styles a vertex of `Graph`'s list. A `Graph` may give `EdgeStyle`, `VertexStyle`,
`VertexSize`, `EdgeLabels`, `VertexLabels` and `EdgeWeight` itself. These sources merge, the more specific over the less:
a wrapper, then a rule of the plot's option, then the plot's one for all, then the `Graph`'s rule and its one for all.
A style merges by attribute (color, thickness, dashing, opacity, `EdgeForm`, `FaceForm`), so a red wrapper under
`EdgeStyle -> Thick` draws red and thick; a size, a label or a weight is the most specific source's. An option the plot gives as
`Automatic` or `None` stands in place of the `Graph`'s.
