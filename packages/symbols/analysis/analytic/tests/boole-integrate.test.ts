// unstable: a bare engine to declare the analytic library against
import { ComputeEngine } from "@notatio/engine/unstable";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// Integrate of Boole(condition)·f over a box: the exact value, and the value against a midpoint grid.

const ce = new ComputeEngine();
declareAnalytic(ce);

const sq = (v: unknown) => ["Power", v, 2];
const disc = (cx: number, r2: number) => ["Less", ["Add", sq(["Add", "x", -cx]), sq("y")], r2];
const limits = (v: string, lo: unknown, hi: unknown) => ["Limits", v, lo, hi];
const PLUS = "PositiveInfinity";
const MINUS = "NegativeInfinity";
const whole = [limits("x", MINUS, PLUS), limits("y", MINUS, PLUS)];
const integral2 = (body: unknown, ...l: unknown[]) => ["Integrate", ["Function", ["Block", body], "x", "y"], ...l];
const integral1 = (body: unknown, lo: unknown, hi: unknown) => [
  "Integrate",
  ["Function", ["Block", body], "x"],
  limits("x", lo, hi),
];
const boole = (c: unknown, f?: unknown) => (f === undefined ? ["Boole", c] : ["Multiply", ["Boole", c], f]);

const exact = (e: unknown) => ce.box(e as never).evaluate();
const numeric = (e: unknown) => ce.box(e as never).N().re;

// The standard run takes a coarse grid; the nightly takes a fine one.
const DEEP = process.env.DEEP_TESTS === "1";
const GRID = DEEP ? 800 : 200;
const TOLERANCE = DEEP ? 0.003 : 0.03;

/** Midpoint-grid estimate of ∫∫ Boole·f over [-R, R]²; the regions used lie inside. */
function grid(
  pred: (x: number, y: number) => boolean,
  f: (x: number, y: number) => number,
  [x0, x1, y0, y1]: number[],
  n = GRID,
): number {
  const [hx, hy] = [(x1! - x0!) / n, (y1! - y0!) / n];
  let sum = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const [x, y] = [x0! + (i + 0.5) * hx, y0! + (j + 0.5) * hy];
      if (pred(x, y)) sum += f(x, y);
    }
  return sum * hx * hy;
}

interface Case {
  readonly name: string;
  readonly integral: unknown;
  readonly json?: unknown; // the exact answer's JSON, when it is one of the pinned rows
  readonly value: number; // a closed form, evaluated
  readonly estimate: number;
}

const BOX: [number, number, number, number] = [-3, 3, -3, 3];
const cases: Case[] = [
  {
    name: "two discs, intersection",
    integral: integral2(boole(["And", disc(0, 1), disc(1, 2)]), ...whole),
    json: ["Add", -1, "Pi"],
    value: Math.PI - 1,
    estimate: grid(
      (x, y) => x * x + y * y < 1 && (x - 1) ** 2 + y * y < 2,
      () => 1,
      BOX,
    ),
  },
  {
    name: "two discs, union",
    integral: integral2(boole(["Or", disc(0, 1), disc(1, 2)]), ...whole),
    json: ["Add", 1, ["Multiply", 2, "Pi"]],
    value: 1 + 2 * Math.PI,
    estimate: grid(
      (x, y) => x * x + y * y < 1 || (x - 1) ** 2 + y * y < 2,
      () => 1,
      BOX,
    ),
  },
  {
    name: "annulus weighted by x², strict",
    integral: integral2(boole(["Less", 1, ["Add", sq("x"), sq("y")], 2], sq("x")), ...whole),
    json: ["Multiply", ["Rational", 3, 4], "Pi"],
    value: (3 * Math.PI) / 4,
    estimate: grid(
      (x, y) => x * x + y * y > 1 && x * x + y * y < 2,
      (x) => x * x,
      BOX,
    ),
  },
  {
    name: "annulus weighted by x², closed",
    integral: integral2(boole(["LessEqual", 1, ["Add", sq("x"), sq("y")], 2], sq("x")), ...whole),
    json: ["Multiply", ["Rational", 3, 4], "Pi"],
    value: (3 * Math.PI) / 4,
    estimate: grid(
      (x, y) => x * x + y * y >= 1 && x * x + y * y <= 2,
      (x) => x * x,
      BOX,
    ),
  },
  {
    name: "quartic region, the complement of 4x⁴ − 4x² + y² ≤ 0",
    integral: integral2(
      boole(["Not", ["LessEqual", ["Add", ["Multiply", 4, ["Power", "x", 4]], ["Multiply", -4, sq("x")], sq("y")], 0]]),
      limits("x", -1, 1),
      limits("y", -1, 1),
    ),
    json: ["Rational", 4, 3],
    value: 4 / 3,
    estimate: grid(
      (x, y) => !(4 * x ** 4 - 4 * x * x + y * y <= 0),
      () => 1,
      [-1, 1, -1, 1],
    ),
  },
  {
    name: "parabola y² < x (radicand of degree 1)",
    integral: integral2(boole(["Less", sq("y"), "x"]), limits("x", 0, 4), limits("y", -3, 3)),
    value: 32 / 3,
    estimate: grid(
      (x, y) => y * y < x,
      () => 1,
      [0, 4, -3, 3],
    ),
  },
  {
    name: "hyperbola y² < x² − 1 (a logarithm)",
    integral: integral2(boole(["Less", sq("y"), ["Subtract", sq("x"), 1]]), limits("x", 1, 3), limits("y", -10, 10)),
    value: 6 * Math.SQRT2 - Math.log(3 + 2 * Math.SQRT2),
    estimate: grid(
      (x, y) => y * y < x * x - 1,
      () => 1,
      [1, 3, -10, 10],
      DEEP ? 1600 : 400,
    ),
  },
  {
    name: "triangle weighted by x·y",
    integral: integral2(
      boole(["And", ["Greater", "x", 0], ["Greater", "y", 0], ["Less", ["Add", "x", "y"], 1]], ["Multiply", "x", "y"]),
      limits("x", -1, 2),
      limits("y", -1, 2),
    ),
    json: ["Rational", 1, 24],
    value: 1 / 24,
    estimate: grid(
      (x, y) => x > 0 && y > 0 && x + y < 1,
      (x, y) => x * y,
      [-1, 2, -1, 2],
    ),
  },
  {
    name: "half disc cut along y = x (cuts at ±1/√2)",
    integral: integral2(boole(["And", ["Less", ["Add", sq("x"), sq("y")], 1], ["Greater", "y", "x"]]), ...whole),
    json: ["Multiply", ["Rational", 1, 2], "Pi"],
    value: Math.PI / 2,
    estimate: grid(
      (x, y) => x * x + y * y < 1 && y > x,
      () => 1,
      BOX,
    ),
  },
  {
    name: "half-plane in a square",
    integral: integral2(boole(["Less", ["Add", "x", "y"], 1]), limits("x", 0, 1), limits("y", 0, 1)),
    json: ["Rational", 1, 2],
    value: 1 / 2,
    estimate: grid(
      (x, y) => x + y < 1,
      () => 1,
      [0, 1, 0, 1],
    ),
  },
  {
    name: "ellipse 2x² + y² < 1",
    integral: integral2(boole(["Less", ["Add", ["Multiply", 2, sq("x")], sq("y")], 1]), ...whole),
    value: Math.PI / Math.SQRT2,
    estimate: grid(
      (x, y) => 2 * x * x + y * y < 1,
      () => 1,
      BOX,
    ),
  },
  {
    name: "disc inside a rectangle, cut by a strip",
    integral: integral2(boole(["Less", ["Add", sq("x"), sq("y")], 1]), limits("x", -2, 2), limits("y", -0.5, 0.5)),
    value: Math.PI / 3 + (Math.sqrt(3) / 2) * 1,
    estimate: grid(
      (x, y) => x * x + y * y < 1,
      () => 1,
      [-2, 2, -0.5, 0.5],
    ),
  },
];

