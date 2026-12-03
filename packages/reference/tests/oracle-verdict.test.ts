import { expect, test } from "vite-plus/test";
import { asksForDigits, holdsUnevaluated, leaf, sameDigits, verdictOf } from "../scripts/oracle-verdict.ts";

// An N(x, d) example is judged by Wolfram's displayed digits as well as its value: the value
// agrees within a tolerance that can't see the last digit, and Wolfram holds more digits than
// it shows (N[1/8, 2] is 0.125 at precision 2).

test("an example asks for digits when it is N with a digit count", () => {
  expect(asksForDigits(["N", "Pi", 30])).toBe(true);
  expect(asksForDigits(["N", "Pi"])).toBe(false);
  expect(asksForDigits(["Sin", 1])).toBe(false);
});

test("digits are compared significant digit for significant digit", () => {
  expect(sameDigits({ num: "1.17520119364380145688238185060" }, "1.175201193643801456882381850600")).toBe(true);
  expect(sameDigits({ num: "1.1752011936438014568823818506" }, "1.17520119364380145688238185059")).toBe(false);
  expect(sameDigits(0.12, "0.13")).toBe(false);
  // Truncated Pi/E, not Math.PI/Math.E: sameDigits compares the digits actually shown.
  expect(sameDigits(["List", 3.1416, 2.7183], "{3.1416, 2.7183}")).toBe(true);
  expect(sameDigits(["Complex", 0.25, -1.5], "0.25 - 1.5 I")).toBe(true);
  // Not lined up number for number: no digit verdict.
  expect(sameDigits(["List", 0.5, 0.25], "0.5")).toBeUndefined();
});

test("Wolfram's value agreeing is not enough for N(x, d): its displayed digits must too", () => {
  const tie = { value: "0.125`2.", numeric: "0.125`2.", shown: "0.13" };
  expect(verdictOf("wolfram", 0.12, tie, 0.05)).toBe("agree");
  expect(verdictOf("wolfram", 0.12, tie, 0.05, true)).toBe("disagree");
  expect(verdictOf("wolfram", 0.12, { ...tie, shown: "0.12" }, 0.05, true)).toBe("agree");
});

// N(Zeta(i, 0), 10): the real part is near a cancellation, so Wolfram's value carries precision 8.05 and
// displays 0.0033002237 where ten digits were asked. Ours promises ten and agrees at the digits shown.
test("a Wolfram number shorter than the digits asked, by its own precision, agrees at the digits it shows", () => {
  const ours = ["Complex", 0.003300223685, -0.4181554491] as never;
  const answer = {
    value:
      "0.00330022368532413527674267362898600013`8.04770708861036 - 0.41815544914132160249391260398187048749`10.15050147237267*I",
    numeric:
      "0.00330022368532413527674267362898600013`8.04770708861036 - 0.41815544914132160249391260398187048749`10.15050147237267*I",
    shown: "0.0033002237 - 0.4181554491 I",
  };
  expect(verdictOf("wolfram", ours, answer, undefined, true)).toBe("agree");
  // Shown digits that round differently from ours still disagree,
  expect(verdictOf("wolfram", ours, { ...answer, shown: "0.0033002238 - 0.4181554491 I" }, undefined, true)).toBe(
    "disagree",
  );
  // and so does a short display with no precision to explain it.
  expect(sameDigits(ours, "0.0033002237 - 0.4181554491 I")).toBe(false);
  expect(sameDigits(ours, "0.0033002237 - 0.4181554491 I", "0.00330022368532 - 0.4181554491I")).toBe(false);
  // A precision below the digits shown does not excuse more digits than it vouches for.
  expect(sameDigits(ours, "0.0033002237 - 0.4181554491 I", "0.0033`3.2 - 0.4181554491`10.1*I")).toBe(false);
});

test("a Wolfram zero with no digits agrees with an exact zero, and says nothing about a nonzero answer", () => {
  const accuracyZero = { value: "0``19.8", numeric: "0``19.8", shown: "0." };
  expect(verdictOf("wolfram", { num: "0.0" }, accuracyZero, undefined, true)).toBe("agree");
  expect(verdictOf("wolfram", { num: "-8.86e-21" }, accuracyZero, undefined, true)).toBe("inconclusive");
  expect(verdictOf("wolfram", { num: "-8.86e-21" }, { value: "0`0", numeric: "0`0" })).toBe("inconclusive");
  expect(verdictOf("wolfram", 0.5, { value: "0.5`20.", numeric: "0.5`20." })).toBe("agree");
});

