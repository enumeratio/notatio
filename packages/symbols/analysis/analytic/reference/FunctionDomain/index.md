---
name: FunctionDomain
domain: Elementary functions
signature: FunctionDomain(f, x)
summary: The set of real x where f (an expression in the single real variable x) is defined, as a condition in x.
signatures:
  - call: FunctionDomain(f, x)
    description: the domain of f as a function of the real variable x, expressed as an inequality or a disjunction of inequalities.
    library: "@notatio/analytic"
    type: (expression, list<symbol> | symbol) -> expression
names:
  wolframIdentity: true
attributes:
  - HoldAll
---

- Built on one shared classifier for an elementary real expression in a single variable — see [[FunctionMonotonicity]], [[FunctionRange]], and the rest of the `Function*` family, which all reduce the expression the same way before answering their own question.
- Covers: polynomials and rational functions (division by zero, denominator degree <= 2 or a bare power like $x^n$); Sqrt of an affine or quadratic argument (an even root, requiring the radicand >= 0); Ln/Log of an affine argument; Exp, Sin, Cos of an affine argument (domain all of $\mathbb R$); Tan of an affine argument $a x + b$ (the $x$ for which $1/2 + (a x + b)/\pi$ is not an integer, written `NotElement`, as Wolfram does); a polynomial in several symbols (`True`, with the variables given as a symbol or a list); and a piecewise-linear sum of a degree-1 polynomial and `Ramp` terms of affine arguments (`True`).
- Declines (leaves the call unevaluated) rather than answer: a second free symbol outside a polynomial; a denominator or radicand of degree above 2 with more than one term; and Log of anything but an affine argument.
