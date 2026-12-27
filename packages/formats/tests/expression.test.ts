import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { collectWildcards, parseExpression, serializeExpression } from "../src/expression.ts";
import { stripMetadata } from "../src/markup.ts";

const ce = new ComputeEngine();
const parseLatex = (tex: string) => ce.parse(tex).json;

test("a plain expression is valid", () => {
  const { errors, wildcards } = parseExpression("Sin(x) + 1");
  expect(errors).toEqual([]);
  expect(wildcards).toEqual([]);
});

test("named wildcards are collected as slots", () => {
  const { errors, wildcards, json } = parseExpression("_A * Sin(_w * x + _p)");
  expect(errors).toEqual([]);
  expect(wildcards).toEqual(["_A", "_w", "_p"]);
  expect(collectWildcards(json)).toEqual(["_A", "_w", "_p"]);
});

test("filling slots re-serializes as Epsil and round-trips", () => {
  const { json } = parseExpression("_A * Sin(_w * x + _p)");
  const filled = serializeExpression(ce.box(json).subs({ _A: 2, _w: 3, _p: 1 }).json);
  // The plot variable `x` survives; the serialized result re-parses cleanly.
  expect(parseExpression(filled).errors).toEqual([]);
  // A numeric slot body evaluates to a number.
  const n = parseExpression("_n * 20");
  expect(serializeExpression(ce.box(n.json).subs({ _n: 4 }).evaluate().json)).toBe("80");
});

test("a rule's key reads back as the name Epsil spelled, as any other symbol does", () => {
  const { json } = parseExpression("[isPrime -> Teal, Inert && !isPrime -> Gold, x -> 1, PlotRange -> All]");
  expect(stripMetadata(json)).toEqual([
    "List",
    ["Rule", "IsPrime", "Teal"],
    ["Rule", ["And", "Inert", ["Not", "IsPrime"]], "Gold"],
    ["Rule", "x", 1],
    ["Rule", "PlotRange", "All"],
  ]);
});

test("a -> in a call's arguments is a Rule; a dictionary entry or a bare pair stays a KeyValuePair", () => {
  const shape = (src: string) => stripMetadata(parseExpression(src).json);
  expect(shape("f(x, a -> 1)")).toEqual(["f", "x", ["Rule", "a", 1]]);
  expect(shape('f(x, "a" -> 1)')).toEqual(["f", "x", ["Rule", "'a'", 1]]);
  expect(shape("f(x, [a -> 1, b -> 2])")).toEqual(["f", "x", ["List", ["Rule", "a", 1], ["Rule", "b", 2]]]);
  expect(shape("{a: 1}")).toEqual(["Dictionary", ["KeyValuePair", "'a'", 1]]);
  expect(shape("{a: 1}")).toEqual(["Dictionary", ["KeyValuePair", "'a'", 1]]);
  expect(shape("Dictionary(a -> 1)")).toEqual(["Dictionary", ["KeyValuePair", "a", 1]]);
  expect(shape("f(x, {a: 1})")).toEqual(["f", "x", ["Dictionary", ["KeyValuePair", "'a'", 1]]]);
  expect(shape("a -> 1")).toEqual(["KeyValuePair", "a", 1]);
});

test("statements and effects are rejected", () => {
  expect(parseExpression("x := 2").errors.length).toBeGreaterThan(0);
  expect(parseExpression("if x > 0 then 1 else 2").errors.length).toBeGreaterThan(0);
});

test("$…$ LaTeX islands are allowed with a parseLatex hook", () => {
  expect(parseExpression("$\\frac{1}{x}$", { parseLatex }).errors).toEqual([]);
});

test("juxtaposition of two symbols is an error (explicit * required)", () => {
  expect(parseExpression("A Sin(x)").errors.length).toBeGreaterThan(0);
  expect(parseExpression("A * Sin(x)").errors).toEqual([]);
});