test("mpmath's N(x, d) digits must match, and the value must not disagree: sign and exponent are not digits", () => {
  const call = ["N", "x", 4];
  const answer = (value: string) => ({ value });
  expect(verdictOf("mpmath", { num: "0.5000" }, answer("0.5000"), undefined, true, call)).toBe("agree");
  expect(verdictOf("mpmath", { num: "0.5000" }, answer("5.000e-1"), undefined, true, call)).toBe("agree");
  expect(verdictOf("mpmath", { num: "0.5000" }, answer("-0.5000"), undefined, true, call)).toBe("disagree");
  expect(verdictOf("mpmath", { num: "0.5000" }, answer("5.000e-2"), undefined, true, call)).toBe("disagree");
  // The last digit is the point: values within the tolerance still differ.
  expect(verdictOf("mpmath", { num: "0.5000" }, answer("0.5001"), undefined, true, call)).toBe("disagree");
});

test("Julia's N(x, d) is judged digit for digit too: a 1e-9 agreement does not vouch for 50 digits", () => {
  const call = ["N", "x", 50];
  const ours = { num: "0.11111111111111111111111111111111111111111111111111" };
  const answer = (value: string) => ({ value });
  expect(
    verdictOf("julia", ours, answer("1.1111111111111111111111111111111111111111111111111e-01"), undefined, true, call),
  ).toBe("agree");
  // Right to 16 digits, wrong after: the tolerant comparison alone would agree.
  expect(
    verdictOf("julia", ours, answer("1.1111111111111111999999999999999999999999999999999e-01"), undefined, true, call),
  ).toBe("disagree");
  // A tiny value agrees with anything under an absolute tolerance, but not on its digits.
  expect(verdictOf("julia", { num: "1.5e-30" }, answer("2.5e-30"), undefined, true, ["N", "x", 2])).toBe("disagree");
});

test("a lone integer answer to N(x, d) is judged by the digits Wolfram displays", () => {
  const e = { value: "2.7182818284590452354`1.", numeric: "2.7182818284590452354`1.", shown: "3." };
  expect(verdictOf("wolfram", 3, e, undefined, true)).toBe("agree");
  expect(verdictOf("wolfram", 2, e, undefined, true)).toBe("disagree");
});

test("Solve: Wolfram's rules and ours are the same solutions, in any order", () => {
  const rules = "List[List[Rule[x, -1]], List[Rule[x, 1]]]";
  const answer = { value: rules, numeric: rules };
  const solve = ["Solve", ["Equal", ["Power", "x", 2], 1], "x"];
  expect(verdictOf("wolfram", ["List", 1, -1], answer, undefined, false, solve)).toBe("agree");
  expect(verdictOf("wolfram", ["List", 1, 2], answer, undefined, false, solve)).toBe("disagree");
  const system = { value: "List[List[Rule[x, 2], Rule[y, 1]]]", numeric: "List[List[Rule[x, 2], Rule[y, 1]]]" };
  const pair = ["Solve", ["List", ["Equal", "x", 2], ["Equal", "y", 1]], ["List", "x", "y"]];
  expect(verdictOf("wolfram", ["List", ["Tuple", 2, 1]], system, undefined, false, pair)).toBe("agree");
  // Without the call, a list of values is not a list of rule lists.
  expect(verdictOf("wolfram", ["List", 1, -1], answer)).toBe("disagree");
});

test("Solve: an identity's fresh parameter is Wolfram's unconstrained {{}}", () => {
  const free = { value: "List[List[]]", numeric: "List[List[]]" };
  const identity = ["Solve", ["Equal", "x", "x"], "x"];
  expect(verdictOf("wolfram", ["List", "t"], free, undefined, false, identity)).toBe("agree");
  // The unknown itself, or a defined constant, is not a fresh parameter.
  expect(verdictOf("wolfram", ["List", "x"], free, undefined, false, identity)).toBe("disagree");
  expect(verdictOf("wolfram", ["List", "Pi"], free, undefined, false, identity)).toBe("disagree");
  expect(verdictOf("wolfram", ["List"], free, undefined, false, identity)).toBe("disagree");
});

