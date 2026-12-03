---
name: Zeta
domain: Special functions
signature: Zeta(s)
primitive: numeric
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/ce-patches/src/compute-engine/numerics/hurwitz-zeta.ts
    note: Riemann ζ is the m = 1 case of the Hurwitz implementation.
  - origin: compiled
    form: glsl
    environment: gpu
    source: packages/symbols/analysis/analytic/src/shader.ts:zetaGLSL
    produces: a colour per pixel — complex ζ, domain-coloured
    note: compute-engine's GLSLTarget has no lowering for Zeta; ours compiles Zeta(s) as zetaGen(s, 1) on the real-scalar path, and the complex-portrait fragment shader (complex-plot.ts) takes it as clogPolar(hurwitz(s, vec2(1,0))).
  - origin: component
    form: <notatio-complex-plot>
    environment: browser
    source: packages/components/src/notatio-complex-plot.ts
    produces: a rendered phase portrait
    note: "For a plotted ζ the head's meaning bottoms out here: the element IS the answer, and there is no expression it reduces to."
  - origin: mapped
    form: wolfram
    template: Zeta[$1]
    arity: 1
    note: Riemann ζ at one argument, in every system.
  - origin: mapped
    form: sympy
    template: zeta($1)
    arity: 1
    threadArg: 1
    note: Riemann ζ at one argument, in every system.
  - origin: mapped
    form: mpmath
    template: zeta($1)
    arity: 1
    note: Riemann ζ at one argument, in every system.
  - origin: mapped
    form: sage
    template: zeta($1)
    arity: 1
    note: Riemann ζ at one argument, in every system.
  - origin: mapped
    form: wolfram
    template: Zeta[$1, $2]
    arity: 2
    note: Two arguments is Hurwitz. Wolfram's Zeta[s, a] drops the n+a=0 term like ours does (its HurwitzZeta[s, 0] diverges); Sage spells it hurwitz_zeta; SymPy and mpmath overload zeta.
  - origin: mapped
    form: sympy
    template: zeta($1, $2)
    arity: 2
    threadArg: 2
    note: Two arguments is Hurwitz. Wolfram's Zeta[s, a] drops the n+a=0 term like ours does (its HurwitzZeta[s, 0] diverges); Sage spells it hurwitz_zeta; SymPy and mpmath overload zeta.
  - origin: mapped
    form: mpmath
    template: zeta($1, $2)
    arity: 2
    note: Two arguments is Hurwitz. Wolfram's Zeta[s, a] drops the n+a=0 term like ours does (its HurwitzZeta[s, 0] diverges); Sage spells it hurwitz_zeta; SymPy and mpmath overload zeta.
  - origin: mapped
    form: sage
    template: hurwitz_zeta($1, $2)
    arity: 2
    note: Two arguments is Hurwitz. Wolfram's Zeta[s, a] drops the n+a=0 term like ours does (its HurwitzZeta[s, 0] diverges); Sage spells it hurwitz_zeta; SymPy and mpmath overload zeta.
  - origin: mapped
    form: julia
    template: enumeratio_ball(zeta, $1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: enumeratio_ball(zeta, $1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
summary: The Riemann zeta function $\zeta(s) = \sum_{n=1}^{\infty} n^{-s}$ for $\operatorname{Re}(s) > 1$, continued analytically elsewhere.
plot:
  window:
    - -5
    - 5
    - -20
    - 20
signatures:
  - call: Zeta(s)
    description: the Riemann zeta function $\zeta(s)$.
  - call: Zeta(s, a)
    description: the two-argument generalized (Hurwitz-type) zeta $\zeta(s, a)$; see [[HurwitzZeta]] for the difference.
    library: enumeratio-analytic
    type: "(s: complex | infinity, a: (complex | infinity)?) -> number"
    overrides: compute-engine
seeAlso:
  - HurwitzZeta
  - BernoulliB
  - Gamma
  - Digamma
  - RiemannSiegelZ
  - RiemannZetaZero
references:
  - system: wikipedia
    identity: Riemann zeta function
    arity: 1
  - system: mathworld
    identity: RiemannZetaFunction
    arity: 1
  - system: dlmf
    identity: "25.2"
    arity: 1
  - system: wikipedia
    identity: Hurwitz zeta function
    arity: 2
  - system: mathworld
    identity: HurwitzZetaFunction
    arity: 2
  - system: dlmf
    identity: "25.11"
    arity: 2
  - system: fungrim
    identity: HurwitzZeta
    arity: 2
names:
  fungrim: RiemannZeta
  wolframIdentity: true
---

The Riemann zeta function $\zeta(s) = \sum_{n=1}^{\infty} n^{-s}$, for $\operatorname{Re}(s) > 1$, extends by analytic continuation to a meromorphic function on all of $\mathbb{C}$ with a single simple pole at $s = 1$. Over the primes it factors as the Euler product $\zeta(s) = \prod_p (1 - p^{-s})^{-1}$ (DLMF 25.2.11), which is where its role in the distribution of primes comes from. It is [[HurwitzZeta]]'s $a = 1$ slice, $\zeta(s) = \zeta(s, 1)$, and [[PolyLog]]'s $z = 1$ edge, $\zeta(s) = \operatorname{Li}_s(1)$.

- Even positive integers have closed forms in powers of $\pi$: $\zeta(2) = \pi^2/6$ (the Basel problem), $\zeta(4) = \pi^4/90$, and so on.
- Trivial zeros at the negative even integers: $\zeta(-2n) = 0$.
- Special values at nonpositive integers relate to the Bernoulli numbers: $\zeta(-n) = -B_{n+1}/(n+1)$. See [[BernoulliB]].
- Pole at $s=1$: $\zeta(1) = \text{ComplexInfinity}$, reflecting the divergence of the harmonic series.
- Odd integers $\geq 3$ (Apéry's constant $\zeta(3)$, and beyond) have no known closed form and stay numeric-only.
- compute-engine reduces Zeta to an exact closed form at these special integer points -- even under plain evaluation, and even threaded over a list -- but leaves other reals, like $\zeta(3)$, symbolic pending N().
- The two-argument form $\zeta(s, a) = \sum_{n\geq 0} (n+a)^{-s}$ is provided by `@notatio/analytic` (compute-engine's built-in Zeta is single-argument). It equals [[HurwitzZeta]] for $\operatorname{Re}(a) > 0$ but follows Wolfram's generalized-zeta convention for $a \leq 0$: the terms off the positive axis use $((n+a)^2)^{-s/2}$ and the $n+a=0$ term is dropped, so $\zeta(s, a)$ stays finite at $a = 0, -1, -2, \dots$ -- in particular $\zeta(s, 0) = \zeta(s)$ -- where [[HurwitzZeta]] has poles.
- Certified digits: at an exact real $s \ne 1$ (an integer, a rational or a decimal), $\mathrm{N}(\zeta(s), d)$ is proven, not just agreed on, and so is $\mathrm{N}(\zeta(s, a), d)$ for an exact $a > 0$. See [[HurwitzZeta]] for the bound, and [[N]].
