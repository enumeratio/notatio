---
name: PolyLog
domain: Special functions
signature: PolyLog(s, z)
summary: The polylogarithm $\operatorname{Li}_s(z) = \sum_{n=1}^{\infty} \dfrac{z^n}{n^s}$, the $a = 1$ slice of the Lerch transcendent.
signatures:
  - call: PolyLog(s, z)
    description: the polylogarithm $\operatorname{Li}_s(z)$ at integer order $s$.
  - call: PolyLog(s, z)
    description: extends the same call to non-integer and complex order $s$, for $|z| \leq 1$.
    library: enumeratio-analytic
    type: "((number, number, number?) -> number) & ((s: complex | infinity, z: complex | infinity) -> number)"
    overrides: compute-engine
seeAlso:
  - LerchPhi
  - Zeta
  - HurwitzZeta
  - Ln
references:
  - system: wikipedia
    identity: Polylogarithm
  - system: mathworld
    identity: Polylogarithm
  - system: dlmf
    identity: "25.12"
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: wolfram
    template: PolyLog[$1, $2]
    arity: 2
  - origin: mapped
    form: sympy
    template: polylog($1, $2)
    arity: 2
    threadArg: 2
  - origin: mapped
    form: mpmath
    template: polylog($1, $2)
    arity: 2
  - origin: mapped
    form: sage
    template: polylog($1, $2)
    arity: 2
  - origin: mapped
    form: julia
    template: enumeratio_ball(polylog, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

The polylogarithm $\operatorname{Li}_s(z) = \sum_{n=1}^{\infty} z^n/n^s$ (DLMF 25.12.10) generalizes $-\ln(1-z)$ (its $s = 1$ case) to arbitrary order $s$. It is the $a = 1$ slice of the Lerch transcendent, $\operatorname{Li}_s(z) = z\,\Phi(z, s, 1)$, and reduces to [[Zeta]] on its $z = 1$ edge.

- $\operatorname{Li}_s(z) = z\,\Phi(z, s, 1)$ in terms of the Lerch transcendent — see [[LerchPhi]], which is how the non-integer orders are computed.
- $\operatorname{Li}_s(1) = \zeta(s)$: the ordinary zeta lives on the $z = 1$ edge. See [[Zeta]].
- Low orders are elementary: $\operatorname{Li}_0(z) = z/(1-z)$, $\operatorname{Li}_1(z) = -\ln(1-z)$, $\operatorname{Li}_{-1}(z) = z/(1-z)^2$, and every negative integer order is a rational function.
- The dilogarithm $\operatorname{Li}_2$ has the special values $\operatorname{Li}_2(1) = \pi^2/6$, $\operatorname{Li}_2(-1) = -\pi^2/12$, and $\operatorname{Li}_2(\tfrac12) = \pi^2/12 - (\ln 2)^2/2$.
- At $z = 1$ the orders $s \leq 0$ are poles: $\operatorname{Li}_0(z) = z/(1-z)$, $\operatorname{Li}_{-1}(z) = z/(1-z)^2$ and every other rational form blow up there, so $\operatorname{Li}_0(1)$, $\operatorname{Li}_{-1}(1)$ and $\operatorname{Li}_{-2}(1)$ are `ComplexInfinity`, as in Wolfram. For $s \leq 0$ [[Zeta]] on the $z = 1$ edge is a different value ($\zeta(0) = -\tfrac12$), which is what mpmath, Sage and SymPy return, taking $\operatorname{Li}_s(1) = \zeta(s)$ by continuation in $s$; the oracle rows record those as conventions.
- Convergence: the series converges for $|z| < 1$, and on $|z| = 1$ for $\operatorname{Re}(s) > 1$. Outside the disk the function continues analytically, with a branch cut along $[1, \infty)$ — so $\operatorname{Li}_2(2) = \pi^2/4 - i\pi\ln 2$ is complex.
- Integer orders (including the continuation past $|z| = 1$) are compute-engine's own. `@notatio/analytic` adds non-integer and complex $s$ by summing the Lerch series, which reaches $|z| \leq 1$ only; outside that disk a non-integer order is left unevaluated rather than guessed.
- Certified digits: for exact real $s$ and $z$ (integers, rationals or decimals) with $|z| < 1$, $\mathrm{N}(\operatorname{Li}_s(z), d)$ is proven, not just agreed on. The Lerch series is summed in ball arithmetic with its tail bounded, and the d digits are those both ends of the enclosure round to. See [[N]].
- As with the other numeric heads, an exact argument stays symbolic under plain evaluation — pair with N(), or pass an inexact argument.
- Differs from Wolfram: $PolyLog(2, 2)$ and other special values reduce on evaluation; Wolfram keeps `PolyLog[2, 2]` and needs `FunctionExpand` to get there. Both agree as identities.
