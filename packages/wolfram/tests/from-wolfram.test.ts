import { expect, test } from "vite-plus/test";
import { fromWolfram } from "../src/from-wolfram.ts";
import { type MathJson, toWolfram } from "../src/to-wolfram.ts";

test("numbers, in every shape FullForm prints", () => {
  expect(fromWolfram("42")).toBe(42);
  expect(fromWolfram("-3.5")).toBe(-3.5);
  expect(fromWolfram("2.")).toBe(2);
  expect(fromWolfram("1.5*^3")).toBe(1500);
  expect(fromWolfram("1.`*^-11")).toBe(1e-11);
  expect(fromWolfram("3.141592653589793`")).toBeCloseTo(Math.PI);
  expect(fromWolfram("3.1415926535897932385`20.")).toBeCloseTo(Math.PI);
  expect(fromWolfram("9.332621544394415`*^157")).toBeCloseTo(9.332621544394415e157);
});

test("symbols, with the reverse of the SYMBOLS map", () => {
  expect(fromWolfram("x")).toBe("x");
  expect(fromWolfram("Pi")).toBe("Pi");
  expect(fromWolfram("E")).toBe("ExponentialE");
  expect(fromWolfram("I")).toBe("ImaginaryUnit");
  expect(fromWolfram("Infinity")).toBe("PositiveInfinity");
  expect(fromWolfram("-Infinity")).toBe("NegativeInfinity");
  expect(fromWolfram("Indeterminate")).toBe("Indeterminate");
});

test("True/False round-trip as MathJSON symbol strings, not JS booleans", () => {
  expect(fromWolfram("True")).toBe("True");
  expect(fromWolfram("False")).toBe("False");
  // An option value, as this codebase writes truth values elsewhere -- a generic structural
  // round-trip, independent of whether our own heads still read `GaussianIntegers` as a KEY
  // (they don't; see `Over` below).
  const expr: MathJson = ["IsPrime", 5, ["KeyValuePair", "GaussianIntegers", "True"]];
  expect(fromWolfram(toWolfram(expr))).toEqual(expr);
});

test("Over -> GaussianIntegers, our own ring option, transpiles to Wolfram's GaussianIntegers -> True", () => {
  // #417's retirement: our heads read the ring off `Over`'s VALUE, never a `GaussianIntegers`
  // KEY -- but Wolfram's own IsPrime/FactorInteger/Divisors/… still spell the same choice as
  // `GaussianIntegers -> True`, so the oracle rows keep agreeing.
  expect(toWolfram(["IsPrime", 5, ["KeyValuePair", "Over", "GaussianIntegers"]])).toBe(
    "PrimeQ[5, Rule[GaussianIntegers, True]]",
  );
  expect(toWolfram(["KeyValuePair", "Over", "Integers"])).toBe("Rule[GaussianIntegers, False]");
});

test("FullForm's DirectedInfinity spellings", () => {
  expect(fromWolfram("DirectedInfinity[1]")).toBe("PositiveInfinity");
  expect(fromWolfram("DirectedInfinity[-1]")).toBe("NegativeInfinity");
  expect(fromWolfram("DirectedInfinity[]")).toBe("ComplexInfinity");
  expect(fromWolfram("DirectedInfinity[I]")).toEqual(["DirectedInfinity", "ImaginaryUnit"]);
});

