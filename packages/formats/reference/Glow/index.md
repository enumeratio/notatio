---
name: Glow
domain: Graphics
signature: Glow(color)
summary: "Wolfram's Glow, held inert: a directive: the color the surfaces after it give off without light."
names:
  wolframIdentity: true
seeAlso:
  - Specularity
  - Opacity
signatures:
  - call: Glow(color)
    description: "Wolfram's Glow, held inert: a directive: the color the surfaces after it give off without light."
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D` and kept for a lit drawer. The drawer that paints faces back to front draws the same with or without it.
