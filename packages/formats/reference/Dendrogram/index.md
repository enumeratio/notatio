---
name: Dendrogram
domain: Graphics
signature: Dendrogram(...)
summary: A tree of nested clusters, drawn from the data it is given.
names:
  wolframIdentity: true
options:
  - PlotLabel
signatures:
  - call: Dendrogram(...)
    description: A tree of nested clusters, drawn from the data it is given.
    library: enumeratio-formats
    type: (any*) -> any
---

The tree is a nested dictionary, `{height: 2, children: [{label: "x"}, {label: "y"}]}`: a leaf has a `label`, a merge
its `height` and `children`. Data is not clustered: a list of values is said in place of the figure.
