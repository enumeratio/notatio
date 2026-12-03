---
name: StieltjesGamma
domain: Special functions
signature: StieltjesGamma(n)
summary: 'The Stieltjes constants $\gamma_n$, the coefficients of the Laurent expansion of $\zeta(s)$ at $s = 1$: $\zeta(s) = \dfrac{1}{s-1} + \sum_{n\ge0} \dfrac{(-1)^n}{n!}\gamma_n (s-1)^n$; with a second argument, the generalized $\gamma_n(a)$ for [[HurwitzZeta]].'
signatures:
  - call: StieltjesGamma(n)
    description: the $n$-th Stieltjes constant $\gamma_n$.
    type: (integer, number?) -> number
  - call: StieltjesGamma(n, a)
    description: the generalized Stieltjes constant $\gamma_n(a)$, from the expansion of $\zeta(s, a)$ at $s = 1$.
  - call: StieltjesGamma(n, a)
    description: widened past the native handler.
    library: enumeratio-analytic
    type: "(n: integer, a: number?) -> number"
    overrides: compute-engine
primitive: numeric
bindings:
  - origin: native
    form: typescript
    environment: engine
    source: packages/ce-patches/src/compute-engine/numerics/stieltjes.ts
  - origin: mapped
    form: wolfram / mpmath
    environment: external
    note: StieltjesGamma[n, a]; mpmath.stieltjes(n, a).
  - origin: mapped
    form: sympy
    template: stieltjes($1)
    arity: 1
    threadArg: 1
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: sympy
    template: stieltjes($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-14
  - origin: mapped
    form: mpmath
    template: stieltjes($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: mpmath
    template: stieltjes($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.3.0
      on: 2026-10-15
  - origin: mapped
    form: sage
    template: stieltjes($1)
    arity: 1
    threadArgOnly: 1
    checked:
      version: "10.9"
      on: 2026-10-16
seeAlso:
  - Zeta
  - HurwitzZeta
  - EulerGamma
  - Digamma
references:
  - system: wikipedia
    identity: Stieltjes constants
  - system: mathworld
    identity: StieltjesConstants
  - system: dlmf
    identity: "25.2"
names:
  wolframIdentity: true
---

- $\gamma_0 = \gamma = 0.5772\ldots$ is Euler's constant; $\gamma_1 = -0.0728158\ldots$, $\gamma_2 = -0.0096903\ldots$. They have no closed forms beyond $\gamma_0$.
- $\gamma_n = \lim_{m\to\infty}\left(\sum_{k=1}^m \dfrac{\ln^n k}{k} - \dfrac{\ln^{n+1} m}{n+1}\right)$; for $n = 0$ this is the definition of Euler's constant.
- Generalized: $\zeta(s, a) = \dfrac{1}{s-1} + \sum_n \dfrac{(-1)^n}{n!}\gamma_n(a)(s-1)^n$, so $\gamma_n(1) = \gamma_n$ and $\gamma_0(a) = -\psi(a)$, the negated digamma. Shift: $\gamma_n(a+1) = \gamma_n(a) - \ln^n(a)/a$. Poles at $a = 0, -1, -2, \dots$.
- Same normalisation as Wolfram's $\mathrm{StieltjesGamma}[n, a]$ and mpmath's `stieltjes(n, a)`. Complex $a$ supported.
- Numerically, Euler–Maclaurin on $\ln^n(x)/x$. In double precision the partial sum and the subtracted $\ln^{n+1}$ term cancel more and more with $n$: about $10^{-12}$ relative through $n = 15$, $10^{-10}$ at $n = 20$, $10^{-8}$ at $n = 30$ — and orders past 30 are left unevaluated rather than returned wrong.
- Certified digits: for an integer order $n \le 30$ and an exact real $a > 0$, $\mathrm{N}(\gamma_n(a), d)$ is proven. The Euler–Maclaurin remainder is bounded by integrating each coefficient of $|f^{(2M)}|$ on its own: the usual "next term" bound needs $f^{(2M)}$ to keep one sign past the tail point, and for $n \ge 1$ it does not. See [[N]].
