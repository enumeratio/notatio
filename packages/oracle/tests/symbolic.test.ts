import { spawnSync } from "node:child_process";
import { expect, test, vi } from "vite-plus/test";
import { kernelUnavailable } from "../src/kernel-availability.ts";
import { preludeFor, SYMPY_PREAMBLE } from "../src/run.ts";
import {
  alignFunctions,
  boundVariables,
  derivativeVariables,
  echoesInput,
  discreteVariables,
  indefiniteVariables,
  interpretSymbolicAgreement,
  leavesCall,
  lookThroughConditions,
  notNumeric,
  propositionAgreementSource,
  orderVariables,
  positiveVariables,
  rootsAsPowers,
  seriesVariables,
  stepVariables,
  SYMBOLIC_SECONDS,
  symbolicAgreementSource,
} from "../src/symbolic.ts";

// The sympy tests start Python; under load that outruns the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

// `Add(x, x)` against `Multiply(2, x)`: the same identity on all three symbolic systems, to
// pin the source each one gets asked to run. Real kernels confirmed these three strings each
// evaluate to `True` (wolframscript, sympy, sage) during development of #A-72; this test
// only pins the generated source, not a live kernel result.
const expr = ["Add", "x", "x"];
const expected = ["Multiply", 2, "x"];

// Their side is read through any ConditionalExpression before the difference is taken.
const through = (source: string): string => `ReplaceAll[${source}, ConditionalExpression[e_, _] :> e]`;

// A difference that is a pure O-term (`O[x]^5`) at the order of Wolfram's series is zero.
const equalSeries = (theirs: string): string =>
  `pureO = MatchQ[#, SeriesData[_, _, {}, _, _, _]] &; ` +
  `If[AllTrue[Flatten[{d}], # === 0 &] || (AnyTrue[Flatten[{d}], pureO] && ` +
  `(bound = Min[Append[Map[Function[t, t[[5]]/t[[6]]], ` +
  `Cases[Quiet[TimeConstrained[${theirs}, 10, $Aborted]], _SeriesData, {0, Infinity}]], Infinity]]; ` +
  `AllTrue[Flatten[{d}], # === 0 || (pureO[#] && #[[5]]/#[[6]] >= bound) &])), `;

// What the check says when its samples are not numbers: a structure is no value to sample, anything else is undecided.
const structural = (theirs: string, ours: string): string =>
  `Module[{v = Quiet[Check[TimeConstrained[{${theirs}, ${ours}}, 10, $Aborted], $Failed]]}, ` +
  "If[v === $Failed || !FreeQ[v, _Function | _Rule | _RuleDelayed | _Unevaluated], NotNumeric, Indeterminate]]";

test("wolfram: FullSimplify of the difference, with 3 fixed-rational trials as a fallback", () => {
  expect(symbolicAgreementSource("wolfram", expr, expected, ["x"])).toBe(
    `Module[{d = Quiet[TimeConstrained[FullSimplify[(${through("Plus[x, x]")}) - (Times[2, x])], 10, $Aborted]], pureO, bound}, ` +
      `${equalSeries(through("Plus[x, x]"))}True, Module[{s = {Chop[N[(${through("Plus[Rational[7, 3], Rational[7, 3]]")}) - (Times[2, Rational[7, 3]])]], ` +
      `Chop[N[(${through("Plus[Rational[-11, 5], Rational[-11, 5]]")}) - (Times[2, Rational[-11, 5]])]], ` +
      `Chop[N[(${through("Plus[Rational[13, 4], Rational[13, 4]]")}) - (Times[2, Rational[13, 4]])]]}}, ` +
      `s = Flatten[s]; If[AllTrue[s, NumericQ], AllTrue[s, # == 0 &], ${structural(through("Plus[x, x]"), "Times[2, x]")}]]]]`,
  );
});

test("sympy: enumeratio_symbolic_agree, carrying the same 3 trials", () => {
  expect(symbolicAgreementSource("sympy", expr, expected, ["x"])).toBe(
    'enumeratio_symbolic_agree((Symbol("x") + Symbol("x")), (2 * Symbol("x")), ' +
      "[((Rational(7, 3) + Rational(7, 3)), (2 * Rational(7, 3))), " +
      "((Rational(-11, 5) + Rational(-11, 5)), (2 * Rational(-11, 5))), " +
      "((Rational(13, 4) + Rational(13, 4)), (2 * Rational(13, 4)))])",
  );
});

test("sympy: a simplifier is asked of the whole, and not again at each sample", () => {
  // The value is the same at a point, and `simplify` can raise where the value is fine.
  expect(symbolicAgreementSource("sympy", ["Simplify", expr], expected, ["x"])).toBe(
    'enumeratio_symbolic_agree(simplify((Symbol("x") + Symbol("x"))), (2 * Symbol("x")), ' +
      "[((Rational(7, 3) + Rational(7, 3)), (2 * Rational(7, 3))), " +
      "((Rational(-11, 5) + Rational(-11, 5)), (2 * Rational(-11, 5))), " +
      "((Rational(13, 4) + Rational(13, 4)), (2 * Rational(13, 4)))])",
  );
});

test("sage: the same helper, Sage's own rational literal", () => {
  expect(symbolicAgreementSource("sage", expr, expected, ["x"])).toBe(
    'enumeratio_symbolic_agree((SR.var("x") + SR.var("x")), (2 * SR.var("x")), ' +
      "[(((7/3) + (7/3)), (2 * (7/3))), (((-11/5) + (-11/5)), (2 * (-11/5))), (((13/4) + (13/4)), (2 * (13/4)))])",
  );
});

test("two free symbols get distinct trial values, not the same one repeated", () => {
  const source = symbolicAgreementSource("sympy", ["Add", "x", "y"], ["Add", "y", "x"], ["x", "y"]) as string;
  // First trial: x -> 7/3, y -> -11/5 (trialSubstitution offsets by `trial * freeSymbols.length`).
  expect(source).toContain('Symbol("x") + Symbol("y")');
  expect(source).toContain("(Rational(7, 3) + Rational(-11, 5))");
});

test("undefined when `expected` doesn't emit for the system — falls back to the ordinary verdict", () => {
  expect(symbolicAgreementSource("sympy", expr, ["RademacherSymbol", "'LRRRR'"], ["x"])).toBeUndefined();
});

// Found scanning the newly-emitting rows against real kernels (#A-72 phase 2):
// `FunctionConvexity(x^3, x)` is free in `x`, but its expected answer is the constant
// `Indeterminate` — it doesn't mention `x` at all. `FullSimplify[(theirs) - Indeterminate]`
// is not a meaningful question (arithmetic on a non-numeric marker), and wrongly disagreed
// even though Wolfram's own FunctionConvexity genuinely answers `Indeterminate` too — the
// plain structural comparison (compareTrees) gets that right without this module.
//
// `Append({a}, x)` against `List(a, x)` — a `List` of plain expressions both sides — IS a
// meaningful "is the difference zero" question (BL-25): both denote the same list, and the
// elementwise check (the `wolfram` branch's `Flatten`) proves it.
test("a List of plain expressions goes through the agreement check, not a bail", () => {
  expect(symbolicAgreementSource("wolfram", ["Append", ["List", "a"], "x"], ["List", "a", "x"], ["a", "x"])).toContain(
    "AllTrue[Flatten[{d}], # === 0 &]",
  );
});