test("Head[args], with the reverse of the HEADS map", () => {
  expect(fromWolfram("Binomial[10, 3]")).toEqual(["Binomial", 10, 3]);
  expect(fromWolfram("Plus[x, 1]")).toEqual(["Add", "x", 1]);
  expect(fromWolfram("Times[2, x]")).toEqual(["Multiply", 2, "x"]);
  expect(fromWolfram("EulerPhi[12]")).toEqual(["Totient", 12]);
  expect(fromWolfram("StirlingS2[5, 2]")).toEqual(["Stirling", 5, 2]);
  expect(fromWolfram("LogGamma[5]")).toEqual(["GammaLn", 5]);
  expect(fromWolfram("PrimeQ[7]")).toEqual(["IsPrime", 7]);
  expect(fromWolfram("Part[List[1, 2, 3], -1]")).toEqual(["At", ["List", 1, 2, 3], -1]);
  expect(fromWolfram("Complement[List[1, 2], List[2]]")).toEqual(["SetMinus", ["List", 1, 2], ["List", 2]]);
  expect(fromWolfram("Rational[-7813, 3240]")).toEqual(["Rational", -7813, 3240]);
  expect(fromWolfram("Complex[0., 2.]")).toEqual(["Complex", 0, 2]);
  expect(fromWolfram("Det[List[List[1, 2], List[3, 4]]]")).toEqual([
    "Determinant",
    ["List", ["List", 1, 2], ["List", 3, 4]],
  ]);
  // EvenQ used to fall through unchanged here; now that IsEven: "EvenQ" is in HEADS, a
  // head passed as a value reverses to its compute-engine name too (see the ArcCsc etc.
  // and IsOdd/IsEven tests below).
  expect(fromWolfram("Select[List[1, 2, 3], EvenQ]")).toEqual(["Filter", ["List", 1, 2, 3], "IsEven"]);
  expect(fromWolfram("Dimensions[List[1, 2]]")).toEqual(["Shape", ["List", 1, 2]]);
  expect(fromWolfram("ConstantArray[5, 3]")).toEqual(["Repeat", 5, 3]);
  expect(fromWolfram("CompositeQ[9]")).toEqual(["IsComposite", 9]);
});

test("Total is our Sum given a plain list, no iterator", () => {
  expect(fromWolfram("Total[List[1, 2, 3]]")).toEqual(["Sum", ["List", 1, 2, 3]]);
});

test("Divisible(n, m) swaps to our Divides(a, b)", () => {
  expect(fromWolfram("Divisible[4, 2]")).toEqual(["Divides", 2, 4]);
});

test("AllTrue/AnyTrue rename back to All/Any", () => {
  expect(fromWolfram("AllTrue[{1, 2, 3}, Positive]")).toEqual(["All", ["List", 1, 2, 3], "Positive"]);
  expect(fromWolfram("AnyTrue[{1, 2, 3}, Negative]")).toEqual(["Any", ["List", 1, 2, 3], "Negative"]);
});

test("Fold keeps the same (f, init, xs) order", () => {
  expect(fromWolfram("Fold[Plus, 0, {1, 2, 3}]")).toEqual(["Fold", "Add", 0, ["List", 1, 2, 3]]);
});

test("Array, FoldList and Accumulate are straight renames of our own heads", () => {
  expect(fromWolfram("Array[f, 3]")).toEqual(["Array", "f", 3]);
  expect(fromWolfram("Array[f, {2, 3}]")).toEqual(["Array", "f", ["List", 2, 3]]);
  expect(fromWolfram("FoldList[Plus, {1, 2, 3}]")).toEqual(["FoldList", "Add", ["List", 1, 2, 3]]);
  expect(fromWolfram("Accumulate[{1, 2, 3}]")).toEqual(["Accumulate", ["List", 1, 2, 3]]);
});

test("nested expressions", () => {
  expect(fromWolfram("Equal[Binomial[10, 3], Binomial[10, 7]]")).toEqual([
    "Equal",
    ["Binomial", 10, 3],
    ["Binomial", 10, 7],
  ]);
});

test("{list} literal", () => {
  expect(fromWolfram("{1, 2, 3}")).toEqual(["List", 1, 2, 3]);
  expect(fromWolfram("{x, {1, 2}}")).toEqual(["List", "x", ["List", 1, 2]]);
});

test("string literals come back as the 'quoted' MathJSON shorthand", () => {
  expect(fromWolfram('"hello"')).toBe("'hello'");
  expect(fromWolfram('"with \\"quotes\\""')).toBe("'with \"quotes\"'");
  expect(fromWolfram('ModularTrace["LRLR"]')).toEqual(["ModularTrace", "'LRLR'"]);
});

