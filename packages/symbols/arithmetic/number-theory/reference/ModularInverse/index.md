---
name: ModularInverse
domain: Modular arithmetic
signature: ModularInverse(a, m)
summary: The $x$ with $a x \equiv 1 \pmod m$, when $a$ is a unit mod $m$.
signatures:
  - call: ModularInverse(a, m)
    description: the inverse of $a$ modulo $m$, in $[0, m)$
  - call: ModularInverse(z, m)
    description: over the Gaussian integers
    library: enumeratio-number-theory
    type: "((a: integer, modulus: integer) -> integer) & ((number, number) -> number)"
    overrides: compute-engine
seeAlso:
  - PowerMod
  - ExtendedGCD
  - PowerModList
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: oscar
    template: invmod(ZZ($1), ZZ($2))
    arity: 2
  - origin: mapped
    form: wolfram
    template: ModularInverse[$1, $2]
    arity: 2
    checked:
      version: 15.0.0
      on: 2026-09-28
    note: "Wolfram's own ModularInverse (not PowerMod[a, -1, m]): PowerMod's negative-exponent path checks invertibility of a mod the NORM of a Gaussian m, not m itself, and wrongly declines some invertible cases ModularInverse gets right — e.g. ModularInverse(11 - 7i, 7 + 4i) = -1 + 2i, where PowerMod[11 - 7I, -1, 7 + 4I] errors because 11 - 7i shares a factor with N(7 + 4i) = 65."
  - origin: mapped
    form: sage
    template: enumeratio_inverse_mod($1, $2)
    arity: 2
  - origin: mapped
    form: sympy
    template: mod_inverse($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: SymPy's mod_inverse raises where no inverse exists, and for a negative modulus gives a result in (m, 0] as ours does. It reads a non-integer argument (a Gaussian integer) as an ordinary number rather than reducing it in the Gaussian integers.
  - origin: mapped
    form: julia
    template: invmod(ZZ($1), ZZ($2))
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: mod_inverse($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: num-bigint 0.4.8
      on: 2026-10-16
---

- Exists exactly when $\gcd(a, m)$ is a unit; the call is otherwise left unevaluated.
- Read off the Bézout coefficient of [[ExtendedGCD]].
- For Gaussian integers, Wolfram reduces the inverse into $[0, m)$ part by part for a positive rational-integer $m$, and as [[Mod]] does otherwise.