for (const c of cases) {
  test(`${c.name}: exact value, N() and the grid agree`, () => {
    expect(Math.abs(numeric(c.integral) - c.value)).toBeLessThan(1e-9);
    // The exact route and the numeric route come from one helper.
    expect(Math.abs(ce.box(c.integral as never).N().re - exact(c.integral).N().re)).toBeLessThan(1e-12);
    expect(Math.abs(c.estimate - c.value) / Math.max(1, Math.abs(c.value))).toBeLessThan(TOLERANCE);
    if (c.json !== undefined) expect(exact(c.integral).json).toEqual(c.json);
  });
}

test("the exact answer is symbolic, not a float", () => {
  expect(JSON.stringify(exact(integral2(boole(["And", disc(0, 1), disc(1, 2)]), ...whole)).json)).toBe(
    '["Add",-1,"Pi"]',
  );
});

test("a region in x alone", () => {
  expect(exact(integral1(boole(["Less", "x", 2]), 0, 5)).json).toBe(2);
  expect(numeric(integral1(boole(["Less", sq("x"), 2]), MINUS, PLUS))).toBeCloseTo(2 * Math.SQRT2, 12);
  expect(exact(integral1(boole(["Less", sq("x"), 4], sq("x")), MINUS, PLUS)).json).toEqual(["Rational", 16, 3]);
  expect(exact(integral1(boole(["Or", ["Less", sq("x"), 1], ["Greater", "x", 3]]), -5, 5)).json).toBe(4);
});

test("declines: an unbounded region, an inner degree above 2, an inner coefficient that depends on x, an equality", () => {
  const declined = (e: unknown) => expect(exact(e).operator).toBe("Integrate");
  declined(integral1(boole(["Greater", "x", 0]), MINUS, PLUS));
  declined(integral2(boole(["Less", ["Power", "y", 3], "x"]), limits("x", 0, 1), limits("y", -1, 1)));
  declined(integral2(boole(["Less", ["Multiply", "x", "y"], 1]), limits("x", 0, 2), limits("y", 0, 1)));
  declined(integral2(boole(["Equal", ["Add", sq("x"), sq("y")], 1]), limits("x", -2, 2), limits("y", -2, 2)));
  declined(integral2(boole(["Less", ["Sin", "x"], "y"]), limits("x", 0, 3), limits("y", 0, 1)));
  // An unbounded x with a bounded-looking condition in y alone.
  declined(integral2(boole(["Less", sq("y"), 1]), limits("x", MINUS, PLUS), limits("y", -2, 2)));
});

test("a quartic discriminant whose roots are not rational, quadratic or even-quartic declines", () => {
  // y² < x³ − x − 1 puts a cubic discriminant on the x-axis.
  const e = integral2(
    boole(["Less", sq("y"), ["Subtract", ["Subtract", ["Power", "x", 3], "x"], 1]]),
    limits("x", 2, 3),
    limits("y", -9, 9),
  );
  expect(exact(e).operator).toBe("Integrate");
});