test("a measurement agrees with a value its error bar holds", () => {
  // Mehler–Dirichlet at θ = 1/2: Gauss–Kronrod's 2.2214414411509225 ± 3.3e-8 against π/√2.
  const mehler = { value: "2.221441469079183", numeric: "2.221441469079183" };
  expect(verdictOf("wolfram", ["Measurement", 2.2214414411509225, 3.348136249957226e-8], mehler)).toBe("agree");
  expect(verdictOf("wolfram", ["Measurement", 2.2214414411509225, 1e-9], mehler)).toBe("disagree");
  // A Monte Carlo bar is too rough to widen the tolerance.
  const zero = { value: "0", numeric: "0." };
  expect(verdictOf("wolfram", ["Measurement", -0.012, 0.018], zero)).toBe("disagree");
  expect(
    verdictOf("mpmath", ["Measurement", 2.2214414411509225, 3.348136249957226e-8], { value: "2.221441469079183" }),
  ).toBe("agree");
});

test("an interval is its endpoints, and NaN is Wolfram's Indeterminate", () => {
  const interval = { value: "Interval[List[Power[E, -1], 2]]", numeric: "Interval[List[0.36787944117144233, 2.]]" };
  expect(verdictOf("wolfram", ["Interval", ["Divide", 1, "ExponentialE"], 2], interval)).toBe("agree");
  expect(verdictOf("wolfram", "NaN", { value: "Indeterminate" })).toBe("agree");
});

// A list answer that keeps a call in one entry and has a number in another matches neither of
// Wolfram's two readings whole: the exact one keeps the call (and a number as text), the
// numeric one turns the held `Sum` into an infinity.
test("a held Sum in a list agrees entry by entry, however the iterator is spelled", () => {
  const sum = ["Sum", ["Power", 2, "n"], ["Limits", "n", 0, "PositiveInfinity"]];
  const answer = {
    value: "List[Sum[Power[2, n], List[n, 0, DirectedInfinity[1]]], -1]",
    numeric: "List[DirectedInfinity[], -1.`]",
  };
  expect(verdictOf("wolfram", ["List", sum, -1] as never, answer)).toBe("agree");
  expect(verdictOf("wolfram", ["List", sum, -2] as never, answer)).toBe("disagree");
});

// A call ours holds is not agreement: the numbers agree only because our engine evaluates the call
// we left alone. A call only Wolfram holds is different: its `N` is real evidence for our closed form.
test("a call ours holds never agrees with the value Wolfram computed from it", () => {
  const eta = ["DirichletEta", ["Rational", 1, 2]];
  const closedForm = {
    value: "Times[Plus[1, Times[-1, Power[2, Rational[1, 2]]]], Zeta[Rational[1, 2]]]",
    numeric: "0.6048986434216304",
  };
  // Ours held, Wolfram's closed form.
  expect(verdictOf("wolfram", eta as never, closedForm, undefined, false, eta as never)).toBe("disagree");
  // Ours threads a held call over an array; Wolfram's entries are closed forms or numbers.
  const array = ["DirichletEta", ["List", ["Rational", 1, 2], 2]];
  const arrayAnswer = {
    value:
      "List[Times[Plus[1, Times[-1, Power[2, Rational[1, 2]]]], Zeta[Rational[1, 2]]], Times[Rational[1, 12], Power[Pi, 2]]]",
    numeric: "List[0.6048986434216304, 0.8224670334241132]",
  };
  expect(
    verdictOf(
      "wolfram",
      ["List", eta, ["Multiply", ["Rational", 1, 12], ["Power", "Pi", 2]]] as never,
      arrayAnswer,
      undefined,
      false,
      array as never,
    ),
  ).toBe("disagree");
  // Wolfram held, ours computed: Wolfram's `N` is the evidence, so a matching closed form agrees.
  const psi = ["PolyGamma", 1, ["Rational", 1, 4]];
  const held = { value: "PolyGamma[1, Rational[1, 4]]", numeric: "17.19732915450711" };
  expect(
    verdictOf(
      "wolfram",
      ["Add", ["Multiply", 8, "CatalanConstant"], ["Power", "Pi", 2]] as never,
      held,
      undefined,
      false,
      psi as never,
    ),
  ).toBe("agree");
  expect(verdictOf("wolfram", ["Multiply", 8, "CatalanConstant"] as never, held, undefined, false, psi as never)).toBe(
    "disagree",
  );
  // Both hold it, so the numbers may agree.
  expect(verdictOf("wolfram", psi as never, held, undefined, false, psi as never)).toBe("agree");
  // Neither holds it.
  expect(
    verdictOf("wolfram", ["Rational", 1, 2], { value: "Rational[1, 2]", numeric: "0.5" }, undefined, false, [
      "Sin",
      0,
    ] as never),
  ).toBe("agree");
});

