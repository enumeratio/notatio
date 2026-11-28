---
name: Specularity
domain: Graphics
signature: Specularity(s)
summary: "Wolfram's Specularity, held inert: a directive: how shiny the surfaces after it are, from 0 to 1."
names:
  wolframIdentity: true
seeAlso:
  - Glow
  - Opacity
signatures:
  - call: Specularity(s)
    description: "Wolfram's Specularity, held inert: a directive: how shiny the surfaces after it are, from 0 to 1."
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics3D` and kept for a lit drawer. The drawer that paints faces back to front has no light to shine, so it draws the same with or without it.
