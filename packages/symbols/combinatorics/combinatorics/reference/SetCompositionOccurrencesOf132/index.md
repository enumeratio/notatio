---
name: SetCompositionOccurrencesOf132
domain: Set composition statistics
signature: SetCompositionOccurrencesOf132(composition)
summary: The occurrences of the pattern 132 in a set composition.
catalog:
  - system: findstat
    identity: St001898
    url: https://www.findstat.org/St001898
    on: SetComposition
statOn:
  - SetComposition
signatures:
  - call: SetCompositionOccurrencesOf132(composition)
    description: The occurrences of the pattern 132 in a set composition.
    library: enumeratio-combinatorics
    type: (set_composition) -> number
---

- Defined over `SetComposition` as an expression in `_x`, evaluated by compute-engine — the definition IS the implementation.
- Takes a `SetComposition` and nothing else — it reads values against their positions, or walks the orbits, so it needs the bijection. Applying it to a bare list is a type error, not a wrong answer.
- FindStat's St001898. An occurrence is elements a < c < b taken from three blocks in this order, the first from the earliest block.