test("Log arg-swap reverses cleanly for the explicit-base form", () => {
  expect(fromWolfram("Log[x]")).toEqual(["Ln", "x"]); // 1-arg Log is natural log
  expect(fromWolfram("Log[2, x]")).toEqual(["Log", "x", 2]); // base-first -> value-first
});

test("Wolfram's own string escapes come back as the characters they name", () => {
  expect(fromWolfram(String.raw`"\:03e8\:03e9"`)).toBe("'\u03e8\u03e9'");
  expect(fromWolfram(String.raw`"\|01f600"`)).toBe("'\u{1f600}'");
  expect(fromWolfram(String.raw`"a\\:03e8"`)).toBe("'a\\:03e8'");
});

test("a blank pattern comes back as the wildcard string toWolfram passed through", () => {
  expect(fromWolfram("Count[List[1, a, 2, b], _Integer]")).toEqual(["Count", ["List", 1, "a", 2, "b"], "_Integer"]);
  expect(fromWolfram(toWolfram(["Count", ["List", 1, 2], "_Integer"]))).toEqual(["Count", ["List", 1, 2], "_Integer"]);
  expect(fromWolfram("f[__, ___Real]")).toEqual(["f", "__", "___Real"]);
});

test("structural forms with an unambiguous shape are reversed", () => {
  expect(fromWolfram("Slot[1]")).toBe("_1");
  expect(fromWolfram(toWolfram(["Function", ["Power", "_", 2]]))).toEqual(["Function", ["Power", "_1", 2]]);
  expect(fromWolfram("Function[Greater[Slot[1], Slot[2]]]")).toEqual(["Function", ["Greater", "_1", "_2"]]);
  expect(fromWolfram("Function[x, Plus[x, 1]]")).toEqual(["Function", ["Add", "x", 1], "x"]);
  expect(fromWolfram("Function[List[x, y], Times[x, y]]")).toEqual(["Function", ["Multiply", "x", "y"], "x", "y"]);
  expect(fromWolfram(toWolfram(["Function", ["Multiply", "x", "y"], "x", "y"]))).toEqual([
    "Function",
    ["Multiply", "x", "y"],
    "x",
    "y",
  ]);
  expect(fromWolfram("Clip[5, List[0, 3]]")).toEqual(["Clamp", 5, 0, 3]);
  expect(fromWolfram("Clip[1.5]")).toEqual(["Clamp", 1.5]);
  expect(fromWolfram("Total[List[1, 2]]")).toEqual(["Sum", ["List", 1, 2]]);
  expect(fromWolfram("Apply[Times, List[1, 2]]")).toEqual(["Product", ["List", 1, 2]]);
  expect(fromWolfram("Sum[f[k], List[k, 0, 4]]")).toEqual(["Sum", ["f", "k"], ["Tuple", "k", 0, 4]]);
});

test("unmapped heads pass through unchanged", () => {
  expect(fromWolfram("Wibble[1, 2]")).toEqual(["Wibble", 1, 2]);
});

test("whitespace between tokens is insignificant", () => {
  expect(fromWolfram("Plus[ 1 ,  2 ]")).toEqual(["Add", 1, 2]);
});

test("round-trips through toWolfram for expressions using mapped heads", () => {
  const cases: MathJson[] = [
    42,
    -3.5,
    1e-11,
    "Pi",
    "ExponentialE",
    "ImaginaryUnit",
    "'LRLR'",
    ["Binomial", 10, 3],
    ["Add", "x", 1],
    ["Multiply", 2, "x"],
    ["Power", "x", 2],
    ["List", 1, 2, 3],
    ["Stirling", 5, 2],
    ["Totient", 12],
    ["GammaLn", 5],
    ["Arcsin", "x"],
    ["Ceil", 2.3],
    ["Log", "x", 2], // explicit-base Log round-trips; the 1-arg base-10 form doesn't
    ["Equal", ["Binomial", 10, 3], ["Binomial", 10, 7]],
    ["Clamp", 5, 0, 3],
    ["Sum", ["Stirling", 4, "k"], ["Tuple", "k", 0, 4]],
    ["Product", ["List", 1, 2, 3]],
    ["Sort", ["List", 3, 1, 2], ["Function", ["Greater", "_1", "_2"]]],
    ["ModularTrace", "'LRLR'"],
  ];
  for (const value of cases) {
    expect(fromWolfram(toWolfram(value))).toEqual(value);
  }
});

