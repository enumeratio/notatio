---
name: FaceForm
domain: Graphics
signature: FaceForm(directive)
summary: The inside of a filled primitive is drawn as the directive says; FaceForm() leaves it empty.
names:
  wolframIdentity: true
seeAlso:
  - EdgeForm
  - Directive
signatures:
  - call: FaceForm(directive)
    description: The inside of a filled primitive is drawn as the directive says; FaceForm() leaves it empty.
    library: enumeratio-formats
    type: (any*) -> any
---

Read inside a `Graphics`, and in a plot's `Epilog`, `Prolog` and `PlotStyle`.
