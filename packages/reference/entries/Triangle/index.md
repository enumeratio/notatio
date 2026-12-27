---
name: Triangle
domain: Compute engine
signature: Triangle(points) -> expression
summary: The filled triangle on three points
names:
  wolframIdentity: true
signatures:
  - call: Triangle(any+) -> expression
    description: as compute-engine declares it
catalogCarrier: true
stub: engine
---

Read inside a `Graphics3D`, where three points in space make one flat face, as a `Polygon` does; a list of triples draws one triangle each.
