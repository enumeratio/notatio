import { expect, test } from "vite-plus/test";
import {
  type Bound,
  type Condition,
  reduceRegion,
  toBiPoly,
  toCondition,
} from "../src/compute-engine/library/boole-region.ts";
import {
  algValue,
  type Poly,
  q,
  realRoots,
  resultantY,
  squarefreeFactors,
  pEval,
  pMul,
} from "../src/compute-engine/library/region-algebra.ts";

// The reduction of Boole(condition) over a box to x-cells with y-intervals, and the exact algebra under it.

const fin = (n: number): Bound => ({ value: q(n) });
const INF: Bound = { infinite: 1 };
const NEG: Bound = { infinite: -1 };
const sq = (v: unknown) => ["Power", v, 2];
const poly = (...c: number[]): Poly => c.map((n) => q(n));
const cond = (json: unknown): Condition => {
  const c = toCondition(json, "x", "y");
  if (c === undefined) throw new Error("not a condition");
  return c;
};
const roots = (p: Poly) => (realRoots(p) ?? []).map(algValue).toSorted((a, b) => a - b);

test("realRoots: rational roots, a quadratic with irrational roots, an even quartic, and a decline", () => {
  expect(roots(poly(-6, 11, -6, 1))).toEqual([1, 2, 3]);
  expect(roots(poly(-1, 0, 2))[1]).toBeCloseTo(Math.SQRT1_2, 14);
  expect(roots(poly(-1, 0, 2))).toHaveLength(2);
  // (2x² − 1)² repeats its roots, once each after squarefree factoring.
  expect(roots(pMul(poly(-1, 0, 2), poly(-1, 0, 2)))).toHaveLength(2);
  expect(roots(poly(0, 0, 4, 0, -4))).toEqual([-1, 0, 0, 1].filter((v, i, a) => a.indexOf(v) === i));
  expect(roots(poly(1, 0, 1))).toEqual([]);
  // x³ − x − 1 has no rational root and is not a quadratic: the roots are not reported.
  expect(realRoots(poly(-1, -1, 0, 1))).toBeUndefined();
});

test("squarefreeFactors splits multiplicities", () => {
  const p = pMul(pMul(poly(-1, 1), poly(-1, 1)), poly(1, 1)); // (x − 1)²(x + 1)
  const sf = squarefreeFactors(p)!;
  expect(sf.factors.map(([f, m]) => [pEval(f, q(1)), m])).toEqual(expect.arrayContaining([[q(0), 2]]));
  expect(sf.factors).toHaveLength(2);
});

test("resultantY of two unit-radius circles one apart vanishes where they cross", () => {
  // y² + x² − 1 and y² + (x − 1)² − 2: the circles meet at x = 0.
  const f = [poly(-1, 0, 1), [], poly(1)];
  const g = [poly(-1, -2, 1), [], poly(1)];
  const r = resultantY(f, g);
  expect(roots(r)).toEqual([0]);
});

test("toBiPoly reads polynomials and refuses everything else", () => {
  expect(toBiPoly(["Add", sq("x"), sq("y")], "x", "y")).toBeDefined();
  expect(toBiPoly(["Divide", "x", 2], "x", "y")).toBeDefined();
  expect(toBiPoly(["Sin", "x"], "x", "y")).toBeUndefined();
  expect(toBiPoly(["Add", "x", "z"], "x", "y")).toBeUndefined();
  expect(toBiPoly(["Divide", 1, "x"], "x", "y")).toBeUndefined();
});

test("toCondition: chains, negation, and what it refuses", () => {
  expect(toCondition(["Less", 1, ["Add", sq("x"), sq("y")], 2], "x", "y")?.kind).toBe("and");
  expect(toCondition(["Not", ["Less", "x", 1]], "x", "y")?.kind).toBe("not");
  expect(toCondition(["Equal", "x", 1], "x", "y")).toBeUndefined();
  expect(toCondition(["Less", ["Sin", "x"], "y"], "x", "y")).toBeUndefined();
});

test("disc: one x-cell per interval between the cuts, each with one y-interval", () => {
  const r = reduceRegion(cond(["Less", ["Add", sq("x"), sq("y")], 1]), { xLo: NEG, xHi: INF, y: { lo: NEG, hi: INF } });
  if (!r.ok) throw new Error(r.reason);
  const inside = r.cells.filter((c) => c.intervals.length > 0);
  expect(inside).toHaveLength(1);
  expect(inside[0]!.intervals).toHaveLength(1);
  const [from, to] = [inside[0]!.from, inside[0]!.to];
  expect("alg" in from && "alg" in to && [from.value, to.value]).toEqual([-1, 1]);
});

test("two discs meeting at x = 0 cut the x-axis at −1, 1 − √2, 0, 1 and 1 + √2", () => {
  const disc = (cx: number, r2: number) => ["Less", ["Add", sq(["Add", "x", -cx]), sq("y")], r2];
  const r = reduceRegion(cond(["Or", disc(0, 1), disc(1, 2)]), { xLo: NEG, xHi: INF, y: { lo: NEG, hi: INF } });
  if (!r.ok) throw new Error(r.reason);
  const cuts = r.cells.flatMap((c) => ("alg" in c.to ? [c.to.value] : [])).toSorted((a, b) => a - b);
  for (const [got, want] of [
    [cuts[0]!, -1],
    [cuts[1]!, 1 - Math.SQRT2],
    [cuts[2]!, 0],
    [cuts[3]!, 1],
    [cuts[4]!, 1 + Math.SQRT2],
  ] as const)
    expect(got).toBeCloseTo(want, 12);
});

test("the quartic region: two y-intervals in every cell between −1 and 1, cut at 0 and ±1/√2", () => {
  const p = ["Add", ["Multiply", 4, ["Power", "x", 4]], ["Multiply", -4, sq("x")], sq("y")];
  const r = reduceRegion(cond(["Not", ["LessEqual", p, 0]]), {
    xLo: fin(-1),
    xHi: fin(1),
    y: { lo: fin(-1), hi: fin(1) },
  });
  if (!r.ok) throw new Error(r.reason);
  expect(r.cells).toHaveLength(4);
  expect(r.cells.map((c) => c.intervals.length)).toEqual([2, 2, 2, 2]);
  const mid = r.cells.map((c) => ("alg" in c.to ? c.to.value : NaN));
  expect(mid[0]).toBeCloseTo(-Math.SQRT1_2, 12);
  expect(mid[1]).toBeCloseTo(0, 12);
});

test("a region in x alone: cells carry whether they are inside", () => {
  const r = reduceRegion(cond(["Less", sq("x"), 4]), { xLo: fin(-5), xHi: fin(5) });
  if (!r.ok) throw new Error(r.reason);
  expect(r.cells.map((c) => c.inside)).toEqual([false, true, false]);
});

test("declines name their reason", () => {
  const reason = (json: unknown, box: Parameters<typeof reduceRegion>[1]) => {
    const r = reduceRegion(cond(json), box);
    return r.ok ? "ok" : r.reason;
  };
  const box = { xLo: fin(0), xHi: fin(1), y: { lo: fin(-1), hi: fin(1) } };
  expect(reason(["Less", ["Power", "y", 3], "x"], box)).toMatch(/inner degree/);
  expect(reason(["Less", ["Multiply", "x", "y"], 1], box)).toMatch(/depends on x/);
  expect(reason(["Greater", "x", 0], { xLo: NEG, xHi: INF })).toMatch(/unbounded/);
  expect(reason(["Less", sq("y"), 1], { xLo: fin(0), xHi: fin(1) })).toMatch(/y over a region in x/);
});