test("known-lossy cases are documented, not inverted, by fromWolfram", () => {
  // CE's 1-arg base-10 Log serialises to an explicit-base Wolfram call, which
  // parses back as an explicit-base CE Log rather than the original 1-arg form.
  expect(toWolfram(["Log", "x"])).toBe("Log[10, x]");
  expect(fromWolfram("Log[10, x]")).toEqual(["Log", "x", 10]);

  // Root(x, n) serialises to a plain Power/Divide expression; fromWolfram has
  // no way to recover the original "Root" head from that shape.
  expect(toWolfram(["Root", "x", 3])).toBe("Power[x, Divide[1, 3]]");
  expect(fromWolfram("Power[x, Divide[1, 3]]")).toEqual(["Power", "x", ["Divide", 1, 3]]);

  // Round's step passes through; a Set becomes a Union of one list.
  // 3.14159 is an arbitrary round-trip value here, not Math.PI: it must survive
  // toWolfram/fromWolfram with its typed digits intact, not a full-precision constant.
  expect(fromWolfram(toWolfram(["Round", 3.14159, 2]))).toEqual(["Round", 3.14159, 2]);
  expect(fromWolfram(toWolfram(["Set", 1, 2]))).toEqual(["Union", ["List", 1, 2]]);
});

test("a context-qualified name comes back as the bare head", () => {
  expect(fromWolfram("enumeratio`Area[DyckPath[List[1, 0]]]")).toEqual(["Area", ["DyckPath", ["List", 1, 0]]]);
  expect(fromWolfram("enumeratio`Order")).toBe("Order");
});

test("iterator and interval shapes land in compute-engine's", () => {
  expect(fromWolfram("Integrate[f[x], {x, 0, 1}]")).toEqual(["Integrate", ["f", "x"], ["Limits", "x", 0, 1]]);
  expect(fromWolfram("Integrate[f[x], x]")).toEqual(["Integrate", ["f", "x"], "x"]);
  expect(fromWolfram("Interval[{0, 1}]")).toEqual(["Interval", 0, 1]);
  expect(fromWolfram("Mod[a, n, 1]")).toEqual(["Add", 1, ["Mod", ["Subtract", "a", 1], "n"]]);
  expect(toWolfram(["Integrate", ["f", "x"], ["Limits", "x", 0, 1]])).toBe("Integrate[f[x], List[x, 0, 1]]");
  expect(toWolfram(["Interval", 0, 1])).toBe("Interval[List[0, 1]]");
});

test("ArcCsc/ArcSec/ArcCoth/ArcCsch/ArcSech rename back to Arccsc/Arcsec/Arcoth/Arcsch/Arsech", () => {
  expect(fromWolfram("ArcCsc[2]")).toEqual(["Arccsc", 2]);
  expect(fromWolfram("ArcSec[2]")).toEqual(["Arcsec", 2]);
  expect(fromWolfram("ArcCoth[2]")).toEqual(["Arcoth", 2]);
  expect(fromWolfram("ArcCsch[2]")).toEqual(["Arcsch", 2]);
  expect(fromWolfram("ArcSech[Rational[1, 2]]")).toEqual(["Arsech", ["Rational", 1, 2]]);
});

test("ArcCot does NOT rename back to Arccot — the principal ranges disagree, so it passes through", () => {
  expect(fromWolfram("ArcCot[-1]")).toEqual(["ArcCot", -1]);
});

test("OddQ/EvenQ rename back to IsOdd/IsEven", () => {
  expect(fromWolfram("OddQ[3]")).toEqual(["IsOdd", 3]);
  expect(fromWolfram("EvenQ[4]")).toEqual(["IsEven", 4]);
});

test("MemberQ renames back to Contains, same argument order", () => {
  expect(fromWolfram("MemberQ[List[1, 2, 3], 2]")).toEqual(["Contains", ["List", 1, 2, 3], 2]);
});

