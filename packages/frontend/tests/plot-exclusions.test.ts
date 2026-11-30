// `Exclusions` and `MaxRecursion` on `Plot`: a jump or an excluded place cuts the curve into separate
// pieces and no segment spans it; `Exclusions -> None` joins everything; `MaxRecursion` bounds how far
// the sampler halves a step, and the band of `Sin(1/x)` keeps its envelope.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { adaptiveSample, DEFAULT_RECURSION, MAX_RECURSION } from "../src/plot.ts";
import { optionIssuesOf } from "../src/symbols.ts";
import { plainJson } from "../src/graphics-rules.ts";

const ce = declaredEngine();

type Piece = readonly (readonly [number, number])[];

/** The curve's pieces of a lowered plot: each `LineBox`'s points, split where its pen lifts. */
function piecesOf(text: string): Piece[] {
  const { json } = parseExpression(text, { ce });
  const pieces: Piece[] = [];
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    const [head, body] = node as [unknown, { Points?: [number, number][]; Breaks?: number[] }];
    if (head === "LineBox" && body?.Points !== undefined) {
      const cuts = [0, ...(body.Breaks ?? []), body.Points.length];
      for (let k = 0; k + 1 < cuts.length; k++) pieces.push(body.Points.slice(cuts[k], cuts[k + 1]));
    } else node.forEach(walk);
  };
  walk(boxOfExample(ce, json as never));
  return pieces;
}

const segments = (pieces: readonly Piece[]): [[number, number], [number, number]][] =>
  pieces.flatMap((p) => p.slice(1).map((q, i) => [p[i]!, q] as [[number, number], [number, number]]));

/** Whether some drawn segment has a point of `at` strictly between its ends. */
const spans = (pieces: readonly Piece[], at: readonly number[]): boolean =>
  segments(pieces).some(([p, q]) => at.some((c) => c > p[0] && c < q[0]));

test("a piecewise jump is two pieces, each running up to it, and no segment spans it", () => {
  for (const written of ["If(x < 0, -1, x)", "Sign(x)"]) {
    const both = piecesOf(`Plot(${written}, (x, -2, 2))`);
    // Sign has a sample of 0 at the jump itself, a lone point between its two pieces.
    expect(both.length, written).toBeGreaterThanOrEqual(2);
    expect(spans(both, [0]), written).toBe(false);
  }
  const pieces = piecesOf("Plot(If(x < 0, -1, x), (x, -2, 2))");
  expect(pieces.length).toBe(2);
  expect(spans(pieces, [0])).toBe(false);
  const [left, right] = pieces;
  expect(left!.at(-1)![0]).toBeCloseTo(0, 6);
  expect(left!.at(-1)![1]).toBe(-1);
  expect(right![0]![0]).toBeCloseTo(0, 6);
  expect(right![0]![1]).toBeCloseTo(0, 6);
});

test("Floor draws steps, with no riser at an integer", () => {
  const pieces = piecesOf("Plot(Floor(x), (x, -3, 3))");
  expect(pieces.length).toBeGreaterThanOrEqual(6);
  expect(spans(pieces, [-2, -1, 0, 1, 2])).toBe(false);
  // Every step is level: a segment joins two samples of one value.
  for (const [p, q] of segments(pieces)) expect(p[1]).toBe(q[1]);
});

test("a curve has no isolated sample: Floor's last sample is no dot, a ListPlot of one point is", () => {
  for (const piece of piecesOf("Plot(Floor(x), (x, -3, 3))")) expect(piece.at(-1)![0]).toBeGreaterThan(piece[0]![0]);
  const { json } = parseExpression("ListPlot([[1, 2]])", { ce });
  expect(JSON.stringify(boxOfExample(ce, json as never))).toContain('"Points":[[1,2]]');
});

test("Exclusions -> None joins the jump, as asked", () => {
  const joined = piecesOf("Plot(If(x < 0, -1, x), (x, -2, 2), Exclusions -> None)");
  expect(joined.length).toBe(1);
  // A riser: one segment that rises by the jump.
  expect(segments(joined).some(([p, q]) => q[1] - p[1] > 0.9)).toBe(true);
  const steps = piecesOf("Plot(Floor(x), (x, -3, 3), Exclusions -> None)");
  expect(steps.length).toBe(1);
  expect(segments(steps).filter(([p, q]) => q[1] - p[1] > 0.9).length).toBeGreaterThanOrEqual(5);
});

test("Exclusions -> Automatic is the default", () => {
  expect(piecesOf("Plot(Floor(x), (x, -3, 3), Exclusions -> Automatic)")).toEqual(
    piecesOf("Plot(Floor(x), (x, -3, 3))"),
  );
});

test("a list of places, or of equations, cuts a continuous curve there", () => {
  for (const written of ["[0]", "[x == 0]", "[0 == x]", "{0}", "0"]) {
    const pieces = piecesOf(`Plot(Sin(x), (x, -1, 1), Exclusions -> ${written})`);
    expect(pieces.length, written).toBe(2);
    expect(spans(pieces, [0]), written).toBe(false);
  }
  const twice = piecesOf("Plot(Sin(x), (x, -1, 1), Exclusions -> [-0.5, 0.5])");
  expect(twice.length).toBe(3);
  expect(spans(twice, [-0.5, 0.5])).toBe(false);
  // Without it the same curve is one piece.
  expect(piecesOf("Plot(Sin(x), (x, -1, 1))").length).toBe(1);
});