// The Python-family lanes read ours by value too: our `N` would turn the held call into the number they computed.
test("a call ours holds never agrees with the number a Python-family system computed from it", () => {
  const call = ["N", ["Zeta", ["Complex", 2, 1]], 25];
  const held = ["Zeta", ["Complex", 2, 1]];
  const answer = { value: "(1.150355703254902671742850-0.4375308659196078811175279j)" };
  for (const system of ["mpmath", "sympy", "julia", "rust"] as const)
    expect(verdictOf(system, held as never, answer, undefined, true, call as never)).toBe("disagree");
  // The same number, computed rather than held, agrees.
  expect(
    verdictOf("mpmath", { num: "1.150355703254903" }, { value: "1.150355703254903" }, undefined, true, [
      "N",
      "Pi",
      16,
    ] as never),
  ).toBe("agree");
});

// A form transformer that hands its input back agrees by value with whatever the kernel rewrites it to,
// which hides the missing rewrite: only the kernel handing the input back too is agreement.
test("a form transformer that returns its input agrees only when Wolfram does too", () => {
  const sum = ["Add", ["Divide", 1, "x"], ["Divide", 1, "y"]];
  const together = ["Together", sum] as never;
  const rewritten = { value: "Times[Power[x, -1], Power[y, -1], Plus[x, y]]" };
  const unchanged = { value: "Plus[Power[x, -1], Power[y, -1]]" };
  // Ours returns the input, Wolfram rewrote it.
  expect(verdictOf("wolfram", sum as never, rewritten, undefined, false, together)).toBe("disagree");
  // Both return it.
  expect(verdictOf("wolfram", sum as never, unchanged, undefined, false, together)).toBe("agree");
  // The same holds for a transformer mapped over a list under `Assuming`.
  const entries = ["List", ["Mod", "k", "m"], ["Quotient", "k", "m"]];
  const mapped = ["Assuming", ["Less", 0, "k"], ["Map", "PiecewiseExpand", entries]] as never;
  const piecewise = {
    value: "List[Piecewise[List[List[k, Less[k, m]]], Plus[k, Times[-1, m]]], Piecewise[List[List[0, Less[k, m]]], 1]]",
  };
  expect(verdictOf("wolfram", entries as never, piecewise, undefined, false, mapped)).toBe("disagree");
});

test("a Wolfram real is compared within the precision it is tagged with, even past double range", () => {
  const huge = "9.9006562292958982506979236163019032507`15.95*^301029";
  const answer = { value: huge, numeric: huge };
  expect(verdictOf("wolfram", { num: "9.9006562292958982507e+301029" }, answer)).toBe("agree");
  // A different leading figure, or a different scale, is a disagreement however far out it sits.
  expect(verdictOf("wolfram", { num: "9.9106562292958982507e+301029" }, answer)).toBe("disagree");
  expect(verdictOf("wolfram", { num: "9.9006562292958982507e+301028" }, answer)).toBe("disagree");
  // A tagged value in range is read within its tag: 0.125 at precision 2 holds 0.124.
  const low = { value: "0.125`2.", numeric: "0.125`2." };
  expect(verdictOf("wolfram", 0.124, low)).toBe("agree");
  expect(verdictOf("wolfram", 0.2, low)).toBe("disagree");
});

