---
name: HypergeometricU
domain: Special functions
signature: HypergeometricU(a, b, z)
summary: Tricomi's confluent hypergeometric function $U(a,b,z)$, for $b$ not an integer — see [[HypergeometricUStar]] for the $z^a$-regularized form Fungrim builds most of its identities from. Provided by `@notatio/analytic`.
signatures:
  - call: HypergeometricU(a, b, z)
    description: Tricomi's confluent hypergeometric $U(a,b,z)$.
    library: "@notatio/analytic"
    type: (broadcastable<number>, broadcastable<number>, broadcastable<number>) -> number
primitive: numeric
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/symbols/analysis/analytic/src/hypergeometric-ustar.ts
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: HypergeometricU[a,b,z]; mpmath.hyperu(a,b,z).
  - origin: mapped
    form: mpmath
    template: hyperu($1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: julia
    template: enumeratio_ball(hypergeometric_u, $1, $2, $3)
    arity: 3
    threadArgOnly:
      - 1
      - 2
      - 3
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
seeAlso:
  - HypergeometricUStar
  - Hypergeometric1F1Regularized
names:
  wolframIdentity: true
---

Tricomi's function $U(a,b,z)$ is the confluent hypergeometric equation's other standard solution, the one recessive as $z \to \infty$ where Kummer's $M(a,b,z)$ (${}_1F_1(a;b;z)$) grows. It specializes to elementary and other special functions at particular parameters — $U(a,a+1,z) = z^{-a}$ (DLMF 13.6.4), and $U(1,1,z) = e^z\,\Gamma(0,z) = e^z E_1(z)$, the exponential integral (DLMF 13.6.6 at $a=1$: $U(a,a,z) = e^z\,\Gamma(1-a,z)$; see [[Gamma]]).

- compute-engine 0.128 references this head only inside its identity rules (relating it to `HypergeometricUStar`) but never actually declares it as an operator, so there was nothing to extend — it is declared directly here, reusing the same Kummer connection-formula kernel as `HypergeometricUStar`.
- An integer $b$ takes the logarithmic series of DLMF 13.2.9 (with $U(a,b,z) = z^{1-b}U(a-b+1,2-b,z)$ for $b \le 0$, and the polynomial of DLMF 13.2.7 for a non-positive integer $a$). Where the double connection formula's two terms cancel (a $b$ near an integer, a large $z$, a $1/\Gamma$ below the double range) the same formula runs in BigDecimal, with the digits the cancellation eats: measured against mpmath 1.3 over a few thousand points (including $b$ within $2.2\times10^{-16}$ of an integer and $z$ up to 100) the answers are within $1.5\times10^{-15}$, and the call declines (stays symbolic) only past $|z| \approx 150$ or where the digits needed pass what is carried.
- Exact integers $a$, $b$, $z$ where $U$ is a finite sum (a non-positive $a$, or $1 \le a \le b-1$) evaluate to the exact rational, as Wolfram does ($U(1,2,3) = 1/3$); other exact arguments stay held until `N`.
- $U(a,b,z) \cdot z^a$ equals `HypergeometricUStar(a,b,z)` exactly (fungrim:c8fcc7), which is how this is cross-checked.