test("an exclusion that is not a place is said, and cuts nothing", () => {
  const { json } = parseExpression("Plot(Sin(x), (x, -1, 1), Exclusions -> Sin(x) == 0)", { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).some((i) => i.startsWith("Exclusions ->"))).toBe(true);
  expect(piecesOf("Plot(Sin(x), (x, -1, 1), Exclusions -> Sin(x) == 0)").length).toBe(1);
});

test("Tan's poles stay unjoined: no segment crosses one", () => {
  const poles = [(-3 * Math.PI) / 2, -Math.PI / 2, Math.PI / 2, (3 * Math.PI) / 2];
  const pieces = piecesOf("Plot(Tan(x), (x, -6, 6))");
  expect(pieces.length).toBeGreaterThanOrEqual(5);
  expect(spans(pieces, poles)).toBe(false);
});

test("a pole between two samples is cut, though neither sample says so", () => {
  // 1/x with no sample at 0 (an even count): the two samples either side are far apart in y.
  const pieces = piecesOf("Plot(1/x, (x, -1, 1), PlotPoints -> 40, MaxRecursion -> 0)");
  expect(spans(pieces, [0])).toBe(false);
  const wide = piecesOf("Plot(Tan(x), (x, 1, 2), PlotPoints -> 10, MaxRecursion -> 0)");
  expect(spans(wide, [Math.PI / 2])).toBe(false);
});

test("a smooth curve is one piece, and its samples are the sampler's own", () => {
  expect(piecesOf("Plot(Sin(x), (x, -6, 6))").length).toBe(1);
  expect(piecesOf("Plot(Sqrt(Abs(x)), (x, -2, 2))").length).toBe(1);
  expect(piecesOf("Plot(Abs(x), (x, -2, 2))").length).toBe(1);
});

// ── MaxRecursion ───────────────────────────────────────────────────────────────────────────

const reciprocalSine = (x: number): number => Math.sin(1 / x);
const near = (points: readonly { x: number }[]): number => points.filter((p) => Math.abs(p.x) < 0.05).length;

test("the samples near the band of Sin(1/x) grow with MaxRecursion, under the cap", () => {
  const counts = [0, 2, 4, 6, 8].map((maxDepth) => {
    const points = adaptiveSample(reciprocalSine, -0.5, 0.5, { init: 160, maxDepth });
    expect(points.length).toBeLessThanOrEqual(4000 + 160);
    return near(points);
  });
  for (let k = 1; k < counts.length; k++) expect(counts[k]!).toBeGreaterThan(counts[k - 1]!);
  // A depth past the limit is the limit.
  expect(adaptiveSample(reciprocalSine, -0.5, 0.5, { init: 160, maxDepth: 99 })).toEqual(
    adaptiveSample(reciprocalSine, -0.5, 0.5, { init: 160, maxDepth: MAX_RECURSION }),
  );
  expect(adaptiveSample(reciprocalSine, -0.5, 0.5, { init: 160 })).toEqual(
    adaptiveSample(reciprocalSine, -0.5, 0.5, { init: 160, maxDepth: DEFAULT_RECURSION }),
  );
});

test("MaxRecursion on a Plot sets how far it refines", () => {
  const count = (written: string): number =>
    piecesOf(`Plot(Sin(1/x), (x, -0.5, 0.5)${written})`).reduce((n, p) => n + p.length, 0);
  expect(count(", MaxRecursion -> 0")).toBeLessThan(count(", MaxRecursion -> 3"));
  expect(count(", MaxRecursion -> 3")).toBeLessThan(count(""));
  expect(count("")).toBeLessThan(count(", MaxRecursion -> 9"));
  expect(count(", MaxRecursion -> Automatic")).toBe(count(""));
  const { json } = parseExpression("Plot(Sin(x), (x, 0, 1), MaxRecursion -> -1)", { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).some((i) => i.startsWith("MaxRecursion ->"))).toBe(true);
});

test("the band of Sin(1/x) reaches ±1 near 0 and leaves no pixel of its envelope thin", () => {
  const drawn = piecesOf("Plot(Sin(1/x), (x, -0.5, 0.5))").flat();
  const inBand = drawn.filter(([x]) => Math.abs(x) < 0.05).map(([, y]) => y);
  expect(Math.min(...inBand)).toBeLessThan(-0.99);
  expect(Math.max(...inBand)).toBeGreaterThan(0.99);
  // Bins one pixel wide of a 400 px plot: where the function swings the full range, so does the polyline.
  const points = drawn.filter(([x]) => x > 0).toSorted((a, b) => a[0] - b[0]);
  const at = (x: number): number => {
    const k = points.findIndex(([px]) => px >= x);
    const [p, q] = [points[Math.max(0, k - 1)]!, points[Math.max(0, k)]!];
    return q[0] === p[0] ? p[1] : p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
  };
  let thin = 0;
  for (let bin = 0; bin < 200; bin++) {
    const [lo, hi] = [0.001 + (0.5 * bin) / 200, 0.001 + (0.5 * (bin + 1)) / 200];
    const truth = Array.from({ length: 4001 }, (_, i) => reciprocalSine(lo + ((hi - lo) * i) / 4000));
    const got = [at(lo), at(hi), ...points.filter(([x]) => x >= lo && x <= hi).map(([, y]) => y)];
    if (Math.max(...truth) - Math.min(...truth) > 1.9 && Math.max(...got) - Math.min(...got) < 1.5) thin++;
  }
  expect(thin).toBe(0);
});
