import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vite-plus/test";
import { stripAnsi } from "../src/ansi.ts";
import { runCommand } from "../src/command.ts";
import { Session } from "../src/engine.ts";
import { figureText, plotText } from "../src/figure.ts";
import { sampledField, sampledFigure, textOf } from "../src/textual.ts";

// Not a head's value, so a golden of the drawing. Regenerate with `UPDATE_CELLS=1 vp test`.
const GOLDEN = fileURLToPath(new URL("./cell-draw.golden.json", import.meta.url));
const updating = process.env.UPDATE_CELLS === "1";
const golden: Record<string, string> = updating ? {} : JSON.parse(readFileSync(GOLDEN, "utf8"));
const fresh: Record<string, string> = {};

const session = new Session();
const drawn = (input: string, color = false): string => {
  const text = figureText(session.evaluate(input).expr.json as never, {
    color,
    figure: (json) => sampledFigure(session, json),
    field: (json) => sampledField(session, json),
  });
  if (text === undefined) throw new Error(`no figure for ${input}`);
  return text;
};

const CASES: Record<string, string> = {
  strands: "Permutation([3, 1, 2])",
  tree: "PlaneTree([2, 1, 0, 0])",
  path: "DyckPath([1, 1, 0, 1, 0, 0])",
  partition: "IntegerPartition([4, 2, 1])",
  tableau: "StandardTableau([[1, 2, 4], [3]])",
  show: "Show(TreeDiagram(PlaneTree([2, 0, 0])))",
  labeled: 'Labeled(Permutation([3, 1, 2]), "σ")',
  grid: "Grid([[1, 2], [3, 4]])",
  ruled: "Grid([[1, 2], [3, 4]], Frame -> True, Dividers -> All)",
  panel: "Panel(Row([x, y]))",
  fraction: 'Row([1/2, x, "and", x^2])',
  plot: "Plot(Sin(x), (x, 0, 2 * Pi))",
  marked: "Plot(Sin(x), (x, 0, 10), Epilog -> Point((2, 0)))",
  curveLabels: "Plot([Sin(x), Cos(x)], (x, 0, 6.283), PlotLabels -> True)",
  callout: 'Plot([Callout(Sin(x), "sine"), Cos(x)], (x, 0, 6.283))',
  legend: "Plot([Sin(x), Sin(2 * x)], (x, 0, 6.283), PlotLegends -> True)",
  legendBelow: 'Plot([Sin(x), Cos(x)], (x, 0, 6.283), PlotLegends -> Placed(["sine", "cosine"], Below))',
  vectors: "VectorPlot((-y, x), (x, -2, 2), (y, -2, 2))",
  streams: "StreamPlot((-y, x), (x, -2, 2), (y, -2, 2))",
  graph: 'GraphPlot({edges: [["a", "b"], ["b", "c"], ["c", "a"]]}, Directed -> True, VertexLabels -> "Name")',
  torus: "TorusSquare(2, 3, Phase -> 0.32, Dials -> False)",
  bars: "BarChart([3, 1, 4, 1, 5])",
  pie: "PieChart([1, 2, 3])",
  cells: "ArrayPlot([[1, 0, 1], [0, 1, 0]])",
  table: "ArrayPlot(MultiplicationTable(QuotientRing(Integers, 5)))",
  lattice: "Show(LatticeTiles(QuadraticIntegers(-5)))",
  ringRoot: "Show(LatticeTiles(AlgebraicIntegers(Sqrt(-5))))",
  polytope: "Show(PolytopeFaces(Hypercube(3)))",
};

for (const [name, input] of Object.entries(CASES)) {
  it(`draws ${name} on cells`, () => {
    const text = drawn(input);
    fresh[name] = text;
    expect(text.length).toBeGreaterThan(0);
    // Every row fits the width, and nothing is left trailing.
    for (const row of text.split("\n")) {
      expect(Array.from(row).length).toBeLessThanOrEqual(60);
      expect(row).toBe(row.trimEnd());
    }
    if (!updating) expect(text).toBe(golden[name]);
  });
}

// A figure in space is shaded where it has faces and drawn as lines where it has none; a surface of an expression is sampled by the session.
const SPACE_CASES: Record<string, string> = {
  surface: "Plot3D(Sin(x) * Cos(y), (x, -3, 3), (y, -3, 3))",
  bars: "BarChart3D([[1, 2, 3], [2, 4, 3], [3, 1, 5]])",
  histogram: "Histogram3D([[1, 2], [2, 3], [3, 3], [4, 1], [2, 2], [3, 4], [1, 1], [5, 5], [4, 4], [2, 3]], 3)",
  stems: "DiscretePlot3D(m * n, (m, 1, 4), (n, 1, 4))",
  line: "ListLinePlot3D([[0, 0, 0], [1, 0, 1], [1, 1, 2], [0, 1, 3]])",
  points: "ListPointPlot3D([[0, 0, 0], [1, 1, 1], [2, 0, 1], [1, 2, 3]])",
};

