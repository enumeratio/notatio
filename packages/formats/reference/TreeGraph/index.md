---
name: TreeGraph
domain: Graphics
signature: TreeGraph(...)
summary: A tree drawn as nodes and edges, with the root on top; it takes a graph or a list of edges.
names:
  wolframIdentity: true
options:
  - EdgeLabels
  - EdgeStyle
  - EdgeWeight
  - GraphLayout
  - PlotLabel
  - VertexLabels
  - VertexSize
  - VertexStyle
optionValues:
  EdgeLabels:
    - Name
    - Index
    - EdgeWeight
    - None
  GraphLayout:
    - Automatic
    - LayeredEmbedding
  VertexLabels:
    - Name
    - Automatic
    - None
signatures:
  - call: TreeGraph(...)
    description: A tree drawn as nodes and edges, with the root on top; it takes a graph or a list of edges.
    library: enumeratio-formats
    type: (any*) -> any
---

The tree is a nested dictionary, `{label: "root", children: […]}`, or its edges as `GraphPlot` reads them: a list,
`[1 -> 2, 1 -> 3]`, or a `Graph(…)`. Edges hang from the one vertex none of them points to, else from the tree's
center; `GraphLayout -> ["LayeredEmbedding", "RootVertex" -> v]` hangs them from `v` instead. A directed edge
(`a -> b`, `DirectedEdge(a, b)`) is an arrow the way it is written, whichever end is higher; an `UndirectedEdge` is a
line. Edges that make no tree are said in place of the figure, and so is a root that is no vertex.

`EdgeStyle`, `VertexStyle`, `VertexSize`, `EdgeLabels` and `EdgeWeight` are read as `GraphPlot` reads them; a vertex is
named by its label, and an edge by its ends, parent first unless its arrow is written the other way. A dictionary's
edges go in the order its children are written, each child's before the next child. So are `VertexLabels` (the
names show only under `"Name"` or `Automatic`; a dictionary's labels are its vertices' names), the `Style` and
`Labeled` wrapped round an edge, and a `Graph`'s own options.
