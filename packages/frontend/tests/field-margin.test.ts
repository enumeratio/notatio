// A predicate's margin is positive exactly where the predicate holds (the wiki's Speculative-Plotting, §3.1).

import { expect, test } from "vite-plus/test";
import {
  fieldSourcesOf,
  type GapTree,
  levelOf,
  marginOf,
  marginPartsOf,
  marginReader,
  piecewisePartsOf,
  regionMarginOf,
} from "../src/field-margin.ts";
import { optionIssuesOf, plotOfText } from "../src/symbols.ts";

const r2 = ["Add", ["Power", "x", 2], ["Power", "y", 2]];

test.each([
  ["a < b", ["Less", "a", "b"], ["Subtract", "b", "a"]],
  ["a <= b", ["LessEqual", "a", "b"], ["Subtract", "b", "a"]],
  ["a > b", ["Greater", "a", "b"], ["Subtract", "a", "b"]],
  ["a >= b", ["GreaterEqual", "a", "b"], ["Subtract", "a", "b"]],
  ["a chain", ["Less", 1, r2, 4], ["Min", ["Subtract", r2, 1], ["Subtract", 4, r2]]],
  ["p && q", ["And", ["Less", "x", 1], ["Greater", "y", 0]], ["Min", ["Subtract", 1, "x"], ["Subtract", "y", 0]]],
  ["p || q", ["Or", ["Less", "x", 1], ["Greater", "y", 0]], ["Max", ["Subtract", 1, "x"], ["Subtract", "y", 0]]],
  ["!p", ["Not", ["Less", "x", 1]], ["Negate", ["Subtract", 1, "x"]]],
  ["True", "True", 1],
  ["False", "False", -1],
])("the margin of %s", (_, predicate, margin) => {
  expect(marginOf(predicate)).toEqual(margin);
});

test.each([
  ["an equation", ["Equal", "x", "y"]],
  ["membership", ["Element", "x", "Integers"]],
  ["a conjunction holding one", ["And", ["Less", "x", 1], ["Element", "y", "Integers"]]],
  ["a number", 3],
  ["a comparison of one side", ["Less", "x"]],
])("%s has no margin", (_, predicate) => {
  expect(marginOf(predicate)).toBeUndefined();
});

test("an equation's curve is where its sides' difference is zero", () => {
  expect(levelOf(["Equal", "a", "b"])).toEqual(["Subtract", "a", "b"]);
  expect(levelOf(["Less", "a", "b"])).toBeUndefined();
  expect(levelOf(["Equal", "a", "b", "c"])).toBeUndefined();
});

test("a RegionPlot samples a margin for each predicate, and declines when one has none", () => {
  expect(fieldSourcesOf("RegionPlot", ["Less", r2, 4])).toEqual({ kind: "regions", sources: [["Subtract", 4, r2]] });
  expect(fieldSourcesOf("RegionPlot", ["List", ["Less", "x", 0], ["Greater", "y", 0]])).toEqual({
    kind: "regions",
    sources: [
      ["Subtract", 0, "x"],
      ["Subtract", "y", 0],
    ],
  });
  expect(fieldSourcesOf("RegionPlot", ["List", ["Less", "x", 0], ["Equal", "y", 0]])).toBeUndefined();
  expect(fieldSourcesOf("RegionPlot", r2)).toBeUndefined();
});

test("a ContourPlot of equations samples their curves; of anything else, the function", () => {
  expect(fieldSourcesOf("ContourPlot", ["Equal", r2, 4])).toEqual({ kind: "curves", sources: [["Subtract", r2, 4]] });
  expect(fieldSourcesOf("ContourPlot", r2)).toEqual({ kind: "value", sources: [r2] });
  // An equation is a curve only to `ContourPlot`: a density of a truth value is no picture, and is left as written.
  expect(fieldSourcesOf("DensityPlot", ["Equal", r2, 4])).toEqual({ kind: "value", sources: [["Equal", r2, 4]] });
});

test("a RegionFunction is a predicate over the plot's variables, or a function of them", () => {
  expect(regionMarginOf("ContourPlot", ["Less", r2, 9])).toEqual({ margin: ["Subtract", 9, r2], params: [] });
  expect(regionMarginOf("ContourPlot", ["Function", ["Less", "u", "v"], "u", "v"])).toEqual({
    margin: ["Subtract", "v", "u"],
    params: ["u", "v"],
  });
  expect(regionMarginOf("ContourPlot", ["Element", "x", "Integers"])).toBeUndefined();
  // A Function binds at most the head's arguments: a field plot's are x, y and the value z.
  expect(regionMarginOf("ContourPlot", ["Function", ["Less", "a", "b"], "a", "b", "c", "d"])).toBeUndefined();
});

