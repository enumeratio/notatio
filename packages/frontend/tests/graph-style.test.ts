import { type Box, type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { diagramBoxOf } from "../src/diagram-lowering.ts";
import { plotItems } from "../src/plot-box.ts";
import { optionIssuesOf, plotOfText } from "../src/symbols.ts";

const lowered = (text: string): { box: Box; issues: string[] } => {
  const plot = plotOfText(text)!;
  return { box: diagramBoxOf(plot.settings) as Box, issues: optionIssuesOf(plot.json as never) };
};
const items = (box: Box, role: string) => plotItems(box as BoxNode).filter((i) => i.role === role);
/** Each edge's stroke: color, width, opacity, dashes. */
const strokes = (box: Box): unknown[] => items(box, "Edge").map((i) => (i.look.EdgeForm as unknown[][])[0]);
const disks = (box: Box): { center: [number, number]; radius: number; look: Record<string, unknown> }[] =>
  items(box, "Vertex").map((i) => {
    const { Center, Radius } = optionsOfBox(i.prim) as { Center: [number, number]; Radius: number };
    return { center: Center, radius: Radius, look: i.look };
  });
const edgeLabels = (box: Box): { text: string; at: [number, number] }[] =>
  items(box, "EdgeLabel").map((i) => ({
    text: i.prim[1] as string,
    at: (optionsOfBox(i.prim) as { Center: [number, number] }).Center,
  }));
const size = (box: Box): unknown => optionsOfBox(box as BoxNode).ImageSize;

const TRIANGLE = "[1 -> 2, 2 -> 3, 3 -> 1]";
const PLAIN_EDGE = lowered(`GraphPlot(${TRIANGLE})`);
const [RULE, WIDTH] = strokes(PLAIN_EDGE.box)[0] as [string, number];
const RED = "#ff5a5f";

test("EdgeStyle is one directive for every edge, or edge -> style rules for some", () => {
  const all = lowered(
    `GraphPlot(${TRIANGLE}, EdgeStyle -> Directive(Red, AbsoluteThickness(3), Dashed, Opacity(0.5)))`,
  );
  expect(all.issues).toEqual([]);
  expect(strokes(all.box)).toEqual(Array.from({ length: 3 }, () => [RED, 3, 0.5, [6, 4]]));
  // A list of directives is one style, as a `PlotStyle` entry is.
  expect(lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> [Red, Thick])`).box).toEqual(
    lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> Directive(Red, Thick))`).box,
  );

  // An undirected edge is named either way round; the edges no rule names keep the plain stroke.
  const some = lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> [(2 -> 1) -> Red, UndirectedEdge(2, 3) -> Thick])`);
  expect(some.issues).toEqual([]);
  expect(strokes(some.box)).toEqual([
    [RED, WIDTH, 1, []],
    [RULE, 2.5, 1, []],
    [RULE, WIDTH, 1, []],
  ]);
  // A directed edge is named the way it points, and its arrowhead takes its color.
  const directed = lowered(
    `GraphPlot(${TRIANGLE}, DirectedEdges -> True, EdgeStyle -> [(1 -> 2) -> Red, (3 -> 2) -> Red])`,
  );
  expect(directed.issues).toEqual(["GraphPlot: EdgeStyle: 3 -> 2 is not an edge"]);
  expect(items(directed.box, "Edge").map((i) => i.look.FaceForm === RED)).toEqual([true, false, false]);

  for (const head of ["LayeredGraphPlot", "TreeGraph"]) {
    const other = lowered(`${head}([1 -> 2, 1 -> 3], EdgeStyle -> [(1 -> 3) -> Red])`);
    expect(other.issues, head).toEqual([]);
    expect(
      strokes(other.box).map((s) => (s as unknown[])[0]),
      head,
    ).toEqual([RULE, RED]);
  }
});

test("VertexStyle fills the disks: a color, its opacity and EdgeForm for the rim, for all or by vertex", () => {
  const plain = disks(PLAIN_EDGE.box)[0]!.look;
  const all = lowered(`GraphPlot(${TRIANGLE}, VertexStyle -> Directive(Red, Opacity(0.5), EdgeForm(Thick)))`);
  expect(all.issues).toEqual([]);
  for (const { look } of disks(all.box)) {
    expect(look.FaceForm).toBe(RED);
    expect(look.Opacity).toBe(0.5);
    expect(look.EdgeForm).toEqual([[(plain.EdgeForm as unknown[][])[0]![0], 2.5, 1, []]]);
  }
  const bare = lowered(`GraphPlot(${TRIANGLE}, VertexStyle -> EdgeForm(None))`);
  expect(disks(bare.box).map((d) => d.look.EdgeForm)).toEqual([undefined, undefined, undefined]);

  const some = lowered(`GraphPlot(${TRIANGLE}, VertexStyle -> [2 -> Red, 7 -> Red])`);
  expect(some.issues).toEqual(["GraphPlot: VertexStyle: 7 is not a vertex"]);
  expect(disks(some.box).map((d) => d.look)).toEqual([plain, { ...plain, FaceForm: RED }, plain]);

  for (const text of [
    "LayeredGraphPlot([1 -> 2, 1 -> 3], VertexStyle -> [3 -> Red])",
    "TreeGraph([1 -> 2, 1 -> 3], VertexStyle -> [3 -> Red])",
    'TreeGraph({"label": "1", "children": [{"label": "2"}, {"label": "3"}]}, VertexStyle -> [3 -> Red])',
  ]) {
    const other = lowered(text);
    expect(other.issues, text).toEqual([]);
    expect(
      disks(other.box).map((d) => d.look.FaceForm === RED),
      text,
    ).toEqual([false, false, true]);
  }
});

test("VertexSize is a vertex's diameter as a fraction of the least distance between two vertices", () => {
  const plain = disks(PLAIN_EDGE.box);
  const [a, b] = plain.map((d) => d.center) as [[number, number], [number, number]];
  const least = Math.hypot(a[0] - b[0], a[1] - b[1]);
  expect(plain.map((d) => d.radius)).toEqual([10, 10, 10]);

  const half = lowered(`GraphPlot(${TRIANGLE}, VertexSize -> 0.5)`);
  expect(half.issues).toEqual([]);
  for (const { radius } of disks(half.box)) expect(radius).toBeCloseTo(least / 4, 9);
  // The frame grows by what the disks do, so nothing is cut off.
  const [width] = size(half.box) as [number, number];
  expect(width).toBeCloseTo((size(PLAIN_EDGE.box) as [number, number])[0] + 2 * (least / 4 - 10), 9);
  // An edge still runs rim to rim.
  const [from, to] = (optionsOfBox(items(half.box, "Edge")[0]!.prim) as { Points: [number, number][] }).Points;
  expect(Math.hypot(to![0] - from![0], to![1] - from![1])).toBeCloseTo(least / 2, 9);
  expect(lowered(`GraphPlot(${TRIANGLE}, VertexSize -> ["Nearest", 1/2])`).box).toEqual(half.box);
  // At 1 the nearest two touch.
  expect(disks(lowered(`GraphPlot(${TRIANGLE}, VertexSize -> 1)`).box)[0]!.radius).toBeCloseTo(least / 2, 9);

  const some = lowered(`GraphPlot(${TRIANGLE}, VertexSize -> [3 -> 0.2])`);
  expect(some.issues).toEqual([]);
  expect(disks(some.box).map((d) => d.radius)).toEqual([10, 10, expect.closeTo(least / 10, 9)]);
  expect(size(some.box)).toEqual(size(PLAIN_EDGE.box));

  // Layers are 64 apart and a tree's levels 54, the least distance in each.
  expect(disks(lowered("LayeredGraphPlot([1 -> 2], VertexSize -> 0.5)").box).map((d) => d.radius)).toEqual([16, 16]);
  expect(disks(lowered("TreeGraph([1 -> 2], VertexSize -> 0.5)").box).map((d) => d.radius)).toEqual([13.5, 13.5]);
  // One vertex has no distance to take a fraction of.
  expect(disks(lowered('GraphPlot(Graph(["a"], []), VertexSize -> 0.5)').box).map((d) => d.radius)).toEqual([10]);
});

test('EdgeLabels -> "Name" names each edge at its middle; rules label the edges they name', () => {
  const named = lowered(`GraphPlot(${TRIANGLE}, EdgeLabels -> "Name")`);
  expect(named.issues).toEqual([]);
  expect(edgeLabels(named.box).map((l) => l.text)).toEqual(["1 — 2", "2 — 3", "3 — 1"]);
  // The label sits a few pixels off the middle of its edge, clear of the line.
  const centers = disks(named.box).map((d) => d.center);
  for (const [k, { at }] of edgeLabels(named.box).entries()) {
    const [p, q] = [centers[k]!, centers[(k + 1) % 3]!];
    const off = Math.hypot(at[0] - (p[0] + q[0]) / 2, at[1] - (p[1] + q[1]) / 2);
    expect(off).toBeGreaterThan(3);
    expect(off).toBeLessThan(25);
  }
  expect(edgeLabels(lowered(`GraphPlot(${TRIANGLE}, DirectedEdges -> True, EdgeLabels -> "Name")`).box)[0]!.text).toBe(
    "1 → 2",
  );
  // The marks apart from the labels are the unlabelled plot's.
  expect(plotItems(named.box as BoxNode).filter((i) => i.role !== "EdgeLabel")).toEqual(
    plotItems(PLAIN_EDGE.box as BoxNode),
  );

  const ruled = lowered(`GraphPlot(${TRIANGLE}, EdgeLabels -> [(1 -> 2) -> "ab", UndirectedEdge(1, 3) -> x^2])`);
  expect(ruled.issues).toEqual([]);
  expect(edgeLabels(ruled.box).map((l) => l.text)).toEqual(["ab", "x ^ 2"]);
  expect(lowered(`GraphPlot(${TRIANGLE}, EdgeLabels -> None)`)).toEqual(PLAIN_EDGE);

  // A label whose outward side is off the frame takes the other: 2 -> 4 runs down the left edge.
  const deep = lowered('TreeGraph([1 -> 2, 1 -> 3, 2 -> 4], EdgeLabels -> "Name")').box;
  for (const { text, at } of edgeLabels(deep)) expect(at[0] - (text.length * 5.4) / 2, text).toBeGreaterThanOrEqual(0);

  // A self-loop's label stands beside its ring.
  expect(edgeLabels(lowered('GraphPlot([1 -> 1, 1 -> 2], EdgeLabels -> "Name")').box).map((l) => l.text)).toEqual([
    "1 — 1",
    "1 — 2",
  ]);
  expect(edgeLabels(lowered('LayeredGraphPlot([1 -> 2], EdgeLabels -> "Name")').box).map((l) => l.text)).toEqual([
    "1 → 2",
  ]);
  expect(
    edgeLabels(lowered('TreeGraph([1 -> 2, UndirectedEdge(1, 3)], EdgeLabels -> "Name")').box).map((l) => l.text),
  ).toEqual(["1 → 2", "1 — 3"]);
});

test("what a styling option says that is not read is an issue, and the rest of it is drawn", () => {
  const unread = (text: string): string[] => lowered(`GraphPlot(${TRIANGLE}, ${text})`).issues;
  expect(unread("EdgeStyle -> Sideways")).toEqual([
    "EdgeStyle -> Sideways: Sideways is not a style; read are a color, Opacity, Thickness and Dashing",
  ]);
  expect(unread("EdgeStyle -> Directive(Red, PointSize(0.1))")).toHaveLength(1);
  expect(unread("EdgeStyle -> [1 -> Red]")).toEqual([
    "EdgeStyle -> [1 -> Red]: 1 -> Red is not read; an edge is written (a -> b), DirectedEdge(a, b) or UndirectedEdge(a, b)",
  ]);
  expect(unread("VertexStyle -> Dashed")).toHaveLength(1);
  expect(unread("VertexSize -> Large")).toEqual([
    "VertexSize -> Large: Large is not a size; read is a positive number, a fraction of the least vertex distance",
  ]);
  expect(unread("VertexSize -> -1")).toHaveLength(1);
  expect(unread('EdgeLabels -> "EdgeWeight"')).toEqual([
    'EdgeLabels -> "EdgeWeight": "EdgeWeight" is not read; read are "Name", None and edge -> label rules',
  ]);
  expect(unread("EdgeLabels -> [(4 -> 5) -> 1]")).toEqual(["GraphPlot: EdgeLabels: 4 -> 5 is not an edge"]);
  for (const option of ["EdgeStyle", "VertexStyle", "VertexSize"])
    expect(lowered(`GraphPlot(${TRIANGLE}, ${option} -> Automatic)`), option).toEqual(PLAIN_EDGE);

  // The red of a style with more in it than is read still draws, and a rule that is read still applies.
  const partly = lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> Directive(Red, PointSize(0.1)))`);
  expect(strokes(partly.box)[0]).toEqual([RED, WIDTH, 1, []]);
  const mixed = lowered(`GraphPlot(${TRIANGLE}, VertexSize -> [1 -> Large, 2 -> 0.2])`);
  expect(mixed.issues).toHaveLength(1);
  expect(disks(mixed.box).map((d) => d.radius === 10)).toEqual([true, false, true]);
  // Unread whole, an option leaves the plot as it was.
  expect(lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> Sideways)`).box).toEqual(PLAIN_EDGE.box);
});
