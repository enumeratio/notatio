---
name: LayeredGraphPlot
domain: Graphics
signature: LayeredGraphPlot(...)
summary: A directed graph drawn in layers, with each node placed by its depth.
names:
  wolframIdentity: true
options:
  - Caption
  - EdgeLabels
  - EdgeStyle
  - EdgeWeight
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
  VertexLabels:
    - Name
    - Automatic
    - None
signatures:
  - call: LayeredGraphPlot(...)
    description: A directed graph drawn in layers, with each node placed by its depth.
    library: enumeratio-formats
    type: (any*) -> any
---

`EdgeStyle`, `VertexStyle`, `VertexSize`, `EdgeLabels`, `EdgeWeight` and `VertexLabels` are read as `GraphPlot` reads
them: the vertices are bare unless `VertexLabels -> "Name"`.