// The margin's sign is the predicate's truth, sampled: the two are computed apart here.
test("a margin is positive exactly where its predicate holds", () => {
  const value = (json: unknown, x: number, y: number): number => {
    if (typeof json === "number") return json;
    if (json === "x") return x;
    if (json === "y") return y;
    const [head, ...args] = json as [string, ...unknown[]];
    const v = args.map((a) => value(a, x, y));
    switch (head) {
      case "Add":
        return v.reduce((s, t) => s + t, 0);
      case "Subtract":
        return v[0]! - v[1]!;
      case "Negate":
        return -v[0]!;
      case "Power":
        return v[0]! ** v[1]!;
      case "Sin":
        return Math.sin(v[0]!);
      case "Min":
        return Math.min(...v);
      case "Max":
        return Math.max(...v);
      default:
        throw new Error(head);
    }
  };
  const holds = (json: unknown, x: number, y: number): boolean => {
    const [head, ...args] = json as [string, ...unknown[]];
    const pairs = (test: (a: number, b: number) => boolean): boolean =>
      args.slice(1).every((b, k) => test(value(args[k], x, y), value(b, x, y)));
    switch (head) {
      case "Less":
        return pairs((a, b) => a < b);
      case "Greater":
        return pairs((a, b) => a > b);
      case "And":
        return args.every((a) => holds(a, x, y));
      case "Or":
        return args.some((a) => holds(a, x, y));
      case "Not":
        return !holds(args[0], x, y);
      default:
        throw new Error(head);
    }
  };
  const predicates = [
    ["Less", r2, 4],
    ["And", ["Less", r2, 4], ["Greater", "y", ["Sin", "x"]]],
    ["Or", ["Less", 1, r2, 2], ["Not", ["Less", "x", "y"]]],
    ["Not", ["And", ["Greater", "x", 0], ["Greater", "y", 0]]],
  ];
  // Offset samples stay off the boundaries, where a margin is 0 and a strict test is false.
  // The two axes are offset differently, which keeps the samples off `x = y` too.
  const axis = (offset: number): number[] => Array.from({ length: 31 }, (_, k) => -3 + k * 0.19 + offset);
  for (const predicate of predicates) {
    const margin = marginOf(predicate)!;
    for (const x of axis(0.0137))
      for (const y of axis(0.0291)) expect(value(margin, x, y) > 0).toBe(holds(predicate, x, y));
  }
});

// `Function(body, a, b)` binds by position; written the other way round it is said, not left empty unexplained.
test("a field plot lowers a Function region, and reports one with its parameters first", () => {
  const lower = (region: string) => {
    const plot = plotOfText(`RegionPlot(x^2 + y^2 < 4, (x, -3, 3), (y, -3, 3), RegionFunction -> ${region})`)!;
    return { settings: plot.settings, issues: optionIssuesOf(plot.json as never) };
  };
  for (const region of ["Function(b > 0, a, b)", "((a, b) \u21a6 b > 0)"]) {
    const { settings, issues } = lower(region);
    expect(settings).toMatchObject({ "region-function": "b - 0", "region-function-vars": "a,b" });
    expect(issues).toEqual([]);
  }
  const { settings, issues } = lower("Function((a, b), b > 0)");
  expect(settings["declined"]).toBe("RegionFunction");
  expect(issues).toEqual([expect.stringContaining("its parameters after its body")]);
});

/** A real expression's value where its names have the values `at` gives. */
function valueOf(json: unknown, at: Readonly<Record<string, number>>): number {
  if (typeof json === "number") return json;
  if (typeof json === "string") return at[json]!;
  const [head, ...rest] = json as [string, ...unknown[]];
  const args = rest.map((arg) => valueOf(arg, at));
  const heads: Record<string, () => number> = {
    Add: () => args.reduce((sum, arg) => sum + arg, 0),
    Subtract: () => args[0]! - args[1]!,
    Negate: () => -args[0]!,
    Multiply: () => args.reduce((product, arg) => product * arg, 1),
    Divide: () => args[0]! / args[1]!,
    Rational: () => args[0]! / args[1]!,
    Power: () => args[0]! ** args[1]!,
    Abs: () => Math.abs(args[0]!),
    Sin: () => Math.sin(args[0]!),
    Max: () => Math.max(...args),
    Min: () => Math.min(...args),
  };
  return heads[head]!();
}

const abs = (of: unknown) => ["Abs", of];
const leaves = (tree: GapTree): number =>
  typeof tree === "number" ? 1 : tree.slice(1).reduce<number>((sum, part) => sum + leaves(part as GapTree), 0);
const BENT = /"(Abs|Max|Min)"/;