// `Maximize`'s `{value, {x -> argmax}}` is a `List` too, but one that carries a `Rule` a level
// down — `FullSimplify[list - list]` where an element is a `Rule` isn't a question that has a
// zero/nonzero answer, so this still bails to the (correct) structural comparison, exactly as
// a bare `Rule`/`Association`/`Missing` at the top would (found scanning the newly-emitting
// rows against real kernels, #A-72 phase 2).
test("undefined when either side is a structure (Association, Rule, …) or nests one, not a scalar", () => {
  expect(
    symbolicAgreementSource(
      "wolfram",
      ["Maximize", ["Add", ["Negate", ["Power", "x", 2]], ["Multiply", 4, "x"], -1], "x"],
      ["List", 3, ["List", ["Rule", "x", 2]]],
      ["x"],
    ),
  ).toBeUndefined();
});

test("undefined when `expected` doesn't depend on any of `expr`'s free symbols", () => {
  expect(symbolicAgreementSource("wolfram", ["Add", "x", "x"], "Indeterminate", ["x"])).toBeUndefined();
  expect(symbolicAgreementSource("wolfram", ["Add", "x", "x"], 0, ["x"])).toBeUndefined();
  // Both sides free in the SAME symbol still goes through the agreement check.
  expect(symbolicAgreementSource("wolfram", expr, expected, ["x"])).toBeDefined();
});

test("samples that are not numbers say so for a structure, and decide nothing for a series", () => {
  const apply = ["Apply", ["Add", "f", "g"], "x"];
  const function_ = ["Function", ["Block", ["Add", "_1", "x"]]];
  const asked = symbolicAgreementSource("wolfram", apply as never, function_ as never, ["f", "g", "x"]);
  expect(asked).toMatch(/NotNumeric, Indeterminate\]+$/);
  expect(notNumeric("NotNumeric\n")).toBe(true);
  expect(notNumeric("Indeterminate")).toBe(false);
  // A series' samples decide nothing, whatever the answer is.
  const series = ["Series", ["Sin", ["Multiply", "a", "x"]], ["List", "x", 0, 3]];
  const held = symbolicAgreementSource("wolfram", series as never, ["Multiply", "a", "x"] as never, ["a", "x"]);
  expect(held).toMatch(/Indeterminate\]\]\]\]$/);
  expect(held).not.toContain("NotNumeric");
});

test("interpretSymbolicAgreement reads True/False/anything-else as agree/disagree/inconclusive", () => {
  expect(interpretSymbolicAgreement("True")).toBe("agree");
  expect(interpretSymbolicAgreement("False")).toBe("disagree");
  expect(interpretSymbolicAgreement("None")).toBe("inconclusive");
  expect(interpretSymbolicAgreement("Indeterminate")).toBe("inconclusive");
});

test("an unevaluated call has no identity check: the difference of a call from itself is trivially zero", () => {
  const call = ["LaplaceTransform", ["Multiply", ["Divide", 1, "t"], ["Sin", "t"]], "t", "s"];
  // Canonicalised arguments, as the pinned value of a call we leave alone is written.
  const left = ["LaplaceTransform", ["Divide", ["Sin", "t"], "t"], "t", "s"];
  expect(symbolicAgreementSource("wolfram", call, left, ["s", "t"])).toBeUndefined();
  expect(symbolicAgreementSource("wolfram", ["Simplify", call], left, ["s", "t"])).toBeUndefined();
  expect(symbolicAgreementSource("wolfram", ["Floor", "x"], ["Floor", "x"], ["x"])).toBeUndefined();
  // An evaluated answer still gets the identity check.
  expect(symbolicAgreementSource("wolfram", ["Sin", ["Negate", "x"]], ["Negate", ["Sin", "x"]], ["x"])).toBeDefined();
});

// A part held is as little of an answer as a whole held: the kernel evaluates ours, held entry
// and all, so the difference vanishes there too.
test("a list answer that holds some entries has no identity check, whole or wrapped", () => {
  const jacobi = (argument: unknown) => ["JacobiNC", argument, "m"];
  const poles = ["List", jacobi(["EllipticK", "m"]), jacobi(["Multiply", 3, ["EllipticK", "m"]])];
  const partlyHeld = ["List", "ComplexInfinity", jacobi(["Multiply", 3, ["EllipticK", "m"]])];
  expect(leavesCall(poles as never, partlyHeld as never)).toBe(true);
  expect(symbolicAgreementSource("wolfram", poles as never, partlyHeld as never, ["m"])).toBeUndefined();
  const evaluated = ["List", ["Add", "m", 1], ["Add", "m", 2]];
  expect(leavesCall(poles as never, evaluated as never)).toBe(false);
  expect(symbolicAgreementSource("wolfram", poles as never, evaluated as never, ["m"])).toBeDefined();
  expect(leavesCall(["List", ["Sin", "x"], ["Floor", "x"]], ["List", ["Cos", ["Add", "x", 1]], 7])).toBe(false);
  expect(leavesCall(["FunctionExpand", poles] as never, partlyHeld as never)).toBe(true);
});

test("a call over a list is held where an entry's call is", () => {
  const half = ["Rational", 1, 2];
  expect(leavesCall(["BarnesG", ["List", half, 1]] as never, ["List", ["BarnesG", half], 1] as never)).toBe(true);
  expect(leavesCall(["BarnesG", ["List", half, 1]] as never, ["List", ["Sqrt", "Pi"], 1] as never)).toBe(false);
  // A call that takes the whole list is held whole.
  expect(leavesCall(["Sort", ["List", 2, 1]] as never, ["Sort", ["List", 2, 1]] as never)).toBe(true);
});

test("a held call counts however ours spells it", () => {
  // The same integral, held as `Function` and `Limits` rather than as written.
  const integral = ["Simplify", ["Integrate", ["EllipticPi", "n", "m"], "m"]];
  const held = [
    "Integrate",
    ["Function", ["Block", ["EllipticPi", "n", "m"]], "m"],
    ["Limits", "m", "Nothing", "Nothing"],
  ];
  expect(leavesCall(integral as never, held as never)).toBe(true);
  // An argument that is the same function written two ways, past what the simplifier reduces.
  const laplace = (argument: unknown) => ["LaplaceTransform", argument, "t", "s"];
  const sinh = [
    "Add",
    ["Multiply", "b", ["Sinh", ["Multiply", "a", "t"]]],
    ["Negate", ["Multiply", "a", ["Sinh", ["Multiply", "b", "t"]]]],
  ];
  const denominator = ["Add", ["Power", "a", 2], ["Negate", ["Power", "b", 2]]];
  const asked = ["Simplify", laplace(["Multiply", sinh, ["Power", denominator, -1]])];
  expect(leavesCall(asked as never, laplace(["Divide", sinh, denominator]) as never)).toBe(true);
  // A different transform of another function is an answer, not the call left alone.
  expect(leavesCall(["Simplify", laplace(sinh)] as never, laplace(["Sinh", "t"]) as never)).toBe(false);
});