test("DeleteDuplicates renames back to Unique", () => {
  expect(fromWolfram("DeleteDuplicates[List[1, 2, 2, 3]]")).toEqual(["Unique", ["List", 1, 2, 2, 3]]);
});

test("a bare Wolfram base in IntegerDigits/FromDigits stays bare, not rewrapped as PositionalNumerals", () => {
  expect(fromWolfram("IntegerDigits[2147, 2]")).toEqual(["IntegerDigits", 2147, 2]);
  expect(fromWolfram("FromDigits[List[1, 0, 1], 2]")).toEqual(["FromDigits", ["List", 1, 0, 1], 2]);
});

test("a rule written infix reads back as a Rule call", () => {
  expect(fromWolfram('{GraphLayout -> "StarEmbedding"}')).toEqual(fromWolfram('{Rule[GraphLayout, "StarEmbedding"]}'));
  expect(fromWolfram("x -> y -> z")).toEqual(fromWolfram("Rule[x, Rule[y, z]]"));
});

test("Midpoint's two points travel as Wolfram's list of two", () => {
  expect(toWolfram(["Midpoint", ["List", 1, 1], ["List", 2, 3]])).toBe("Midpoint[List[List[1, 1], List[2, 3]]]");
  expect(fromWolfram("Midpoint[List[List[1, 1], List[2, 3]]]")).toEqual(["Midpoint", ["List", 1, 1], ["List", 2, 3]]);
});

test("a named character reads back as the character", () => {
  expect(fromWolfram('"\\[Limit]\\[Alpha]a"')).toBe("'\uf438\u03b1a'");
  // The other two escapes a kernel prints: a UTF-16 unit and a code point.
  expect(fromWolfram(String.raw`"\:03e8\|01f600"`)).toBe("'Ϩ\u{1f600}'");
  // A name the table lacks stays as the kernel wrote it.
  expect(fromWolfram('"\\[NoSuchName]"')).toBe("'\\[NoSuchName]'");
});

test("a Function of slot parameters is Wolfram's anonymous one", () => {
  expect(toWolfram(["Function", ["Block", ["Power", "_1", 2]], "_1"])).toBe("Function[Power[Slot[1], 2]]");
});

test("Re reads back as Real, the name compute-engine canonicalises it to", () => {
  expect(fromWolfram("Re[x]")).toEqual(["Real", "x"]);
});

test("an elliptic integral with an amplitude reads back as the incomplete one", () => {
  expect(fromWolfram("EllipticE[m]")).toEqual(["EllipticE", "m"]);
  expect(fromWolfram("EllipticE[p, m]")).toEqual(["IncompleteEllipticE", "p", "m"]);
  expect(fromWolfram("EllipticF[p, m]")).toEqual(["IncompleteEllipticF", "p", "m"]);
  expect(fromWolfram("EllipticPi[n, m]")).toEqual(["EllipticPi", "n", "m"]);
  expect(fromWolfram("EllipticPi[n, p, m]")).toEqual(["IncompleteEllipticPi", "n", "p", "m"]);
});

test("tags: a precision or accuracy mark is kept on the number when asked for", () => {
  expect(fromWolfram("9.9006562292958982507`15.95*^301029", { tags: true })).toEqual({
    num: "9.9006562292958982507e301029",
    precision: 15.95,
  });
  expect(fromWolfram("0``69.3", { tags: true })).toEqual({ num: "0", accuracy: 69.3 });
  // A machine real carries no mark, and the default drops them all.
  expect(fromWolfram("1.5`", { tags: true })).toBe(1.5);
  expect(fromWolfram("0.125`2.")).toBe(0.125);
  expect(fromWolfram("0``69.3")).toBe(0);
});

