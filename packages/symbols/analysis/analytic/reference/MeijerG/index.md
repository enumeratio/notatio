---
name: MeijerG
domain: Special functions
signature: MeijerG({{a1, ..}, {a2, ..}}, {{b1, ..}, {b2, ..}}, z)
summary: The Meijer G-function $G^{m,n}_{p,q}$, evaluated numerically via its reduction to a finite sum of ordinary ${}_pF_q$ series (DLMF 16.17.2), run in BigDecimal (meijer-g-big.ts) so the reduction's own cancellation lands a few ulps of the true value rather than ~1e-13.
signatures:
  - call: MeijerG({{a1, .., an}, {a(n+1), .., ap}}, {{b1, .., bm}, {b(m+1), .., bq}}, z)
    description: $G^{m,n}_{p,q}\left(z \,\middle|\, \begin{matrix}a_1,\ldots,a_p\\b_1,\ldots,b_q\end{matrix}\right)$, numerically.
    library: "@notatio/analytic"
    type: (list, list, number) -> number
primitive: kernel
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/meijer-g.ts
  - origin: mapped
    form: sympy
    template: N(meijerg($1, $2, $3))
    arity: 3
    checked:
      version: 1.14.0
      on: 2026-10-14
    note: Wolfram's {{a1..an}, {an+1..ap}}, {{b1..bm}, {bm+1..bq}} nesting is SymPy's own.
  - origin: mapped
    form: mpmath
    template: meijerg($1, $2, $3)
    arity: 3
    checked:
      version: 1.3.0
      on: 2026-10-15
seeAlso:
  - MeijerGReduce
  - HypergeometricPFQ
names:
  wolframIdentity: true
---

- Numeric only (like this package's `Hypergeometric0F1` and friends — always declines for a symbolic `z` or parameter, never returns a symbolic closed form). Requires $m \ge 1$ and $p \le q$, so every term's ${}_pF_q$ has upper-count $\le$ lower-count $+ 1$, the shape `pfqSeries` already handles (entire, or convergent only inside the unit disc).
- Declined: $p > q$; $m = 0$; $|z| = 1$ at $p = q$; a contour pinch ($a_j - b_h$ a positive integer with $j \le n$) or a $1/\Gamma$ zero from $a_j - b_h$ a non-positive integer with $j > n$; more than three lower parameters in one integer-separated cluster; non-numeric operands.
- Lower parameters that differ by an integer (or repeat) are the logarithmic case of DLMF 16.17.2. It is taken as the limit of the generic sum: each parameter of a colliding cluster moves by $\pm t\delta$ ($\delta = 10^{-13}$, $t = 0, 1, 2$) at 60 digits, and the mean of the two signs removes the $O(\delta)$ term; a second pair at $\delta/2$ must agree to $10^{-19}$, or the call declines. Measured against mpmath 1.3 on several hundred random clusters (pairs, triples, a colliding non-summed $b_j$, complex $z$, $p = q$ inside and past the unit disc by inversion) the answers are within $2\times10^{-15}$.
- Verified against wolframscript's own `MeijerG` at several parameter sets, including the plain-exponential case ($m{=}1,n{=}0,p{=}0,q{=}1$) and cases with both $a$- and $b$-parameters.
