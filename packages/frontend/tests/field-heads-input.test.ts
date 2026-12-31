// A 2-D field head given a first argument of another head's form says so (`optionIssuesOf`, the head's own issue,
// first) and declines the drawing: an equation's curve is `ContourPlot`'s, where an inequality holds is `RegionPlot`'s.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { plainJson } from "../src/graphics-rules.ts";
import { optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: plotSettingsOf(plain)!, issues: optionIssuesOf(plain) };
};

/** The settings a first argument is read to. */
const INPUT_KEYS = ["expr", "field", "value", "u", "v", "data"];

/** A head's arguments after its first, and what its issue says it draws. */
const HEADS: Readonly<Record<string, { rest: string; draws: string }>> = {
  ContourPlot: { rest: ", (x, 0, 1), (y, 0, 1)", draws: "a function's levels or an equation's curve" },
  ComplexContourPlot: { rest: ", (z, -1 - I, 1 + I)", draws: "a function's levels or an equation's curve" },
  DensityPlot: { rest: ", (x, 0, 1), (y, 0, 1)", draws: "a function's values" },
  VectorPlot: { rest: ", (x, -2, 2), (y, -2, 2)", draws: "a field's two components" },
  StreamPlot: { rest: ", (x, -2, 2), (y, -2, 2)", draws: "a field's two components" },
  ListContourPlot: { rest: "", draws: "a grid of values" },
  ListDensityPlot: { rest: "", draws: "a grid of values" },
  ListVectorPlot: { rest: "", draws: "vectors at points or a grid of vectors" },
  ListStreamPlot: { rest: "", draws: "vectors at points or a grid of vectors" },
};

const declines = (head: string, call: string, issue: string): void => {
  const { settings, issues } = read(call);
  expect(issues, call).toEqual([issue]);
  expect(settings["declined"], call).toBe(head);
  for (const key of INPUT_KEYS) expect(settings[key], `${call}: ${key}`).toBeUndefined();
};

test.each(Object.entries(HEADS))(
  "%s says an inequality and a condition, and draws neither",
  (head, { rest, draws }) => {
    declines(
      head,
      `${head}(x < y${rest})`,
      `${head}: x < y is an inequality, and ${head} draws ${draws}: RegionPlot draws where it holds`,
    );
    declines(
      head,
      `${head}(x != y${rest})`,
      `${head}: x != y is an inequality, and ${head} draws ${draws}: RegionPlot draws where it holds`,
    );
    declines(
      head,
      `${head}(x < y && y < 1${rest})`,
      `${head}: x < y and y < 1 is a condition, and ${head} draws ${draws}: RegionPlot draws where it holds`,
    );
  },
);

test.each(Object.entries(HEADS).filter(([head]) => !head.endsWith("ContourPlot") || head.startsWith("List")))(
  "%s says an equation, and points to ContourPlot",
  (head, { rest, draws }) => {
    declines(
      head,
      `${head}(x == y${rest})`,
      `${head}: x == y is an equation, and ${head} draws ${draws}: ContourPlot draws an equation's curve`,
    );
  },
);

test.each(["ContourPlot", "ComplexContourPlot"])("%s draws an equation and a list of equations", (head) => {
  const { rest } = HEADS[head]!;
  for (const first of ["x == y", "[x == y, x^2 == y]"]) {
    const { settings, issues } = read(`${head}(${first}${rest})`);
    expect(issues, first).toEqual([]);
    expect(settings["declined"], first).toBeUndefined();
    expect(settings["expr"] ?? settings["value"], first).toBeDefined();
  }
});

test.each(["ContourPlot", "ComplexContourPlot"])(
  "%s says an equation it draws no curve of: one among functions, a chain",
  (head) => {
    const { rest } = HEADS[head]!;
    const why = "is an equation, whose curve is drawn of an equation of two sides or of a list of them alone";
    declines(head, `${head}([x == y, x * y]${rest})`, `${head}: x == y ${why}`);
    declines(head, `${head}(x == y == 1${rest})`, `${head}: x == y == 1 ${why}`);
  },
);

test("a predicate among a list's items or a field's pair is said", () => {
  declines(
    "VectorPlot",
    "VectorPlot((x < y, y), (x, -2, 2), (y, -2, 2))",
    "VectorPlot: x < y is an inequality, and VectorPlot draws a field's two components: RegionPlot draws where it holds",
  );
  declines(
    "DensityPlot",
    "DensityPlot([x * y, x == y], (x, 0, 1), (y, 0, 1))",
    "DensityPlot: x == y is an equation, and DensityPlot draws a function's values: ContourPlot draws an equation's curve",
  );
});

test("RegionPlot says a first argument it reads no region from, and draws none", () => {
  const rest = ", (x, 0, 1), (y, 0, 1)";
  const unread = "read are comparisons joined by And, Or and Not";
  declines(
    "RegionPlot",
    `RegionPlot(x == y${rest})`,
    "RegionPlot: x == y holds on no area: an equation holds on a curve at most, which ContourPlot draws",
  );
  declines(
    "RegionPlot",
    `RegionPlot(x == y && x < 1${rest})`,
    "RegionPlot: x == y and x < 1 holds on no area: an equation holds on a curve at most, which ContourPlot draws",
  );
  declines("RegionPlot", `RegionPlot(x * y${rest})`, `RegionPlot: no region is read from x * y: ${unread}`);
  declines("RegionPlot", `RegionPlot([x < y, x * y]${rest})`, `RegionPlot: no region is read from x * y: ${unread}`);
  declines(
    "RegionPlot",
    `RegionPlot(Element(x, Integers)${rest})`,
    expect.stringMatching(/^RegionPlot: no region is read from .*: read are/) as never,
  );

  for (const first of ["x < y", "[x < y, x^2 + y^2 < 1]", "x < y || !(y < 1)"]) {
    const { settings, issues } = read(`RegionPlot(${first}${rest})`);
    expect(issues, first).toEqual([]);
    expect(settings["declined"], first).toBeUndefined();
    expect(settings["field"], first).toBe("regions");
  }
});

test("the head's issue is first, before what its options left unread, and the options are still read", () => {
  const { settings, issues } = read('DensityPlot(x == y, (x, 0, 1), (y, 0, 1), Bogus -> 1, PlotLabel -> "f")');
  expect(issues).toEqual([
    "DensityPlot: x == y is an equation, and DensityPlot draws a function's values: ContourPlot draws an equation's curve",
    "Bogus -> 1: DensityPlot has no option of that name",
  ]);
  expect(settings["label"]).toBe("f");
  expect(settings["xrange"]).toBe("0,1");
});

test("a function, a field's pair and data are drawn, with nothing said", () => {
  for (const call of [
    "DensityPlot(x * y, (x, 0, 1), (y, 0, 1))",
    "ContourPlot(Boole(x < y) * x, (x, 0, 1), (y, 0, 1))",
    "VectorPlot((x, -y), (x, -2, 2), (y, -2, 2))",
    "StreamPlot((x, -y), (x, -2, 2), (y, -2, 2))",
    "ListContourPlot([[1, 2], [3, 4]])",
    "ListStreamPlot([[(1, 0), (0, 1)], [(0, 1), (1, 0)]])",
  ]) {
    const { settings, issues } = read(call);
    expect(issues, call).toEqual([]);
    expect(settings["declined"], call).toBeUndefined();
  }
});