test("a Cell's input may be one := binding; nowhere else", () => {
  expect(parseExpression("DynamicModule([Cell(a := 5), Cell(a^2)])").errors).toEqual([]);
  expect(parseExpression("Cell(b := (c := 1))").errors.length).toBeGreaterThan(0);
  expect(parseExpression("f(a := 1)").errors.length).toBeGreaterThan(0);
});

test("a decimal reads as the digits it was typed with", () => {
  // Epsil literals keep their typed digits (0.3 is not 0.30000000000000004).
  for (const [src, value] of [
    ["0.3", 0.3],
    ["-0.3", -0.3],
    ["5.56", 5.56],
    ["0.000_001", 0.000001],
    // 1.4142 is the typed digits, not Math.SQRT2: the point of this test is that
    // parsing keeps exactly what was written, not the closer irrational value.
    ["1.414_2", 1.4142],
    ["10e-17", 1e-16],
  ] as const) {
    expect(ce.box(parseExpression(src).json).re, src).toBe(value);
  }
  // The literal itself keeps its digits (no double round-trip), long ones included.
  const num = (src: string) => (parseExpression(src).json as { num?: string }).num;
  expect(num("2.675")).toBe("2.675");
  expect(num("0.1234567890123456789")).toBe("0.1234567890123456789");
  expect(num("1_000.25")).toBe("1000.25");
});

test("a diagnostic carries the span it is about", () => {
  const { errors, diagnostics } = parseExpression("a ? b");
  expect(errors.length).toBeGreaterThan(0);
  expect(diagnostics[0]).toEqual({
    message: errors[0],
    code: "unexpected-symbol",
    sentence: "Unexpected symbol `?`",
    range: [2, 3],
  });
  expect(parseExpression("f := 1").diagnostics[0]).toEqual({
    message: "Assign is not allowed in an expression",
    range: [0, 6],
  });
});

test("a conditional with both branches is a value; one branch stays an effect", () => {
  const src = "-1 if x < 0 else x";
  expect(parseExpression(src).errors).toEqual([]);
  expect(parseExpression("If(x < 0, 1)").errors).toEqual(["If is not allowed in an expression"]);
  expect(parseExpression("If(x < 0, 1)").diagnostics[0]!.range).toEqual([0, 12]);
});

test("a Function is a value only as a declared option's value, or an entry of a list of them", () => {
  const errors = (src: string) => parseExpression(src).errors;
  const plot = "Plot3D(x * y, (x, 0, 1), (y, 0, 1), ";
  expect(errors(`${plot}ColorFunction -> Function(Hue(c), a, b, c))`)).toEqual([]);
  expect(errors("ContourPlot(x * y, (x, 0, 1), (y, 0, 1), RegionFunction -> Function(a < b, a, b))")).toEqual([]);
  // Not an option the head declares (`Bogus`), nor in a call that declares none, nor nested in the value.
  expect(errors(`${plot}Bogus -> Function(1, a))`)).toEqual(["Function is not allowed in an expression"]);
  expect(errors("f(ColorFunction -> Function(1, a))")).toEqual(["Function is not allowed in an expression"]);
  expect(errors(`${plot}ColorFunction -> Hue(Function(1, a)))`)).toEqual(["Function is not allowed in an expression"]);
  expect(errors("Function(1, a)")).toEqual(["Function is not allowed in an expression"]);
});

test("a two-branch conditional prints back as written and evaluates on each branch", () => {
  const src = "-1 if x < 0 else x";
  const { json } = parseExpression(src, { ce });
  expect(serializeExpression(json)).toBe(src);
  const boxed = ce.box(json);
  for (const [x, want] of [
    [-3, -1],
    [2, 2],
  ] as const) {
    const at = boxed.subs({ x });
    expect(at.evaluate().re).toBe(want);
    expect(at.N().re).toBe(want);
  }
});

test("a wildcard name may use any letter", () => {
  expect(parseExpression("_α + _Δx + _é").wildcards).toEqual(["_α", "_Δx", "_é"]);
  expect(parseExpression("__x + _1 + _a_b").wildcards).toEqual([]);
});