test("Series and the SeriesData it answers with", () => {
  expect(fromWolfram("Series[Exp[x], List[x, 0, 3]]")).toEqual(["Series", ["Exp", "x"], "x", 0, 3]);
  expect(fromWolfram("SeriesData[x, 0, List[1, 1, Rational[1, 2], Rational[1, 6]], 0, 4, 1]")).toEqual([
    "Add",
    1,
    "x",
    ["Multiply", ["Rational", 1, 2], ["Power", "x", 2]],
    ["Multiply", ["Rational", 1, 6], ["Power", "x", 3]],
    ["BigO", ["Power", "x", 4]],
  ]);
  // A Puiseux series about a shifted point: x0 enters the base, den the exponents.
  expect(fromWolfram("SeriesData[x, 1, List[2], 1, 3, 2]")).toEqual([
    "Add",
    ["Multiply", 2, ["Power", ["Subtract", "x", 1], ["Rational", 1, 2]]],
    ["BigO", ["Power", ["Subtract", "x", 1], ["Rational", 3, 2]]],
  ]);
});

test("Derivative[n][f][x] is the nth derivative of f applied to x", () => {
  expect(fromWolfram("Derivative[2][f]")).toEqual(["Derivative", "f", 2]);
  expect(fromWolfram("Derivative[2][f][x]")).toEqual(["Apply", ["Derivative", "f", 2], "x"]);
  expect(fromWolfram("f[x][y]")).toEqual(["Apply", ["f", "x"], "y"]);
});

test("ColorData[spec][t] is ColorData(spec, t)", () => {
  expect(fromWolfram('ColorData["Magma"][z]')).toEqual(["ColorData", "'Magma'", "z"]);
  expect(fromWolfram('ColorData["Magma"]')).toEqual(["ColorData", "'Magma'"]);
});

test("names Wolfram spells for something ours spells differently", () => {
  expect(fromWolfram("Reduce[Greater[x, 0], x]")).toEqual(["ReduceConditions", ["Greater", "x", 0], "x"]);
  expect(fromWolfram("Root[Function[x, f], 1]")).toEqual(["PolynomialRoot", "f", "x", 1]);
  expect(fromWolfram("PartitionsP[10]")).toEqual(["Count", ["IntegerPartitions", 10]]);
  expect(fromWolfram("Signature[List[2, 1, 3]]")).toEqual(["Sign", ["Permutation", ["List", 2, 1, 3]]]);
  expect(fromWolfram("ProductLog[-1, z]")).toEqual(["LambertW", "z", -1]);
  expect(fromWolfram("UnsameQ[a, b]")).toEqual(["Not", ["Same", "a", "b"]]);
  expect(fromWolfram("Insert[xs, y, 2]")).toEqual(["Insert", "xs", 2, "y"]);
  expect(fromWolfram("Residue[f, List[z, 0]]")).toEqual(["Residue", "f", "z", 0]);
});

test("PermutationLength, PermutationMax and PermutationMin read as Length, Max and Min of the support", () => {
  const support = ["PermutationSupport", ["Permutation", ["List", 2, 3, 1]]];
  expect(fromWolfram("PermutationLength[List[2, 3, 1]]")).toEqual(["Length", support]);
  expect(fromWolfram("PermutationMax[List[2, 3, 1]]")).toEqual(["Max", 0, support]);
  expect(fromWolfram("PermutationMin[List[2, 3, 1]]")).toEqual(["Min", "PositiveInfinity", support]);
});

test("Range[a, b] states its step: ours counts down without one, Wolfram's is empty", () => {
  expect(fromWolfram("Range[1, n]")).toEqual(["Range", 1, "n", 1]);
  expect(fromWolfram("Range[n]")).toEqual(["Range", 1, "n", 1]);
  expect(fromWolfram("Range[1, 10, 2]")).toEqual(["Range", 1, 10, 2]);
});

test("Modulus -> p is working over the integers mod p", () => {
  expect(fromWolfram("Modulus -> 5")).toEqual(["KeyValuePair", "Over", ["QuotientRing", "Integers", 5]]);
});

test("the positive-real domains are the intervals they are", () => {
  expect(fromWolfram("PositiveReals")).toEqual(["Interval", ["Open", 0], "PositiveInfinity"]);
  expect(fromWolfram("NonPositiveReals")).toEqual(["Interval", "NegativeInfinity", 0]);
});