test.each([
  ["an octahedron", ["LessEqual", ["Add", abs("x"), abs("y"), abs("z")], 1], 8],
  ["a cube by Max", ["Less", ["Max", abs("x"), abs("y"), abs("z")], 1], 6],
  ["a bend on each side", ["Less", abs("x"), ["Subtract", 1, abs("y")]], 4],
  ["an Abs of an Abs", ["Less", abs(["Subtract", abs("x"), 0.6]), ["Add", 0.3, ["Min", "y", "z"]]], 8],
  [
    "multiples by a number, either way up",
    ["Greater", ["Add", ["Multiply", -2, abs("x")], ["Divide", abs("y"), 3], ["Negate", ["Min", "x", "z"]]], -1],
    8,
  ],
  [
    "a rational multiple",
    ["Less", ["Multiply", ["Rational", -1, 2], abs("x"), ["Negate", 3]], ["Max", "y", "z", 0]],
    6,
  ],
  ["a bend beside a smooth part", ["Less", ["Add", abs("z"), ["Power", "x", 2], ["Power", "y", 2]], 1], 2],
  [
    "comparisons joined, one negated",
    ["Or", ["Not", ["Less", abs("x"), 1]], ["And", ["Greater", "y", abs("x")], ["Less", abs("z"), 1]]],
    6,
  ],
])("%s is the least and greatest of its smooth pieces", (_, predicate, count) => {
  const whole = marginOf(predicate);
  const parts = piecewisePartsOf(marginPartsOf(predicate)!);
  expect(parts.gaps.length).toBe(count);
  expect(parts.gaps.some((gap) => BENT.test(JSON.stringify(gap)))).toBe(false);
  // The pieces joined are the margin itself, at nodes on the bends and off them.
  const reader = marginReader(parts.tree);
  const nodes = [-1.5, -1, -0.6, -0.25, 0, 0.3, 0.6, 1, 1.4];
  for (const x of nodes)
    for (const y of nodes)
      for (const z of nodes) {
        reader.read(parts.gaps.map((gap) => valueOf(gap, { x, y, z })));
        expect(reader.value).toBeCloseTo(valueOf(whole, { x, y, z }), 12);
      }
});

test.each([
  ["under a head that is not read", ["Less", ["Sin", abs("x")], "z"]],
  ["times what is not a number", ["Less", ["Multiply", "y", abs("x")], 1]],
  ["under a quotient", ["Less", ["Divide", 1, abs("x")], 2]],
  ["times 0", ["Less", ["Multiply", 0, abs("x")], "y"]],
  [
    "into more pieces than are sampled",
    ["Less", ["Add", abs("x"), abs("y"), abs("z"), abs(["Add", "x", "y", "z"])], 1],
  ],
  ["nowhere", ["Less", ["Add", ["Power", "x", 2], ["Power", "y", 2]], 1]],
])("a gap that bends %s stays whole", (_, predicate) => {
  const parts = marginPartsOf(predicate)!;
  expect(piecewisePartsOf(parts)).toEqual(parts);
});

test("a gap is split where it can be, and its pieces are written once", () => {
  const split = piecewisePartsOf(marginPartsOf(["Less", ["Add", abs("x"), ["Sin", abs("y")]], 1])!);
  expect(split).toEqual({
    gaps: [
      ["Subtract", 1, ["Add", "x", ["Sin", abs("y")]]],
      ["Subtract", 1, ["Add", ["Negate", "x"], ["Sin", abs("y")]]],
    ],
    tree: ["Min", 0, 1],
  });
  // One comparison past the limit leaves the others their pieces.
  const sixteen = ["Less", ["Add", abs("x"), abs("y"), abs("z"), abs(["Add", "x", "y", "z"])], 1];
  const mixed = piecewisePartsOf(marginPartsOf(["And", sixteen, ["Less", abs("x"), 1]])!);
  expect(mixed.gaps.length).toBe(3);
  expect(mixed.tree).toEqual(["Min", 0, ["Min", 1, 2]]);
  // `Abs(x) < 1` twice, and `Max(x, -x) < 1`, are the same two planes.
  const twice = piecewisePartsOf(
    marginPartsOf(["And", ["Less", abs("x"), 1], ["Less", ["Max", "x", ["Negate", "x"]], 1]])!,
  );
  expect(twice.gaps).toEqual([
    ["Subtract", 1, "x"],
    ["Subtract", 1, ["Negate", "x"]],
  ]);
  expect(leaves(twice.tree)).toBe(4);
});

test("a margin's reader gives its value, the gap that sets it and which way it runs", () => {
  const reader = marginReader(["Max", ["Negate", ["Min", 0, 1]], 2, ["Min", 3, ["Negate", 2]]]);
  const read = (...values: number[]) => {
    reader.read(values);
    return [reader.value, reader.gap, reader.sign];
  };
  expect(read(1, 2, -3, 0)).toEqual([0, 3, 1]);
  expect(read(2, -4, 3, 9)).toEqual([4, 1, -1]);
  expect(read(5, 5, 7, 0)).toEqual([7, 2, 1]);
  expect(read(5, 5, -7, 9)).toEqual([7, 2, -1]);
  // Of parts that tie, the first.
  expect(read(1, 1, -1, -5)).toEqual([-1, 0, -1]);
  expect(read(2, 2, -9, -9)).toEqual([-2, 0, -1]);
  // A part that is not a number is the margin.
  expect(read(1, Number.NaN, 5, 5)).toEqual([Number.NaN, 1, -1]);
  expect(read(1, 2, 5, Number.NaN)).toEqual([Number.NaN, 3, 1]);
  const one = marginReader(1);
  one.read([4, -2]);
  expect([one.value, one.gap, one.sign]).toEqual([-2, 1, 1]);
});
