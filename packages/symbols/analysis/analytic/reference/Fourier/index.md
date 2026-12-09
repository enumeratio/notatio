---
name: Fourier
domain: Transforms
signature: Fourier(list)
summary: The numeric discrete Fourier transform of a list, or of a rectangular matrix (a separable 2D transform), under Wolfram's default $\mathrm{FourierParameters} \to \{0, 1\}$ — $f_s = \frac{1}{\sqrt n}\sum_r \mathrm{list}_r\, e^{2\pi i (r-1)(s-1)/n}$.
signatures:
  - call: Fourier(list)
    description: the discrete Fourier transform of a numeric list, or a rectangular numeric matrix.
    library: "@notatio/analytic"
    type: "((data: matrix | vector, options: dictionary?) -> list) & ((list<list<number>> | list<number>, expression?) -> list<list<number>> | list<number>)"
    overrides: compute-engine
  - call: Fourier(list, FourierParameters -> {a, b})
    description: the general two-parameter transform $f_s = \sqrt{|b|/n^{1-a}}\sum_r \mathrm{list}_r\, e^{2\pi i b (r-1)(s-1)/n}$.
    library: "@notatio/analytic"
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/fourier-transform.ts
seeAlso:
  - InverseFourier
  - FourierSeries
  - FourierTransform
names:
  wolframIdentity: true
options:
  - FourierParameters
---

- Always numeric, matching Wolfram exactly — even an all-exact input like `Fourier({0, 0, 0})` comes back as machine floats there, never a symbolic or exact result, so this declines (stays unevaluated) rather than fabricate an exact answer for anything that isn't already a concrete numeric list or matrix.
- A rectangular matrix gets the 2D transform, separable into the 1D transform along each dimension in turn; both dimensions' `FourierParameters` prefactors are folded into a single multiplication at the end rather than applied one dimension at a time, which avoids the extra rounding two separate `Sqrt`s would otherwise leave in every entry.
- Direct $O(n^2)$ summation, not an FFT — correct for any $n$ and fast enough at the sizes these heads see in practice; a genuinely large transform would want a radix-2 or Bluestein implementation instead.
- Declined: a symbolic entry, an empty list, a ragged nested list, a list more than two levels deep, or an `FourierParameters` option that isn't a 2-element real list.
