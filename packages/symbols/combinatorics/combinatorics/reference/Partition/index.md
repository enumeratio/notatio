---
name: Partition
domain: Collections
signature: Partition(collection, n)
summary: The collection split into consecutive, non-overlapping chunks of length n.
signatures:
  - call: Partition(collection, n)
    description: the collection split into non-overlapping chunks of length `n`.
  - call: Partition(collection, n, d)
    description: overlapping sliding windows of length `n`, offset by `d` between windows.
  - call: Partition(collection, {n1, n2, …}, d)
    description: a rank-k array cut into rectangular blocks of shape $\{n_1, n_2, …\}$, offset by `d` (shared, or one per dimension) between windows — a matrix into overlapping 2×2 blocks, say.
    library: enumeratio-combinatorics
    type: "((any, any, any?, any?, any?) -> any) & ((xs: indexed_collection<T>, count: ((T) any -> boolean) | integer, step: integer?) -> list<list<T>> where T: any)"
    overrides: compute-engine
  - call: Partition(collection, n, d, {kL, kR}, pad?)
    description: sliding windows whose overhang past either end of the collection wraps around cyclically, or — with a trailing `pad` — is filled with `pad` instead.
    library: enumeratio-combinatorics
seeAlso:
  - Flatten
  - UpTo
names:
  wolframIdentity: true
---

- [[Flatten]] undoes Partition: chunking and re-flattening recovers the original list — when the length divides evenly.
- With $d < n$, windows overlap; the two-argument form is equivalent to $d = n$, giving non-overlapping chunks.
- A ragged remainder, shorter than $n$, is dropped rather than kept as a partial chunk.
- A list of sizes generalizes chunking to a rank-k array: each dimension gets its own window size (and, optionally, its own offset).
- The overhang pair $\{k_L, k_R\}$ pins where the first window starts and the last one ends, each counted from the near end of the collection — 1-based, negative counting from the far end of the WINDOW instead. Without a padding element, an overhang past either end wraps around cyclically.