test("an accuracy-qualified zero bounds the answer but proves nothing about a nonzero one, and N(x, d) rows still ask for their digits", () => {
  const zero = { value: "0``69.3", numeric: "0``69.3", shown: "0." };
  expect(verdictOf("wolfram", { num: "-2.0e-340" }, zero, undefined, true)).toBe("inconclusive");
  // The accuracy, not the default tolerance, bounds the zero when the tolerance is tighter than it.
  expect(verdictOf("wolfram", 1e-50, zero, 1e-90, true)).toBe("disagree");
  const shown = { value: "0.125`2.", numeric: "0.125`2.", shown: "0.13" };
  expect(verdictOf("wolfram", 0.12, shown, 0.05, true)).toBe("disagree");
});

test("a pure function is the same up to renaming its bound variables", () => {
  const slots = "Function[PolyGamma[0, Slot[1]]]";
  const named = ["Function", ["Block", ["PolyGamma", 0, "z"]], "z"];
  const answer = { value: slots, numeric: slots };
  expect(verdictOf("wolfram", named, answer)).toBe("agree");
  expect(verdictOf("wolfram", ["Function", ["Block", ["PolyGamma", 0, "w"]], "w"], answer)).toBe("agree");
  expect(verdictOf("wolfram", ["Function", ["Block", ["PolyGamma", 1, "z"]], "z"], answer)).toBe("disagree");
  // Another arity is another function, and parameters are matched by position.
  expect(verdictOf("wolfram", ["Function", ["Block", ["PolyGamma", 0, "z"]], "z", "y"], answer)).toBe("disagree");
  const two = { value: "Function[Subtract[Slot[1], Slot[2]]]", numeric: "Function[Subtract[Slot[1], Slot[2]]]" };
  expect(verdictOf("wolfram", ["Function", ["Subtract", "a", "b"], "a", "b"], two)).toBe("agree");
  expect(verdictOf("wolfram", ["Function", ["Subtract", "b", "a"], "a", "b"], two)).toBe("disagree");
});

test("ConditionalExpression is compared by its value", () => {
  const wrapped = "ConditionalExpression[Power[x, 2], GreaterEqual[x, 0]]";
  expect(verdictOf("wolfram", ["Power", "x", 2], { value: wrapped, numeric: wrapped })).toBe("agree");
  expect(verdictOf("wolfram", ["Power", "x", 3], { value: wrapped, numeric: wrapped })).toBe("disagree");
});

test('a Combinatorica template\'s Missing["NotCombinatorica"] is a decline, not a disagreement', () => {
  const declined = { value: 'Missing["NotCombinatorica"]' };
  expect(verdictOf("combinatorica", ["List", 1, 2, 3], declined)).toBe("inconclusive");
  expect(verdictOf("combinatorica", ["Permute", ["List", 1], ["List", 1]], declined)).toBe("inconclusive");
  expect(verdictOf("combinatorica", ["List", 1, 2, 3], { value: "List[1, 2, 3]", numeric: "List[1, 2, 3]" })).toBe(
    "agree",
  );
  expect(verdictOf("combinatorica", ["List", 1, 2, 3], { value: "List[1, 2, 4]", numeric: "List[1, 2, 4]" })).toBe(
    "disagree",
  );
});

// Answers whose shape, not value, once made them read as unreadable: Wolfram's cached SparseArray
// graph, escaped string literals, and lists nested more than one level of bare symbols.

test("a Graph answer agrees by vertices and edges, whatever form Wolfram caches them in", () => {
  const ours = [
    "Graph",
    ["List", 1, 2, 3],
    ["List", ["UndirectedEdge", 1, 2], ["UndirectedEdge", 1, 3], ["UndirectedEdge", 2, 3]],
  ];
  const theirs = {
    value:
      'Graph[List[1, 2, 3], List[Null, SparseArray[Automatic, List[3, 3], 0, List[1, List[List[0, 2, 4, 6], List[List[2], List[3], List[1], List[3], List[1], List[2]]], Pattern]]], List[Rule[GraphLayout, "StarEmbedding"]]]',
  };
  expect(verdictOf("wolfram", ours as never, theirs)).toBe("agree");
  const missingEdge = ["Graph", ["List", 1, 2, 3], ["List", ["UndirectedEdge", 1, 2], ["UndirectedEdge", 1, 3]]];
  expect(verdictOf("wolfram", missingEdge as never, theirs)).toBe("disagree");
});

