---
name: MultiplicativeOrder
domain: Modular arithmetic
signature: MultiplicativeOrder(a, n)
summary: The smallest positive k such that a^k ≡ 1 (mod n).
signatures:
  - call: MultiplicativeOrder(a, n)
    description: smallest positive $k$ with $a^k\equiv1\pmod n$.
  - call: MultiplicativeOrder(a, n, {r1, r2, …})
    description: smallest positive $k$ with $a^k \equiv r_i \pmod n$ for some $i$ — a discrete logarithm
  - call: MultiplicativeOrder(ResidueClass(a, n))
    description: the order of a unit of $\mathbb{Z}/n$
    library: enumeratio-residues
    type: "((a: integer, modulus: integer, residues: list<integer>?) -> integer) & ((value, integer?, list<integer>?) -> integer)"
    overrides: compute-engine
seeAlso:
  - PowerMod
references:
  - system: wikipedia
    identity: Multiplicative order
  - system: mathworld
    identity: MultiplicativeOrder
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sage
    template: Mod($1, $2).multiplicative_order()
    arity: 2
  - origin: mapped
    form: sympy
    template: n_order($1, $2)
    arity: 2
    threadArgOnly:
      - 1
      - 2
    checked:
      version: 1.14.0
      on: 2026-10-12
    note: n_order raises where gcd(a, n) is not 1, as ours stays unevaluated. The three-argument discrete logarithm over a list of targets has no one-call SymPy form (discrete_log takes one target).
---

- Also called the modulo order; defined only when $\gcd(a,n)=1$, since otherwise no power of $a$ can reach 1 mod $n$.
- Always divides $\varphi(n)$, by Lagrange's theorem applied to the group of units mod $n$. See [[Totient]].
- Unevaluated when no order exists.
- Computed from Carmichael's $\lambda(n)$ by stripping primes off it, so $n$ and each $p - 1$ must be factored.
- The three-argument form is a discrete logarithm, by Pohlig–Hellman over the order of $a$ and baby-step giant-step within each prime: the cost is $\sqrt q$ for the largest prime $q$ dividing that order — instant for a smooth order, hopeless for a safe prime.
