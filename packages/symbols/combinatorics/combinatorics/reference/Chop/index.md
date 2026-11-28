---
name: Chop
domain: Arithmetic
signature: Chop(x)
summary: Replaces a real number very close to 0 with exact 0.
signatures:
  - call: Chop(x)
    description: 0 if $|x|$ is smaller than about $10^{-10}$, else x unchanged.
  - call: Chop(x, tolerance)
    description: 0 if $|x|$ is smaller than `tolerance`, else x unchanged.
    library: enumeratio-combinatorics
    type: "((any, number?) -> any) & ((x: T, tolerance: real<0..>?) -> T where T: number)"
    overrides: compute-engine
seeAlso:
  - Round
names:
  wolframIdentity: true
---

- Replaces a value smaller in magnitude than about $10^{-10}$ with exact 0 -- cleanup for the floating-point noise left over from a numeric computation.
- Chops the real and imaginary parts of a complex number independently.
- Only the value's own magnitude matters -- $\mathrm{Chop}(1.000000000001)$ stays as is, since it isn't close to 0, even though it's close to the integer 1.
- A second argument overrides the default $10^{-10}$ threshold.
