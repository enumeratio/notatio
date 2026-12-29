---
name: Dendrogram
domain: Graphics
signature: Dendrogram(...)
summary: A tree of nested clusters, drawn from the data it is given.
names:
  wolframIdentity: true
options:
  - PlotLabel
  - ClusterDissimilarityFunction
signatures:
  - call: Dendrogram(...)
    description: A tree of nested clusters, drawn from the data it is given.
    library: enumeratio-formats
    type: (any*) -> any
---

Data is a list of numbers, or of vectors of one length, `Dendrogram([1, 2, 4, 8])`: it is clustered from the bottom
up. Every element starts as its own cluster, and the two clusters nearest each other merge, at the height of their
distance, until one is left. Elements are Euclidean distance apart, and two clusters as far apart as their nearest
members; `ClusterDissimilarityFunction -> "Complete"` takes their farthest members and `"Average"` the average over
every pair. Among pairs equally far apart, the first in the order the data is written merges.

A leaf is labeled by its element, or by the label given it: `[1 -> "a", 2 -> "b"]`, or `[1, 2] -> ["a", "b"]`.

A tree already clustered is a nested dictionary, `{height: 2, children: [{label: "x"}, {label: "y"}]}`: a leaf has a
`label`, a merge its `height` and `children`. It is drawn as given.

A second argument names the side the root sits on, `Dendrogram(data, Left)`: `Top` unless said, with the leaves along
the bottom, or `Bottom`, `Left` or `Right`. Heights run from the leaves toward the root, and a leaf's label is on the
far side of it from the root.
