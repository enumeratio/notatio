---
name: KroneckerSymbol
domain: Number theory
signature: KroneckerSymbol(a, n)
summary: "The Kronecker symbol (a/n): the Jacobi symbol extended to every integer n."
signatures:
  - call: KroneckerSymbol(a, n)
    description: the Kronecker symbol $\left(\frac{a}{n}\right)$.
    library: enumeratio-modular
    type: (broadcastable<integer>, broadcastable<integer>) -> integer
seeAlso:
  - JacobiSymbol
  - LegendreSymbol
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: oscar
    template: kronecker_symbol(ZZ($1), ZZ($2))
    arity: 2
  - origin: mapped
    form: wolfram
    template: KroneckerSymbol[$1, $2]
    arity: 2
    checked:
      version: 15.0.0
      on: 2026-09-28
  - origin: mapped
    form: sympy
    template: kronecker_symbol($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: kronecker_symbol is SymPy's extension of the Jacobi symbol to every integer n.
  - origin: mapped
    form: sage
    template: kronecker($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: "10.9"
      on: 2026-10-16
  - origin: mapped
    form: julia
    template: kronecker_symbol(ZZ($1), ZZ($2))
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
---

- Agrees with [[JacobiSymbol]] wherever $n$ is odd and positive, and with [[LegendreSymbol]] where $n$ is also prime — this is the head above both.
- $\left(\frac{a}{0}\right)=1$ if $a=\pm1$, else 0; $\left(\frac{a}{-1}\right)=1$ if $a\ge0$, $-1$ if $a<0$.
- $\left(\frac{a}{2}\right)=0$ for even $a$; $1$ if $a\equiv\pm1\pmod 8$; $-1$ if $a\equiv\pm3\pmod 8$ — this is the piece Jacobi's odd-$n$ restriction leaves out.
- Completely multiplicative in $n$: $\left(\frac{a}{n_1n_2}\right)=\left(\frac{a}{n_1}\right)\left(\frac{a}{n_2}\right)$.
- Bignum-safe: both arguments may exceed the double-precision range.