test("a closed call left held under arithmetic is held, a symbolic one is not", () => {
  const poly = ["Add", 1, "x", ["Power", "x", 2]];
  const asked = ["Normalize", poly, ["Function", ["Integrate", ["Power", "_1", 2], ["Limits", "x", -1, 1]]]];
  const norm = ["Integrate", ["Function", ["Block", ["Power", poly, 2]], "x"], ["Limits", "x", -1, 1]];
  const held = ["Divide", poly, norm];
  expect(leavesCall(asked as never, held as never)).toBe(true);
  expect(symbolicAgreementSource("wolfram", asked as never, held as never, ["x"])).toBeUndefined();
  // The integral evaluated: nothing left to hold.
  expect(leavesCall(asked as never, ["Divide", poly, ["Rational", 1, 2]] as never)).toBe(false);
  // Arithmetic over a closed call: held where the call is, however it sits in the sum.
  const sum = ["Add", ["Integrate", ["Sin", "x"], ["Limits", "x", 0, 1]], 1];
  expect(
    leavesCall(
      sum as never,
      ["Add", ["Integrate", ["Function", ["Sin", "x"], "x"], ["Limits", "x", 0, 1]], 1] as never,
    ),
  ).toBe(true);
  expect(leavesCall(sum as never, ["Subtract", 2, ["Cos", 1]] as never)).toBe(false);
  // A literal argument that is still there is not a call left undone.
  expect(leavesCall(["Re", ["Root", -17, 4]] as never, ["Divide", ["Root", -17, 4], 2] as never)).toBe(false);
  // `Sin(x)` has a free symbol: it can be all the answer there is.
  expect(leavesCall(["Add", ["Sin", "x"], ["Sin", "x"]] as never, ["Multiply", 2, ["Sin", "x"]] as never)).toBe(false);
});

test("a step variable is sampled at integers, and substituted after the call is read", () => {
  const delta = ["DifferenceDelta", ["QFactorial", "k", "q"], "k"];
  const next = ["Subtract", ["QFactorial", ["Add", "k", 1], "q"], ["QFactorial", "k", "q"]];
  expect(stepVariables(delta as never)).toEqual(new Set(["k"]));
  expect(discreteVariables(["Sum", ["Power", "i", "n"], ["Tuple", "i", 1, "n"]] as never)).toEqual(new Set(["i", "n"]));
  const source = symbolicAgreementSource("wolfram", delta as never, next as never, ["k", "q"]) as string;
  // `k` stays the call's own variable inside it, and is a whole number only afterwards.
  expect(source).toContain("DifferenceDelta[QFactorial[k, Rational[");
  expect(source).toMatch(/\/\. \{k -> \d+\}/);
});

test("a derivative's order and a series coefficient's index are the symbols in that slot alone", () => {
  const derivative = ["D", ["Power", "x", "a"], ["List", "x", "k"]];
  expect(orderVariables(derivative as never)).toEqual(new Set(["k"]));
  const coefficient = ["SeriesCoefficient", ["Power", "x", "a"], ["List", "x", 1, "n"]];
  expect(orderVariables(coefficient as never)).toEqual(new Set(["n"]));
  // Substitution is by name: a `k` that is also in the function is no order.
  expect(orderVariables(["D", ["Power", "x", "k"], ["List", "x", "k"]] as never)).toEqual(new Set());
  expect(orderVariables(["D", ["Power", "x", "a"], ["List", "x", 2]] as never)).toEqual(new Set());
});

/** The numeric trials of an agreement source, after its symbolic attempt. */
const trials = (source: string): string =>
  source.slice(source.indexOf("Module[{s = {"), source.indexOf("s = Flatten[s]"));

test("an order is sampled at integers from 0, and the derivative variable still at negatives", () => {
  const derivative = ["D", ["Power", "x", "a"], ["List", "x", "k"]];
  const ours = ["Multiply", ["FallingFactorial", "a", "k"], ["Power", "x", ["Subtract", "a", "k"]]];
  const source = symbolicAgreementSource("wolfram", derivative as never, ours as never, ["a", "k", "x"]) as string;
  const orders = [...trials(source).matchAll(/D\[[^\n]*?List\[x, (\w+)\]\]/g)].map((m) => m[1]);
  expect(orders).toContain("0");
  expect(orders).toContain("1");
  expect(orders).toContain("2");
  expect(orders.every((order) => /^\d+$/.test(order as string))).toBe(true);
  // x stays the call's own and is a number only afterwards, negative at some trial.
  expect(source).toMatch(/\/\. \{x -> Rational\[-\d+, \d+\]\}/);
});

test("a series coefficient's variable is held and its index is an integer from 0", () => {
  const coefficient = ["SeriesCoefficient", ["Power", "x", "a"], ["List", "x", 1, "n"]];
  const ours = ["Piecewise", ["List", ["List", ["Binomial", "a", "n"], ["GreaterEqual", "n", 0]]], 0];
  const source = symbolicAgreementSource("wolfram", coefficient as never, ours as never, ["a", "n", "x"]) as string;
  const indices = [...trials(source).matchAll(/SeriesCoefficient\[[^\n]*?List\[x, 1, (\w+)\]\]/g)].map((m) => m[1]);
  expect(indices).toEqual(expect.arrayContaining(["0", "1", "2"]));
  expect(indices.every((index) => /^\d+$/.test(index as string))).toBe(true);
});

test("a row with no order still samples its variable at negatives", () => {
  const plain = symbolicAgreementSource("wolfram", ["Add", "x", "x"] as never, ["Multiply", 2, "x"] as never, ["x"]);
  expect(plain).toMatch(/Rational\[-\d+, \d+\]/);
  const fixed = ["D", ["Power", "x", "a"], ["List", "x", 2]];
  const ours = ["Multiply", ["Multiply", "a", ["Subtract", "a", 1]], ["Power", "x", ["Subtract", "a", 2]]];
  const source = symbolicAgreementSource("wolfram", fixed as never, ours as never, ["a", "x"]) as string;
  expect(source).toMatch(/\/\. \{x -> Rational\[-\d+, \d+\]\}/);
});

test("DiscreteShift steps its variable like the other step heads", () => {
  const shift = ["DiscreteShift", ["Round", "k"], ["List", "k", 3]];
  expect(stepVariables(shift as never)).toEqual(new Set(["k"]));
  const source = symbolicAgreementSource("wolfram", shift as never, ["Round", ["Add", "k", 3]] as never, [
    "k",
  ]) as string;
  expect(source).toContain("DiscreteShift[Round[k], List[k, 3]]");
  expect(source).toMatch(/\/\. \{k -> \d+\}/);
});

test("a function mapped over a list is held where its body is held at an entry", () => {
  const mapped = (entries: unknown[]) => [
    "Map",
    ["Function", ["Block", ["FunctionConvexity", "_1", ["List", "x", "y"]]], "_1"],
    ["List", ...entries],
  ];
  const squares = [
    ["Power", "x", 2],
    ["Add", ["Power", "x", 2], ["Power", "y", 2]],
  ];
  const held = ["List", ...squares.map((entry) => ["FunctionConvexity", entry, ["List", "x", "y"]])];
  expect(leavesCall(mapped(squares) as never, held as never)).toBe(true);
  expect(leavesCall(mapped(squares) as never, ["List", 1, 1] as never)).toBe(false);
});

