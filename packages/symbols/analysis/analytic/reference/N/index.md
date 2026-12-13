---
name: N
domain: Arithmetic
signature: N(x, d?)
summary: A numeric value of x -- to d significant digits, every one of them right.
signatures:
  - call: N(x)
    description: x at the engine's working precision.
  - call: N(x, d)
    description: x to exactly d significant digits, the last one correctly rounded.
    library: "@notatio/analytic"
    type: (any, (real | tuple<+oo | real<1..>, +oo | real>)?) -> unknown
    overrides: compute-engine
seeAlso:
  - Round
  - Interval
names:
  wolframIdentity: true
bindings:
  - origin: mapped
    form: sympy
    template: N($1, 30)
    arity: 1
    note: mpmath and the Julia libraries are numeric already; SymPy and Sage evaluate exactly unless asked.
  - origin: mapped
    form: mpmath
    template: ($1)
    arity: 1
    note: mpmath and the Julia libraries are numeric already; SymPy and Sage evaluate exactly unless asked.
  - origin: mapped
    form: sage
    template: enumeratio_n($1)
    arity: 1
    note: mpmath and the Julia libraries are numeric already; SymPy and Sage evaluate exactly unless asked.
  - origin: mapped
    form: oscar
    template: ($1)
    arity: 1
    note: mpmath and the Julia libraries are numeric already; SymPy and Sage evaluate exactly unless asked.
  - origin: mapped
    form: julia
    template: ($1)
    arity: 1
    note: mpmath and the Julia libraries are numeric already; SymPy and Sage evaluate exactly unless asked.
  - origin: mapped
    form: rust
    template: nf($1)
    arity: 1
    note: mpmath and the Julia libraries are numeric already; SymPy and Sage evaluate exactly unless asked.
  - origin: mapped
    form: sympy
    template: N($1, 30)
    arity: 2
    note: "The digit count is dropped: lanes compare numbers to a relative tolerance, so the full-precision value is the better witness."
  - origin: mapped
    form: mpmath
    template: "enumeratio_n(lambda: ($1), $2)"
    arity: 2
    note: Past a double's 15 digits the operand runs at the requested precision (plus 20 guard digits) and the answer is rounded to it; below, the digit count is dropped.
  - origin: mapped
    form: sage
    template: enumeratio_n($1, $2)
    arity: 2
    note: "The digit count only sets the starting precision, and the value is evaluated until stable: lanes compare numbers to a relative tolerance, so the full-precision value is the better witness."
  - origin: mapped
    form: oscar
    template: ($1)
    arity: 2
    note: "The digit count is dropped: lanes compare numbers to a relative tolerance, so the full-precision value is the better witness."
  - origin: mapped
    form: julia
    template: enumeratio_nshow($1, $2)
    arity: 2
    note: N(x, d) as the answer is written out to d significant digits, ties to the even digit (Wolfram shows N[1/8, 2] as 0.12), so the scan compares digit for digit; below another call it is the rounded number.
    checked:
      version: Nemo 0.56.1
      on: 2026-10-16
  - origin: mapped
    form: rust
    template: nf($1)
    arity: 2
    note: "The digit count is dropped: lanes compare numbers to a relative tolerance, so the full-precision value is the better witness."
attributes:
  - HoldAll
---

- $\mathrm{N}(x, d)$ evaluates x at $d + 20$ digits and again at $d + 10$, rounds both to d, and answers when they agree; when they don't, the value lies near a rounding boundary, and the guard doubles until they do (Ziv's loop). Agreement across precisions is strong evidence rather than a proof.
- Some heads prove their digits instead: [[Zeta]], [[HurwitzZeta]], [[LerchPhi]], [[PolyLog]] and [[StieltjesGamma]], on exact real arguments (integers, rationals, decimals). Their kernels bound their own error and return an enclosure, a ball that provably holds the value. When both ends of it round to the same d digits, those digits are certain; when they don't, the working precision rises, with no appeal to agreement. The enclosure travels with the answer (`enclosureOf` in `@notatio/analytic`). An argument like $\sqrt 2$ arrives already rounded, by an evaluation that bounds nothing, so such a call takes the agreement path.
- The answer carries exactly d significant digits, never more, and the working precision is left as it was: a later evaluation runs at the precision it would have anyway.
- A value exactly halfway between two d-digit answers -- only a terminating decimal, like $1/8$ -- rounds to the even one.
- A list, or a symbolic result, is rounded number by number; integers in it are left alone.
- A head that computes in machine doubles, whatever precision is asked of it, can't be measured more finely: up to 15 digits its double is rounded like any other value; past that it comes back as that double, with the digits it has rather than the d asked for.
