---
name: CatalanNumber
domain: Combinatorics
signature: CatalanNumber(n)
summary: The nth Catalan number $C_n$, counting balanced bracket sequences, binary trees, polygon triangulations, and many other structures of size n.
signatures:
  - call: CatalanNumber(n)
    description: the nth Catalan number $C_n$.
  - call: CatalanNumber(n)
    description: The nth Catalan number $C_n$, counting balanced bracket sequences, binary trees, polygon triangulations, and many other structures of size n.
    library: enumeratio-analytic
    type: ((integer) -> integer) & ((number) -> number)
    overrides: compute-engine
  - call: CatalanNumber(n)
    description: The nth Catalan number $C_n$, counting balanced bracket sequences, binary trees, polygon triangulations, and many other structures of size n.
    library: enumeratio-number-theory
    type: ((integer) -> integer) & ((number) -> number) & ((any) -> any)
    overrides: enumeratio-analytic
seeAlso:
  - Binomial
  - BellNumber
references:
  - system: wikipedia
    identity: Catalan number
  - system: mathworld
    identity: CatalanNumber
  - system: oeis
    identity: A000108
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: wolfram
    template: CatalanNumber[$1]
    arity: 1
    threadArg: 1
  - origin: mapped
    form: sympy
    template: catalan($1)
    arity: 1
    threadArg: 1
  - origin: mapped
    form: sage
    template: enumeratio_catalan($1)
    arity: 1
    threadArg: 1
  - origin: mapped
    form: julia
    template: Combinatorics.catalannum($1)
    arity: 1
    threadArg: 1
  - origin: mapped
    form: mathlib4
    template: (catalan $1)
    arity: 1
    threadArg: 1
  - origin: mapped
    form: mpmath
    template: (binomial(2 * ($1), $1) / (($1) + 1))
    arity: 1
    threadArgOnly: 1
    note: binomial(2n, n)/(n + 1), continued by the gamma function.
    checked:
      version: 1.3.0
      on: 2026-10-15
catalog:
  - system: oeis
    identity: A000108
    url: https://oeis.org/A000108
  - system: wolfram
    identity: CatalanNumber
    url: https://reference.wolfram.com/language/ref/CatalanNumber.html
---

- The Catalan numbers have the closed form $C_n = \frac{1}{n+1}\binom{2n}{n}$.
- They satisfy the recurrence $C_{n+1} = \sum_{i=0}^{n} C_i\,C_{n-i}$ with $C_0 = 1$.
- $C_n$ is the number of monotonic lattice paths from one corner of an $n \times n$ grid to the opposite corner that stay below the diagonal.
- compute-engine extends $C_n$ to real and complex arguments through the [[Binomial]] gamma-function form $C_n = \Gamma(2n+1)/(\Gamma(n+1)\,\Gamma(n+2))$. At a negative integer it instead follows Wolfram's own $C_n = \binom{2n}{n} - \binom{2n}{n+1}$ with $\binom{n}{k} = 0$ for a negative integer $k$, giving $C_{-1} = -1$ and $C_n = 0$ for every integer $n \le -2$ (the smooth Gamma-ratio limit disagrees at $n=-1$, giving $-\tfrac12$ -- see the divergence note on that example).