test("alignFunctions: an expression spelled another way is ours when both are one canonical form", () => {
  const ours = ["DiscreteDelta", ["Add", ["Sqrt", 2], ["Negate", "x"]]];
  const theirs = ["DiscreteDelta", ["Add", ["Power", 2, ["Rational", 1, 2]], ["Multiply", -1, "x"]]];
  expect(alignFunctions(theirs as never, ours as never)).toEqual(ours);
  const other = ["DiscreteDelta", ["Add", ["Sqrt", 3], ["Negate", "x"]]];
  expect(alignFunctions(other as never, ours as never)).toEqual(other);
});

// Comparing an example with `x^a` in it types `a` as a number in an engine that outlives the comparison.
const poisonWithPowerOfA = () =>
  echoesInput(
    ["Assuming", ["Greater", "a", 0], ["List", ["Integrate", ["Power", "x", "a"], ["Limits", "x", 0, 1]]]] as never,
    ["List", "a", ["Divide", 1, ["Add", "a", 1]]] as never,
  );

test.each([
  ["KeyValuePair", ["List", ["KeyValuePair", "a", "'a'"]], ["List", ["Tuple", "a", "'a'"]]],
  ["Not", ["Not", ["Not", "a"]], "a"],
  ["Xor", ["Xor", "b", "a"], ["Xor", "a", "b"]],
])(
  "alignFunctions: %s reads the same with or without an earlier example that used its symbol as a number",
  (_head, theirs, ours) => {
    expect(alignFunctions(theirs as never, ours as never)).toEqual(ours);
    poisonWithPowerOfA();
    expect(alignFunctions(theirs as never, ours as never)).toEqual(ours);
  },
);

test("a relation answer is compared as a statement, not by its spelling", () => {
  const source = symbolicAgreementSource(
    "wolfram",
    ["FunctionRange", ["Exp", "x"], "x", "y"] as never,
    ["Less", 0, "y"] as never,
    ["x", "y"],
  ) as string;
  expect(source).toContain("Equivalent[t, o]");
  expect(source).toContain(`agree[${through("FunctionRange[Exp[x], x, y]")}, Less[0, y]]`);
});

test("alignFunctions: a pure function is replaced by ours when it is the same one renamed", () => {
  const ours = ["List", ["Function", ["Block", ["Add", "x", 1]], "x"]];
  expect(alignFunctions(["List", ["Function", ["Add", "_1", 1]]], ours)).toEqual(ours);
  const other = ["List", ["Function", ["Add", "_1", 2]]];
  expect(alignFunctions(other, ours)).toEqual(other);
});

test("lookThroughConditions: a ConditionalExpression is its value", () => {
  const wrapped = ["List", ["ConditionalExpression", ["Divide", 1, "s"], ["Greater", "s", 0]]];
  expect(lookThroughConditions(wrapped)).toEqual(["List", ["Divide", 1, "s"]]);
});

test("a Wolfram answer is read through ConditionalExpression before the difference is taken", () => {
  const source = symbolicAgreementSource("wolfram", ["Divide", 1, "s"], ["Divide", 1, "s"], ["s"]) as string;
  expect(source).toContain("ConditionalExpression[e_, _] :> e");
});

test("a call the kernel evaluates, kept in another form, is held: nested where the kernel computes it", () => {
  const integrand = ["Boole", ["Less", ["Add", ["Power", "x", 2], ["Power", "y", 2]], 1]];
  const limits = (variable: string) => ["Limits", variable, "NegativeInfinity", "PositiveInfinity"];
  const asked = ["Integrate", ["Function", ["Block", integrand], "x", "y"], limits("x"), limits("y")];
  const nested = [
    "Integrate",
    ["Function", ["Block", ["Integrate", ["Function", ["Block", integrand], "x", "y"], limits("y")]], "x"],
    limits("x"),
  ];
  expect(leavesCall(asked as never, nested as never)).toBe(true);
  expect(symbolicAgreementSource("wolfram", asked as never, nested as never, ["x", "y"])).toBeUndefined();
  // Evaluated, or only a different head left in the answer: nothing is held.
  expect(leavesCall(asked as never, ["Subtract", "Pi", 1] as never)).toBe(false);
  expect(leavesCall(["Sin", "x"] as never, ["Integrate", ["Cos", "x"], "x"] as never)).toBe(false);
  expect(leavesCall(["Sum", "k", ["Limits", "k", 1, 3]] as never, ["Sin", 6] as never)).toBe(false);
});

test("leavesCall: a held call is held however its factors are ordered or grouped", () => {
  const call = [
    "LaplaceTransform",
    [
      "Multiply",
      ["Divide", 1, ["Sqrt", "t"]],
      ["ChebyshevT", "n", ["Multiply", ["Divide", 1, ["Add", "t", 1]], ["Add", ["Negate", "t"], 1]]],
      ["Power", ["Add", "t", 1], "n"],
    ],
    "t",
    "s",
  ] as never;
  const held = [
    "LaplaceTransform",
    [
      "Divide",
      [
        "Multiply",
        ["ChebyshevT", "n", ["Divide", ["Add", ["Negate", "t"], 1], ["Add", "t", 1]]],
        ["Power", ["Add", "t", 1], "n"],
      ],
      ["Sqrt", "t"],
    ],
    "t",
    "s",
  ] as never;
  expect(leavesCall(call, held)).toBe(true);
  // Another function is not the same call.
  expect(leavesCall(call, ["LaplaceTransform", ["Divide", ["Cos", "t"], ["Sqrt", "t"]], "t", "s"] as never)).toBe(
    false,
  );
});

test("a transform's result variable is sampled at positive values, and the one it integrates over not at all", () => {
  const transform = ["LaplaceTransform", ["Divide", 1, ["Sqrt", "t"]], "t", "s"] as never;
  expect([...positiveVariables(transform)]).toEqual(["s"]);
  expect([...boundVariables(transform)]).toEqual(["t"]);
  expect(positiveVariables(["Add", "x", "y"] as never).size).toBe(0);
  const source = symbolicAgreementSource("wolfram", transform, ["Divide", ["Sqrt", "Pi"], ["Sqrt", "s"]] as never, [
    "s",
    "t",
  ]) as string;
  expect(source).toContain("Rational[7, 3]");
  expect(source).not.toMatch(/Rational\[-\d+, \d+\]/);
  // The integration variable stays the call's own: with `t` a number it would be no transform at all.
  expect(source).toContain("LaplaceTransform[Divide[1, Sqrt[t]], t, Rational[7, 3]]");
});

test("a derivative's variable is not sampled at a number, which SymPy cannot differentiate at", () => {
  expect([...derivativeVariables(["D", ["Power", "x", 3], ["List", "x", 2]] as never)]).toEqual(["x"]);
  const source = symbolicAgreementSource(
    "sympy",
    ["D", ["Power", "x", 3], "x"] as never,
    ["Multiply", 3, ["Power", "x", 2]] as never,
    ["x"],
  );
  expect(source).not.toContain("Rational(7, 3)");
});

test("a form-transforming head that hands its input back is a rewrite not made", () => {
  const input = ["Sqrt", ["Negate", ["Power", "x", 2]]];
  expect(echoesInput(["FunctionExpand", input] as never, input as never)).toBe(true);
  expect(
    echoesInput(
      ["FunctionExpand", ["List", input, ["Ln", "y"]]] as never,
      ["List", input, ["Multiply", 2, "y"]] as never,
    ),
  ).toBe(true);
  expect(echoesInput(["FunctionExpand", input] as never, ["Multiply", "x", "i"] as never)).toBe(false);
  expect(echoesInput(["Simplify", "x"] as never, "x" as never)).toBe(false);
  expect(echoesInput(["Sin", input] as never, input as never)).toBe(false);
});