test("strings compare as characters: Wolfram's escapes are the characters ours holds", () => {
  const theirs = { value: 'List["\\:03e8", "\\[CurlyKappa]", "\\|01f600"]' };
  expect(verdictOf("wolfram", ["List", "'Ϩ'", "'ϰ'", "'\u{1f600}'"], theirs)).toBe("agree");
  expect(verdictOf("wolfram", ["List", "'Ϩ'", "'ϱ'", "'\u{1f600}'"], theirs)).toBe("disagree");
});

test("nested lists of symbols compare structurally, not by a simplified difference", () => {
  const theirs = { value: "List[x, List[a, x], List[b, List[a, x]]]" };
  const ours = ["List", "x", ["List", "a", "x"], ["List", "b", ["List", "a", "x"]]];
  expect(verdictOf("wolfram", ours as never, theirs)).toBe("agree");
  const swapped = ["List", "x", ["List", "x", "a"], ["List", "b", ["List", "a", "x"]]];
  expect(verdictOf("wolfram", swapped as never, theirs)).toBe("disagree");
});

test("a held integral or limit is compared as its unevaluated form, never sampled with N()", () => {
  const held = [
    "Integrate",
    ["Function", ["Block", ["Boole", ["Less", ["Power", "x", 2], 1]]], "x"],
    ["Limits", "x", 0, 1],
  ];
  expect(holdsUnevaluated(held)).toBe(true);
  expect(holdsUnevaluated(["List", 1, ["Limit", ["Function", "x", "x"], 0]])).toBe(true);
  expect(holdsUnevaluated(["Sin", 1])).toBe(false);
  const start = performance.now();
  expect(typeof leaf(held as never)).toBe("string");
  expect(performance.now() - start).toBeLessThan(300);
  expect(leaf(["Add", 1, 2])).toBe(3);
});

test("a row whose known is 0 holds ours and theirs each to 0, the known check's floor of 1", () => {
  const judged = (ours: number, theirs: string, system: "mpmath" | "wolfram" = "mpmath", known = 0) =>
    verdictOf(system, ours, { value: theirs, numeric: theirs }, undefined, false, undefined, known);
  expect(judged(-2.5e-16, "1.3e-16")).toBe("agree");
  expect(judged(0, "-4.2e-20")).toBe("agree");
  expect(judged(0, "(3e-20+1e-21j)")).toBe("agree");
  expect(judged(1e-16, "0.5")).toBe("disagree");
  expect(judged(0.5, "1e-16")).toBe("disagree");
  expect(judged(-2.5e-16, "1.3*^-16", "wolfram")).toBe("agree");
  expect(judged(1e-16, "0.5", "wolfram")).toBe("disagree");
  // A known other than 0 compares the values relative to their own size.
  expect(judged(-2.5e-16, "1.3e-16", "mpmath", 1)).toBe("disagree");
});

test("Factorization(n) of an integer is read as the (base, exponent) pairs each system's factoring answers", () => {
  const call = ["Factorization", -12] as never;
  const ours = ["Factorization", ["Tuple", ["List", -1, 2, 3], ["List", 1, 2, 1]]] as never;
  const wolfram = "List[List[-1, 1], List[2, 2], List[3, 1]]";
  expect(verdictOf("wolfram", ours, { value: wolfram, numeric: wolfram }, undefined, false, call)).toBe("agree");
  expect(verdictOf("sympy", ours, { value: "[(-1, 1), (2, 2), (3, 1)]" }, undefined, false, call)).toBe("agree");
  expect(verdictOf("sympy", ours, { value: "[(-1, 1), (2, 1), (3, 2)]" }, undefined, false, call)).toBe("disagree");
  // A system that answers the bare -12 has not factored it.
  expect(verdictOf("sympy", ours, { value: "-12" }, undefined, false, call)).not.toBe("agree");
  // The data form is the carrier, compared as the pair of lists.
  const data = ["Factorization", ["Tuple", ["List", 2, 3], ["List", 3, 1]]] as never;
  const lists = "List[List[2, 3], List[3, 1]]";
  expect(verdictOf("wolfram", data, { value: lists, numeric: lists }, undefined, false, data)).toBe("agree");
});
