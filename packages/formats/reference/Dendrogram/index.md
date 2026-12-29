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
  - DistanceFunction
signatures:
  - call: Dendrogram(...)
    description: A tree of nested clusters, drawn from the data it is given.
    library: enumeratio-formats
    type: (any*) -> any
---

Data is a list of numbers, or of vectors of one length, `Dendrogram([1, 2, 4, 8])`: it is clustered from the bottom
up. Every element starts as its own cluster, and the two clusters nearest each other merge, at the height of their
distance, until one is left. Among pairs equally far apart, the first in the order the data is written merges.

Elements are Euclidean distance apart. `DistanceFunction` names another distance: `SquaredEuclideanDistance`,
`ManhattanDistance` (the sum along the axes), `ChessboardDistance` (the largest along one axis) or `CosineDistance`
(1 less the cosine of the angle between two vectors, 0 from a zero vector). A function of our own is not read.

Two clusters are as far apart as their nearest members. `ClusterDissimilarityFunction` names another linkage:
`"Complete"` takes their farthest members, `"Average"` the average over every pair, and `"WeightedAverage"` the
average of the distances from the two clusters last merged into one, whatever their sizes. `"Ward"` merges the two
clusters whose union adds least to the squared distances of members from their centroid: two elements merge at their
distance, and two clusters of sizes m and n at sqrt(2 m n / (m + n)) times the distance between their centroids.
`"Centroid"` and `"Median"` are not read: a merge of theirs can come out lower than the merges under it, which the
figure does not draw.

A leaf is labeled by its element, or by the label given it: `[1 -> "a", 2 -> "b"]`, or `[1, 2] -> ["a", "b"]`.

A tree already clustered is a nested dictionary, `{height: 2, children: [{label: "x"}, {label: "y"}]}`: a leaf has a
`label`, a merge its `height` and `children`. It is drawn as given.

A second argument names the side the root sits on, `Dendrogram(data, Left)`: `Top` unless said, with the leaves along
the bottom, or `Bottom`, `Left` or `Right`. Heights run from the leaves toward the root, and a leaf's label is on the
far side of it from the root.