test("every form transformer's unchanged answer is a rewrite not made, wherever the call sits", () => {
  const form = ["Add", ["Power", "x", 2], ["Multiply", 2, "x"], 1];
  for (const head of ["FullSimplify", "Expand", "ExpToTrig", "TrigToExp", "Together", "Apart", "Factor", "Refine"])
    expect(echoesInput([head, form] as never, form as never)).toBe(true);
  // Under `Assuming`, and mapped over a list of forms.
  const assuming = ["Assuming", ["Greater", "x", 0], ["FullSimplify", form]];
  expect(echoesInput(assuming as never, form as never)).toBe(true);
  const entries = ["List", ["Mod", "k", "m"], ["Quotient", "k", "m"]];
  const mapped = ["Assuming", ["Less", 0, "k"], ["Map", "PiecewiseExpand", entries]];
  expect(echoesInput(mapped as never, entries as never)).toBe(true);
  // The value check is skipped for an echo, so it can't vouch for a rewrite ours never made; one ours did make is checked.
  const sum = ["Add", ["Divide", 1, "x"], ["Divide", 1, "y"]];
  const together = ["Together", sum];
  expect(symbolicAgreementSource("wolfram", together as never, sum as never, ["x", "y"])).toBeUndefined();
  const combined = ["Divide", ["Add", "x", "y"], ["Multiply", "x", "y"]];
  expect(symbolicAgreementSource("wolfram", together as never, combined as never, ["x", "y"])).toBeDefined();
  // A rewritten form is not an echo, nor is a head that is no transformer.
  expect(echoesInput(["Factor", form] as never, ["Power", ["Add", "x", 1], 2] as never)).toBe(false);
  expect(echoesInput(["Assuming", ["Greater", "x", 0], ["Sin", form]] as never, form as never)).toBe(false);
  expect(echoesInput(["Map", "Sin", entries] as never, entries as never)).toBe(false);
});