for (const [name, input] of Object.entries(SPACE_CASES)) {
  it(`draws ${name} in space on cells`, () => {
    const text = textOf(session, session.evaluate(input).expr.json as never);
    fresh[`space-${name}`] = text;
    expect(text.trim().length).toBeGreaterThan(0);
    for (const row of text.split("\n")) {
      expect(Array.from(row).length).toBeLessThanOrEqual(60);
      expect(row).toBe(row.trimEnd());
    }
    if (!updating) expect(text).toBe(golden[`space-${name}`]);
  });
}

it("says why a Show can't be drawn, as the web element does", () => {
  expect(drawn("Show(QuadraticIntegers(-5))")).toMatch(/^Show needs a layer/);
});

it("colors the marks with their rules' colors, and only when asked", () => {
  const plain = drawn(CASES.strands!);
  const colored = drawn(CASES.strands!, true);
  expect(colored).toContain("\x1b[38;5;");
  expect(stripAnsi(colored)).toBe(plain);
});

it("draws a color bar beside colored arrows, and only in color", () => {
  const plot = "VectorPlot((-y, x), (x, -2, 2), (y, -2, 2)";
  const barred = `${plot}, PlotLegends -> Automatic)`;
  // Without color a bar says nothing, so the drawing is the plot's own.
  expect(drawn(barred)).toBe(drawn(`${plot})`));
  const rows = stripAnsi(drawn(barred, true)).split("\n");
  const body = rows.filter((row) => row.includes("█"));
  // One block a row of the plot area, all in one column, with the range's ends at the top and bottom.
  expect(body.length).toBe(rows.length - 2);
  expect(new Set(body.map((row) => Array.from(row).indexOf("█"))).size).toBe(1);
  expect(body[0]).toMatch(/█ \d/);
  expect(body.at(-1)).toMatch(/█ 0$/);
  expect(body.slice(1, -1).every((row) => row.endsWith("█"))).toBe(true);
  for (const row of rows) expect(Array.from(row).length).toBeLessThanOrEqual(60);
  // The blocks run through the gradient: more than one color down the column.
  const blocks = [...drawn(barred, true).matchAll(/\[(38;5;\d+)m█/g)].map((m) => m[1]);
  expect(new Set(blocks).size).toBeGreaterThan(2);
});

it("is what `notatio show` prints, and a plain result prints as eval does", () => {
  expect(runCommand(["show", CASES.partition!])).toEqual({
    stdout: `${drawn(CASES.partition!)}\n`,
    stderr: "",
    code: 0,
  });
  expect(runCommand(["show", "1 + 2"]).stdout).toBe(runCommand(["1 + 2"]).stdout);
});

it("labels a plot's extremes, in a gutter that does not shift when a label changes width", () => {
  const sine = Array.from({ length: 200 }, (_, i) => ({ x: (i / 199) * 10, y: Math.sin((i / 199) * 10) }));
  const rows = plotText({ points: sine }, { width: 49, height: 6 }).split("\n");
  expect(rows).toHaveLength(8);
  expect(rows[0]).toMatch(/^ *1 │/);
  expect(rows[5]).toMatch(/^ *-1 │/);
  expect(rows[6]).toMatch(/└─{40}$/);
  expect(rows[7]).toMatch(/^ *0 +10$/);
  for (const k of [0.5, 12345, -0.000123]) {
    const wide = plotText({ points: sine.map((p) => ({ x: p.x, y: p.y * k })) }, { width: 49, height: 6 });
    expect(new Set(wide.split("\n").flatMap((l) => (l.includes("│") ? [l.indexOf("│")] : [])))).toEqual(new Set([8]));
  }
});

it("breaks a plot's line at a pole, and says when nothing is finite", () => {
  // A sampled curve: several samples each side of the pole, since a lone one is no part of a curve.
  const points = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((x) => ({ x, y: x === 0 ? Number.NaN : x }));
  const cells = plotText({ points }, { width: 19, height: 4 })
    .split("\n")
    .filter((line) => line.includes("│"))
    .map((line) => line.slice(line.indexOf("│") + 1).padEnd(10));
  const columns = (from: number, to: number): string => cells.map((row) => row.slice(from, to)).join("");
  // Dots on both sides, none in the two cells the pole falls between.
  expect(columns(0, 4)).toMatch(/[⠁-⣿]/);
  expect(columns(6, 10)).toMatch(/[⠁-⣿]/);
  expect(columns(4, 6)).not.toMatch(/[⠁-⣿]/);
  expect(plotText({ points: [{ x: 0, y: Number.NaN }] })).toBe("(nothing to plot)");
});

afterAll(() => {
  if (updating) writeFileSync(GOLDEN, `${JSON.stringify(fresh, null, 2)}\n`);
});