test("a series' expansion variable stays the call's own, sampled only in the polynomial it gives", () => {
  const series = ["Series", ["Sin", "x"], "x", "x0", 3];
  expect([...seriesVariables(series as never)]).toEqual(["x"]);
  // The list form names its variable first; the center and order are values.
  expect([...seriesVariables(["Series", ["Sin", "x"], ["List", "x", "x0", 3]] as never)]).toEqual(["x"]);
  expect(seriesVariables(["Add", "x", "x0"] as never).size).toBe(0);
  const taylor = ["Add", ["Multiply", "x", ["Cos", "x0"]], ["Sin", "x0"]];
  const source = symbolicAgreementSource("wolfram", ["Normal", series] as never, taylor as never, [
    "x",
    "x0",
  ]) as string;
  // Only `x0` is a number inside the call: with `x` one it is no series at all (Series::ivar).
  expect(source).toContain("Series[Sin[x], List[x, Rational[-11, 5], 3]]");
  expect(source).not.toMatch(/Series\[Sin\[Rational/);
  expect(source).not.toMatch(/List\[Rational/);
  // `x` is a number in what the call evaluates to, once it is a polynomial and not a `SeriesData`.
  expect(source).toMatch(/Normal\[\(.*\) - \(.*\)\] \/\. \{x -> Rational\[-?\d+, \d+\]\}, 30\]/s);
});

test("a series ours holds is a call left undone, through the Normal that asks for its polynomial", () => {
  const series = ["Series", ["Erfc", "x"], "x", "PositiveInfinity", 1];
  // The kernel evaluates ours too, so a difference from its own polynomial of it would vanish.
  expect(symbolicAgreementSource("wolfram", ["Normal", series] as never, series as never, ["x"])).toBe("Indeterminate");
  expect(symbolicAgreementSource("wolfram", ["Simplify", ["Normal", series]] as never, series as never, ["x"])).toBe(
    "Indeterminate",
  );
  // Ours expanded it: checked.
  expect(
    symbolicAgreementSource("wolfram", ["Normal", series] as never, ["Divide", 1, "x"] as never, ["x"]),
  ).toBeDefined();
});

test("a simplifier around a series is left to the symbolic check, not run at every trial", () => {
  const asked = ["FullSimplify", ["Normal", ["Series", ["Sin", "x"], "x", "x0", 3]]];
  const taylor = ["Add", ["Multiply", "x", ["Cos", "x0"]], ["Sin", "x0"]];
  const source = symbolicAgreementSource("wolfram", asked as never, taylor as never, ["x", "x0"]) as string;
  const [symbolic, trials] = source.split("True, Module[{s = ") as [string, string];
  expect(symbolic).toContain("FullSimplify[Normal[Series[");
  expect(trials).not.toContain("FullSimplify");
  expect(trials).toContain("Normal[Series[Sin[x]");
});

test("the simplifier's time cap is an option, ten seconds by default", () => {
  expect(SYMBOLIC_SECONDS).toBe(10);
  const cap = (seconds?: number) =>
    symbolicAgreementSource("wolfram", expr as never, expected as never, ["x"], seconds) as string;
  expect(cap()).toBe(cap(10));
  expect(cap(75)).toContain("(Times[2, x])], 75, $Aborted]");
  expect(cap(75)).not.toContain("10, $Aborted");
  // A proposition and a `Solve` read it too.
  const solved = symbolicAgreementSource(
    "wolfram",
    ["Solve", ["Equal", "x", "a"], "x"] as never,
    ["List", "a"] as never,
    ["a", "x"],
    75,
  );
  expect(solved).toContain("FullSimplify[v - w], 75, $Aborted");
});

test("wolfram keeps a derivative's variable in the call, and samples the difference the kernel evaluates", () => {
  // Our closed form of d/dx x^3 against Wolfram's own D: D is read at symbolic x, never at 7/3.
  const source = symbolicAgreementSource(
    "wolfram",
    ["D", ["Power", "x", 3], "x"] as never,
    ["Multiply", 3, ["Power", "x", 2]] as never,
    ["x"],
  ) as string;
  expect(source).toContain(
    "FullSimplify[(ReplaceAll[D[Power[x, 3], x], ConditionalExpression[e_, _] :> e]) - (Times[3, Power[x, 2]])]",
  );
  expect(source).not.toContain("Power[Rational");
  expect(source).toContain("/. {x -> Rational[7, 3]}, 30], 10^-12]");
  expect(source).toContain("/. {x -> Rational[-11, 5]}, 30], 10^-12]");
  // A list spec names the variable too, and so does a second derivative (`D[f, x, x]`).
  expect([...derivativeVariables(["D", ["Power", "x", 3], ["List", "x", 2]] as never)]).toEqual(["x"]);
  expect([...derivativeVariables(["D", ["Power", "x", 3], "x", "x"] as never)]).toEqual(["x"]);
  // Ours is wrong by a term: still a symbolic query, decided by the kernel's simplifier, not by the trials.
  const wrong = symbolicAgreementSource("wolfram", ["D", ["Power", "x", 3], "x"] as never, ["Power", "x", 2] as never, [
    "x",
  ]) as string;
  expect(wrong).toContain(
    "FullSimplify[(ReplaceAll[D[Power[x, 3], x], ConditionalExpression[e_, _] :> e]) - (Power[x, 2])]",
  );
  expect(wrong).toContain("/. {x -> Rational[13, 4]}, 30], 10^-12]");
});

test("an indefinite integral's answer is differentiated before it is compared, so a constant between them agrees", () => {
  expect([...indefiniteVariables(["Integrate", ["Sin", "x"], "x"] as never)]).toEqual(["x"]);
  // A definite integral's variable is bound by its limits, not a point to hold.
  expect(indefiniteVariables(["Integrate", "f", ["Limits", "x", 0, 1]] as never).size).toBe(0);
  // Wolfram's antiderivative and ours differ by a constant: their difference is differentiated in x, which is zero.
  const source = symbolicAgreementSource(
    "wolfram",
    ["Integrate", ["Sin", "x"], "x"] as never,
    ["Negate", ["Cos", "x"]] as never,
    ["x"],
  ) as string;
  expect(source).toContain(
    "FullSimplify[D[(ReplaceAll[Integrate[Sin[x], x], ConditionalExpression[e_, _] :> e]) - (Minus[Cos[x]]), x]]",
  );
  expect(source).toContain("/. {x -> Rational[7, 3]}, 30], 10^-12]");
});

test("sympy: every iterator of a multiple integral is bound by it, so only the parameters are sampled", () => {
  const limits = (variable: string) => ["Limits", variable, 0, 1];
  const body = ["Function", ["Block", ["Multiply", "a", "x", "y", "z"]], "x", "y", "z"];
  const source = symbolicAgreementSource(
    "sympy",
    ["Integrate", body, limits("x"), limits("y"), limits("z")] as never,
    ["Divide", "a", 8] as never,
    ["a", "x", "y", "z"],
  ) as string;
  // The iterators stay symbols in every trial; `a` alone takes the sample values.
  expect(source.match(/\(Symbol\("z"\), 0, 1\), \(Symbol\("y"\), 0, 1\), \(Symbol\("x"\), 0, 1\)/g)).toHaveLength(4);
  expect(source).toContain('(Rational(7, 3) * Symbol("x") * Symbol("y") * Symbol("z"))');
  // A bare variable among the limits is the call's own, differentiated in turn.
  expect(
    symbolicAgreementSource(
      "sympy",
      ["Integrate", ["Multiply", "x", "y", "z"], "x", limits("y"), "z"] as never,
      ["Multiply", ["Rational", 1, 4], "x", "z"] as never,
      ["x", "y", "z"],
    ),
  ).toContain('[Symbol("x"), Symbol("z")])');
});

test("rootsAsPowers: a root is its power, and a reciprocal base moves to its positive one", () => {
  expect(rootsAsPowers(["Root", 2, 3] as never)).toEqual(["Power", 2, ["Rational", 1, 3]]);
  // (1/2)^(1/4) is 2^(-1/4): the spelling Wolfram gives the same number.
  const half = rootsAsPowers(["Root", ["Rational", 1, 2], 4] as never);
  expect(half).toEqual(["Power", 2, ["Rational", -1, 4]]);
  expect(rootsAsPowers(["Power", ["Rational", 1, 2], ["Rational", 1, 4]] as never)).toEqual(half);
  expect(rootsAsPowers(["Power", 2, ["Rational", -1, 4]] as never)).toEqual(half);
  // Inside a product, as the Wolfram row's answer spells it.
  const bessel = ["BesselI", ["Rational", -1, 2], ["Sqrt", 2]];
  expect(rootsAsPowers(["Multiply", bessel, ["Root", ["Rational", 1, 2], 4]] as never)).toEqual([
    "Multiply",
    bessel,
    half,
  ]);
  // 2^(1/4) and 2^(1/3) are different numbers and stay unequal.
  expect(rootsAsPowers(["Root", 2, 4] as never)).not.toEqual(rootsAsPowers(["Power", 2, ["Rational", 1, 3]] as never));
});

// A kernel that holds the call ours holds prints it as ours is written; one that computes where ours
// holds must not agree with its own second evaluation of the same call.
const sympyHeldAlike = (source: string): string | undefined => {
  const run = spawnSync("python3", ["-c", `from sympy import *\n${SYMPY_PREAMBLE}\nprint(${source})`], {
    encoding: "utf8",
  });
  return run.status === 0 ? run.stdout.trim() : undefined;
};
const hasSympy = spawnSync("python3", ["-c", "import sympy"]).status === 0;

test("a Python-family kernel's answer is compared with the held call as text, not evaluated again", () => {
  const held = symbolicAgreementSource("sympy", ["Floor", "x"], ["Floor", "x"], ["x"]);
  expect(held).toBe('enumeratio_held_alike(floor(Symbol("x")), "floor(Symbol(\\"x\\"))")');
  expect(symbolicAgreementSource("sage", ["GCD", "x", "y"], ["GCD", "x", "y"], ["x", "y"])).toMatch(
    /^enumeratio_held_alike\(enumeratio_gcd\(.*\), ".*enumeratio_gcd\(.*\)"\)$/,
  );
});

test.skipIf(!hasSympy)("held alike: kernel holds the call, agrees; kernel evaluates where ours holds, does not", () => {
  const verdict = (expr: never, ours: never, free: string[]): string | undefined =>
    sympyHeldAlike(symbolicAgreementSource("sympy", expr, ours, free) as string);
  // Held on both sides: the same call.
  expect(verdict(["Floor", "x"] as never, ["Floor", "x"] as never, ["x"])).toBe("True");
  // SymPy computes gcd(x, y) = 1 where ours holds GCD(x, y).
  expect(verdict(["GCD", "x", "y"] as never, ["GCD", "x", "y"] as never, ["x", "y"])).toBe("NotNumeric");
  // SymPy pulls the constant out of Abs where ours holds Abs(-3x).
  expect(verdict(["Abs", ["Multiply", -3, "x"]] as never, ["Abs", ["Multiply", -3, "x"]] as never, ["x"])).toBe(
    "NotNumeric",
  );
  // A rewrite ours handed back unchanged: held only if the kernel left the form alone too.
  expect(
    sympyHeldAlike('enumeratio_held_alike(Symbol("x") + Symbol("y"), "(Symbol(\\"x\\") + Symbol(\\"y\\"))")'),
  ).toBe("True");
  // SymPy prints a held remainder as Mod(x, 2).
  expect(sympyHeldAlike('enumeratio_held_alike(Mod(Symbol("x"), 2), "(Symbol(\\"x\\") % 2)")')).toBe("True");
  expect(sympyHeldAlike('enumeratio_held_alike(expand(Symbol("x") * (Symbol("y") + 1)), "x*(y+1)")')).toBe(
    "NotNumeric",
  );
});

// SymPy's series and antiderivatives, run in SymPy: one process for the lot.
test.skipIf(!hasSympy)("sympy: a series agrees up to the order both claim, an antiderivative up to a constant", () => {
  const sin = ["Sin", "x"];
  const power = (base: unknown, exponent: number) => ["Power", base, exponent];
  const term = (coefficient: unknown, exponent: number) => ["Multiply", coefficient, power("x", exponent)];
  const taylor = ["Add", ["Negate", ["Divide", power("x", 3), 6]], "x"];
  const cases: [string, unknown, unknown, string[]][] = [
    // Ours claims O(x^5) of a series asked to x^3: compared through x^3 (SymPy's order is one past ours).
    ["through the requested order", ["Series", sin, "x", 0, 3], ["Add", taylor, ["BigO", power("x", 5)]], ["x"]],
    // A wrong coefficient below the order both claim is a disagreement.
    [
      "wrong coefficient",
      ["Series", sin, "x", 0, 3],
      ["Add", term(["Rational", 1, 6], 3), "x", ["BigO", power("x", 5)]],
      ["x"],
    ],
    // Past ours' own claim nothing is compared: x + O(x^3) agrees with sin x through x^2.
    ["past ours' claim", ["Series", sin, "x", 0, 5], ["Add", "x", ["BigO", power("x", 3)]], ["x"]],
    // A polynomial (as `Normal` gives) has no O-term; the requested order bounds it.
    ["normal", ["Normal", ["Series", sin, "x", 0, 3]], taylor, ["x"]],
    // At infinity the order is a negative power of x.
    [
      "at infinity",
      ["Series", ["Arctan", "x"], "x", "PositiveInfinity", 3],
      [
        "Add",
        term(["Rational", 1, 3], -3),
        ["Divide", -1, "x"],
        ["Multiply", ["Rational", 1, 2], "Pi"],
        ["BigO", power("x", -5)],
      ],
      ["x"],
    ],
    // About another point, the powers are those of x - a.
    [
      "off center",
      ["Series", ["Exp", "x"], "x", 1, 2],
      [
        "Add",
        "ExponentialE",
        ["Multiply", "ExponentialE", ["Add", "x", -1]],
        ["Multiply", ["Rational", 1, 2], "ExponentialE", power(["Add", "x", -1], 2)],
        ["BigO", power(["Add", "x", -1], 3)],
      ],
      ["x"],
    ],
    // A log is the coefficient of its power.
    [
      "logarithmic",
      ["Series", ["Divide", ["Ln", "x"], "x"], "x", "PositiveInfinity", 3],
      ["Divide", ["Ln", "x"], "x"],
      ["x"],
    ],
    // Taken from below, a log at its branch point is another expansion: not comparable.
    [
      "log from below",
      ["Series", ["Multiply", sin, ["Ln", "x"]], "x", 0, 3],
      ["Add", ["Multiply", "x", ["Ln", "x"]], ["Multiply", ["Rational", -1, 6], power("x", 3), ["Ln", "x"]]],
      ["x"],
    ],
    ["antiderivative", ["Integrate", sin, "x"], ["Negate", ["Cos", "x"]], ["x"]],
    ["antiderivative up to a constant", ["Integrate", sin, "x"], ["Subtract", 1, ["Cos", "x"]], ["x"]],
    ["wrong antiderivative", ["Integrate", sin, "x"], ["Cos", "x"], ["x"]],
    [
      "definite with a parameter",
      ["Integrate", power("x", 3), ["Limits", "x", 0, "a"]],
      ["Divide", power("a", 4), 4],
      ["a", "x"],
    ],
    // An order of zero claims no terms: it agrees with nothing, as a series that has none below its order does.
    ["claiming no terms", ["Series", sin, "x", 0, 3], ["BigO", power("x", 0)], ["x"]],
    ["a bare O-term against terms", ["Series", sin, "x", 0, 3], ["BigO", power("x", 4)], ["x"]],
    ["no terms on either side", ["Series", power("x", 5), "x", 0, 3], ["BigO", power("x", 4)], ["x"]],
    ["no terms against a term", ["Series", power("x", 5), "x", 0, 3], ["Add", "x", ["BigO", power("x", 4)]], ["x"]],
    // SymPy's series is from above by default: sqrt(x**2) is x there and -x from below, where Wolfram's is two-sided.
    ["one side only", ["Series", ["Sqrt", power("x", 2)], "x", 0, 2], ["Add", "x", ["BigO", power("x", 3)]], ["x"]],
    // A constant that jumps, or depends on the side of a branch point, is no constant.
    ["jump", ["Integrate", "x", "x"], ["Add", ["Divide", power("x", 2), 2], ["Sign", "x"]], ["x"]],
    [
      "branch",
      ["Integrate", ["Divide", 1, ["Add", 1, power("x", 2)]], "x"],
      ["Negate", ["Arctan", ["Divide", 1, "x"]]],
      ["x"],
    ],
    ["side-dependent constant", ["Integrate", ["Divide", 1, "x"], "x"], ["Ln", ["Negate", "x"]], ["x"]],
    // Separate integrals aren't differentiated in each other's variables.
    [
      "separate integrals",
      ["Add", ["Integrate", sin, "x"], ["Integrate", ["Cos", "y"], "y"]],
      ["Add", ["Negate", ["Cos", "x"]], ["Multiply", 2, "x"], ["Sin", "y"]],
      ["x", "y"],
    ],
  ];
  const program = cases.map(([, expr, ours, free]) => {
    const source = symbolicAgreementSource("sympy", expr as never, ours as never, free);
    expect(source).toBeDefined();
    return `print(${source})`;
  });
  // A variable of integration that is in neither answer decides nothing.
  program.push('print(enumeratio_antiderivative_agree(Symbol("x") + 1, Symbol("x"), [Symbol("y")]))');
  // The difference is -1 wherever it is defined, but it is undefined at every negative sample point: constancy across
  // both signs isn't established.
  program.push(
    'P = (Symbol("x") + Rational(13, 4)) * (Symbol("x") + Rational(7, 3)) * (Symbol("x") + Rational(1, 2))\n' +
      'print(enumeratio_antiderivative_agree(log(1 / P), 1 - log(P), [Symbol("x")]))',
  );
  const run = spawnSync("python3", ["-c", `from sympy import *\n${SYMPY_PREAMBLE}\n${program.join("\n")}`], {
    encoding: "utf8",
  });
  expect(run.stderr).toBe("");
  const verdicts = run.stdout.trim().split("\n");
  expect(Object.fromEntries(cases.map(([label], i) => [label, verdicts[i]]))).toEqual({
    "through the requested order": "True",
    "wrong coefficient": "False",
    "past ours' claim": "True",
    normal: "True",
    "at infinity": "True",
    "off center": "True",
    logarithmic: "True",
    "log from below": "None",
    antiderivative: "True",
    "antiderivative up to a constant": "True",
    "wrong antiderivative": "False",
    "definite with a parameter": "True",
    "claiming no terms": "None",
    "a bare O-term against terms": "False",
    "no terms on either side": "None",
    "no terms against a term": "False",
    "one side only": "None",
    jump: "None",
    branch: "None",
    "side-dependent constant": "None",
    "separate integrals": "None",
  });
  expect(verdicts[cases.length]).toBe("None");
  expect(verdicts[cases.length + 1]).toBe("None");
});

const hasPython = spawnSync("python3", ["-c", "pass"]).status === 0;

// The held call reaches Python as a JSON string literal; whatever ours' source holds must survive it.
test.skipIf(!hasPython)("a held call's text round-trips through its Python literal", () => {
  const text = `f("a", 'b')\n\\ \\n #   é`;
  const literal = JSON.stringify(text);
  const run = spawnSync(
    "python3",
    ["-I", "-c", `import sys\nsys.stdout.write("1" if ${literal} == sys.stdin.read() else "0")`],
    { encoding: "utf8", input: text },
  );
  expect(run.stdout).toBe("1");
});

// The Sage helpers, run in Sage itself. Skipped without it: the weekly Sage job (and any machine with
// `sage` on PATH) runs them.
const hasSage = spawnSync("sage", ["--version"]).status === 0;
const sage = (cases: readonly string[]): string[] => {
  const program = [
    preludeFor("sage").preamble,
    "import json",
    `cases = json.loads(${JSON.stringify(JSON.stringify(cases))})`,
    "out = []",
    "for c in cases:",
    "    try:",
    "        out.append(repr(sage_eval(c, locals=globals())))",
    "    except Exception as e:",
    '        out.append("ERROR " + type(e).__name__)',
    'print("RESULT" + json.dumps(out))',
  ].join("\n");
  const run = spawnSync("sage", ["-c", program], { encoding: "utf8", timeout: 240_000 });
  const line = run.stdout.split("\n").find((l) => l.startsWith("RESULT"));
  if (line === undefined) throw new Error(`sage said nothing: ${run.stderr}`);
  return JSON.parse(line.slice("RESULT".length)) as string[];
};

test.skipIf(!hasSage)(
  "sage helpers: Equal, N, Mod, Sign, Floor and Ceil decide what their comments say",
  () => {
    const equal = (a: string, b: string): string => `enumeratio_equal(${a}, ${b})`;
    const x = 'var("x")';
    const cases: [string, string][] = [
      // Approximate operands compare to a relative 1e-12, including floats inside an expression.
      [equal("0.1 + 0.2", "0.3"), "True"],
      [equal("polylog(2, 0.5) + 0.5*log(2)^2", "0.582240526465012 + 0.5*log(2)^2"), "True"],
      [equal(`0.1*${x} + 1e-15*${x}`, `0.100000000000001*${x}`), "True"],
      [equal(`0.1*${x} + 1e-15*${x}`, `0.2*${x}`), "False"],
      // Exact operands compare relative to their size, so a tiny value is not zero.
      [equal("exp(-200)", "0"), "False"],
      [equal("exp(-200)*log(2)", "exp(-200)*log(3)"), "False"],
      [equal("log(2) + log(3)", "log(6)"), "True"],
      // A negative and a complex point are sampled, and no simplifier that assumes reals is trusted.
      [equal(`abs(${x})^2`, `${x}^2`), "False"],
      [equal(`sqrt(${x}^2)`, x), "False"],
      [equal('log(var("a")*var("b"))', 'log(var("a")) + log(var("b"))'), "False"],
      [equal(`sin(${x})^2 + cos(${x})^2`, "1"), "True"],
      // N: an approximate argument keeps the bits it has at any digits; a symbolic one stays as it is.
      ["enumeratio_n(polylog(2, 0.5), 30)", "0.582240526465012"],
      ["enumeratio_n(cos(10^100))", "-0.928081905074655"],
      [`enumeratio_n(${x})`, "x"],
      ['enumeratio_n(function("f")(2))', "f(2)"],
      // Mod is a - b floor(a/b) off the integers, and has no symbolic form.
      ["enumeratio_mod(3.0, 2)", "1.00000000000000"],
      ["enumeratio_mod(4.0, -3)", "-2.00000000000000"],
      ["enumeratio_mod(-4.0, 3)", "2.00000000000000"],
      [`enumeratio_mod(${x}, 2)`, "ERROR TypeError"],
      // A symbolic argument, or an unevaluated call, is left alone.
      [`enumeratio_sign(${x})`, "sgn(x)"],
      ['enumeratio_sign(function("f")(2))', "sgn(f(2))"],
      ["enumeratio_sign(-3 + 4*I)", "4/5*I - 3/5"],
      [`enumeratio_floor(${x})`, "floor(x)"],
      ['enumeratio_floor(function("f")(2))', "floor(f(2))"],
      [`enumeratio_ceil(${x})`, "ceil(x)"],
      ["enumeratio_ceil(2.5 + 3.5*I)", "4*I + 3"],
      // Sage prints sign as sgn; a spaced pair of names is not one name.
      [`enumeratio_held_alike(sgn(${x}), 'enumeratio_sign(SR.var("x"))')`, "True"],
      ["enumeratio_held_alike(1, 'x y')", "'NotNumeric'"],
    ];
    expect(sage(cases.map(([source]) => source))).toEqual(cases.map(([, answer]) => answer));
  },
  300_000,
);

// The proposition check reads an inexact difference as zero relative to the values compared. Skipped
// without wolframscript (one kernel, one short run); the Wolfram scan exercises it too.
const hasWolfram = spawnSync("wolframscript", ["-version"]).status === 0;
test.skipIf(!hasWolfram)(
  "wolfram proposition: inexact bounds agree to a relative 1e-12, exact ones exactly",
  ({ skip }) => {
    const cases: [string, string, string][] = [
      ["y <= 0.5207864124022675", "y <= 0.5207864124022676", "True"],
      ["y <= 1.*^6", "y <= 1000000.0000001", "True"],
      ["y <= 0.", "y <= 0.", "True"],
      ["y <= 1.*^-14", "y <= 3.*^-14", "False"],
      ["y <= 1.*^-20", "y <= 2.*^-20", "False"],
      ["y <= 1.*^6", "y <= 1000001.", "False"],
      ["y <= 1/3", "y <= 2/6", "True"],
      ["y <= 1/3", "y <= 333333333333/1000000000000", "False"],
    ];
    const sources = cases.map(([theirs, ours]) => propositionAgreementSource(theirs, ours, 10));
    const code = `{${sources.join(", ")}}`;
    const attempt = () => {
      const r = spawnSync("wolframscript", ["-code", code], { encoding: "utf8", timeout: 90_000 });
      return { stdout: r.stdout, stderr: r.stderr, error: r.error, timedOut: r.signal === "SIGTERM" };
    };
    // No answer (slots busy, or no license): retry once, then skip rather than call it a mismatch.
    let run = attempt();
    if (kernelUnavailable(run)) run = attempt();
    if (kernelUnavailable(run)) skip("no Wolfram kernel answered (license slots busy, or lapsed?)");
    expect(run.stdout.trim()).toBe(`{${cases.map(([, , answer]) => answer).join(", ")}}`);
  },
  120_000,
);

test("sympy: a transform is taken with its parameters symbolic and its answer sampled", () => {
  // SymPy's inverse Laplace transform of a rational parameter can be a different function, and a
  // number in the variable slot raises (`inverse_laplace_transform(F, s, 13/4)`).
  const call = [
    "InverseLaplaceTransform",
    ["Divide", "s", ["Power", ["Add", ["Power", "a", 2], ["Power", "s", 2]], 2]],
    "s",
    "t",
  ];
  const source = symbolicAgreementSource(
    "sympy",
    call as never,
    ["Divide", ["Multiply", "t", ["Sin", ["Multiply", "a", "t"]]], ["Multiply", 2, "a"]] as never,
    ["a", "s", "t"],
  ) as string;
  // The call itself keeps `a` and `t` symbols in every trial; the sample values go to what it answers.
  expect(source).not.toContain("Rational(7, 3))**2");
  expect(source).not.toMatch(/Symbol\("s"\), Rational\(/);
  expect(source).toContain('.subs({Symbol("a"): Rational(7, 3), Symbol("t"): Rational(13, 4)})');
  expect(source).not.toContain('Symbol("s"): Rational');
});
