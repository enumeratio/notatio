import { type Box, type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { diagramBoxOf } from "../src/diagram-lowering.ts";
import { plotItems } from "../src/plot-box.ts";
import { optionIssuesOf, plotOfText } from "../src/symbols.ts";
import type { GraphicsLook } from "../src/directives.ts";
import {
  edgeSetting,
  type GraphStyling,
  lookOver,
  type OwnStyling,
  stylingUnder,
  vertexSetting,
} from "../src/graph-style.ts";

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

  // The size words are fractions too.
  for (const [word, fraction] of Object.entries({ Tiny: 0.1, Small: 0.2, Medium: 0.4, Large: 0.7 })) {
    const worded = lowered(`GraphPlot(${TRIANGLE}, VertexSize -> [1 -> ${word}])`);
    expect(worded.issues, word).toEqual([]);
    expect(worded.box, word).toEqual(lowered(`GraphPlot(${TRIANGLE}, VertexSize -> [1 -> ${fraction}])`).box);
  }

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

  // "Index" is an edge's place in the list as written, from 1: a tree draws 1 -> 3, 1 -> 2, then 2 -> 4.
  const indexed = lowered(`GraphPlot(${TRIANGLE}, EdgeLabels -> "Index")`);
  expect(indexed.issues).toEqual([]);
  expect(edgeLabels(indexed.box).map((l) => l.text)).toEqual(["1", "2", "3"]);
  expect(
    edgeLabels(lowered('LayeredGraphPlot([1 -> 2, 1 -> 3], EdgeLabels -> "Index")').box).map((l) => l.text),
  ).toEqual(["1", "2"]);
  expect(
    edgeLabels(lowered('TreeGraph([2 -> 4, 1 -> 3, 1 -> 2], EdgeLabels -> "Index")').box).map((l) => l.text),
  ).toEqual(["2", "3", "1"]);
  expect(
    edgeLabels(
      lowered('TreeGraph({label: "1", children: [{label: "2"}, {label: "3"}]}, EdgeLabels -> "Index")').box,
    ).map((l) => l.text),
  ).toEqual(["1", "2"]);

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
  expect(unread("VertexSize -> Huge")).toEqual([
    "VertexSize -> Huge: Huge is not a size; read are a positive number, a fraction of the least vertex distance, and Tiny, Small, Medium and Large",
  ]);
  expect(unread("VertexSize -> -1")).toHaveLength(1);
  expect(unread('EdgeLabels -> "Tag"')).toEqual([
    'EdgeLabels -> "Tag": "Tag" is not read; read are "Name", "Index", "EdgeWeight", None and edge -> label rules',
  ]);
  expect(unread("EdgeLabels -> [(4 -> 5) -> 1]")).toEqual(["GraphPlot: EdgeLabels: 4 -> 5 is not an edge"]);
  for (const option of ["EdgeStyle", "VertexStyle", "VertexSize"])
    expect(lowered(`GraphPlot(${TRIANGLE}, ${option} -> Automatic)`), option).toEqual(PLAIN_EDGE);

  // The red of a style with more in it than is read still draws, and a rule that is read still applies.
  const partly = lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> Directive(Red, PointSize(0.1)))`);
  expect(strokes(partly.box)[0]).toEqual([RED, WIDTH, 1, []]);
  const mixed = lowered(`GraphPlot(${TRIANGLE}, VertexSize -> [1 -> Huge, 2 -> 0.2])`);
  expect(mixed.issues).toHaveLength(1);
  expect(disks(mixed.box).map((d) => d.radius === 10)).toEqual([true, false, true]);
  // Unread whole, an option leaves the plot as it was.
  expect(lowered(`GraphPlot(${TRIANGLE}, EdgeStyle -> Sideways)`).box).toEqual(PLAIN_EDGE.box);
});

const names = (box: Box): string[] => items(box, "Label").map((i) => i.prim[1] as string);

test('TreeGraph reads VertexLabels as GraphPlot does: "Name" draws the names, which None, the default, leaves out', () => {
  for (const tree of ["[1 -> 2, 1 -> 3]", '{label: "1", children: [{label: "2"}, {label: "3"}]}']) {
    const plain = lowered(`TreeGraph(${tree})`);
    expect(names(plain.box), tree).toEqual([]);
    expect(lowered(`TreeGraph(${tree}, VertexLabels -> None)`), tree).toEqual(plain);
    const named = lowered(`TreeGraph(${tree}, VertexLabels -> "Name")`);
    expect(named.issues, tree).toEqual([]);
    expect(names(named.box), tree).toEqual(["1", "2", "3"]);
    expect(disks(named.box), tree).toEqual(disks(plain.box));
    expect(plotOfText(`TreeGraph(${tree}, VertexLabels -> "Name")`)!.settings["vertex-labels"], tree).toBe("true");
    expect(plotOfText(`TreeGraph(${tree}, VertexLabels -> None)`)!.settings["vertex-labels"], tree).toBeUndefined();
    expect(lowered(`TreeGraph(${tree}, VertexLabels -> Automatic)`), tree).toEqual(named);
    expect(lowered(`TreeGraph(${tree}, VertexLabels -> Sideways)`).issues, tree).toEqual([
      'VertexLabels -> Sideways: read are "Name", Automatic and None',
    ]);
  }
});

test("Style and Labeled round an edge of the list are that edge's style and label", () => {
  const styled = lowered('GraphPlot([Style(1 -> 2, Red, Dashed), Labeled(2 -> 3, "b"), 3 -> 1])');
  expect(styled.issues).toEqual([]);
  expect(strokes(styled.box)).toEqual([
    [RED, WIDTH, 1, [6, 4]],
    [RULE, WIDTH, 1, []],
    [RULE, WIDTH, 1, []],
  ]);
  expect(edgeLabels(styled.box).map((l) => l.text)).toEqual(["b"]);
  // The wrappers say what the options' rules do.
  expect(styled.box).toEqual(
    lowered(
      `GraphPlot(${TRIANGLE}, EdgeStyle -> [UndirectedEdge(1, 2) -> [Red, Dashed]], EdgeLabels -> [UndirectedEdge(2, 3) -> "b"])`,
    ).box,
  );
  // One inside the other, either way round; a Style inside a Style is read first.
  const both = lowered("GraphPlot([Labeled(Style(Style(1 -> 2, Blue, Thick), Red), x ^ 2), 2 -> 3])");
  expect(both.issues).toEqual([]);
  expect(strokes(both.box)[0]).toEqual([RED, 2.5, 1, []]);
  expect(edgeLabels(both.box).map((l) => l.text)).toEqual(["x ^ 2"]);
  expect(lowered('GraphPlot([Style(Labeled(1 -> 2, "a"), Red), 2 -> 3])').box).toEqual(
    lowered('GraphPlot([Labeled(Style(1 -> 2, Red), "a"), 2 -> 3])').box,
  );

  for (const head of ["LayeredGraphPlot", "TreeGraph"]) {
    const other = lowered(`${head}([1 -> 2, Labeled(Style(1 -> 3, Red), "c")])`);
    expect(other.issues, head).toEqual([]);
    expect(
      items(other.box, "Edge").map((i) => i.look.FaceForm === RED),
      head,
    ).toEqual([false, true]);
    expect(
      edgeLabels(other.box).map((l) => l.text),
      head,
    ).toEqual(["c"]);
  }
  // A vertex of Graph's list takes a Style too.
  const vertex = lowered("GraphPlot(Graph([Style(1, Red), 2, 3], [UndirectedEdge(1, 2), UndirectedEdge(2, 3)]))");
  expect(vertex.issues).toEqual([]);
  expect(vertex.box).toEqual(lowered("GraphPlot([1 -> 2, 2 -> 3], VertexStyle -> [1 -> Red])").box);

  // What a wrapper says that is not read is said, and its edge drawn.
  const unread = lowered('GraphPlot([Style(1 -> 2, Sideways), Labeled(2 -> 3, "b", Above)])');
  expect(unread.issues).toEqual([
    "GraphPlot: Labeled(…): where a label goes is not read",
    "GraphPlot: Sideways is not a style; read are a color, Opacity, Thickness and Dashing",
  ]);
  expect(strokes(unread.box)).toHaveLength(2);
});

test("Graph's own options are read, under the plot's", () => {
  const edges = "[UndirectedEdge(1, 2), UndirectedEdge(2, 3), UndirectedEdge(3, 1)]";
  const options =
    'EdgeStyle -> [UndirectedEdge(1, 2) -> Red], VertexStyle -> Blue, VertexSize -> 0.5, EdgeLabels -> "Name"';
  const own = lowered(`GraphPlot(Graph(${edges}, ${options}))`);
  expect(own.issues).toEqual([]);
  expect(own.box).toEqual(lowered(`GraphPlot(${TRIANGLE}, ${options})`).box);
  expect(lowered(`TreeGraph(Graph([1 -> 2, 1 -> 3], ${options}))`).box).toEqual(
    lowered(`TreeGraph([1 -> 2, 1 -> 3], ${options})`).box,
  );
  expect(lowered(`LayeredGraphPlot(Graph([1 -> 2, 1 -> 3], ${options}))`).box).toEqual(
    lowered(`LayeredGraphPlot([1 -> 2, 1 -> 3], ${options})`).box,
  );

  // VertexLabels -> "Name" draws the names, unless the plot says they don't show.
  const shown = lowered(`GraphPlot(Graph(${edges}, VertexLabels -> "Name"))`);
  expect(shown.issues).toEqual([]);
  expect(names(shown.box)).toEqual(["1", "2", "3"]);
  expect(names(lowered(`TreeGraph(Graph([1 -> 2], VertexLabels -> "Name"))`).box)).toEqual(["1", "2"]);
  expect(names(lowered(`LayeredGraphPlot(Graph([1 -> 2], VertexLabels -> "Name"))`).box)).toEqual(["1", "2"]);
  expect(names(lowered(`GraphPlot(Graph(${edges}, VertexLabels -> None))`).box)).toEqual([]);
  expect(lowered(`GraphPlot(Graph(${edges}, VertexLabels -> None), VertexLabels -> "Name")`).box).toEqual(shown.box);
  expect(lowered(`GraphPlot(Graph(${edges}, VertexLabels -> "Name"), VertexLabels -> None)`).box).toEqual(
    PLAIN_EDGE.box,
  );

  // The plot's option lies over Graph's: Thick for every edge, with the red of Graph's rule. None stands in place of Graph's labels.
  const over = lowered(`GraphPlot(Graph(${edges}, ${options}), EdgeStyle -> Thick, EdgeLabels -> None)`);
  expect(over.issues).toEqual([]);
  expect(strokes(over.box)).toEqual([
    [RED, 2.5, 1, []],
    [RULE, 2.5, 1, []],
    [RULE, 2.5, 1, []],
  ]);
  expect(edgeLabels(over.box)).toEqual([]);
  expect(disks(over.box)).toEqual(disks(own.box));
  expect(lowered(`GraphPlot(Graph(${edges}, VertexStyle -> Blue), VertexStyle -> Automatic)`).box).toEqual(
    PLAIN_EDGE.box,
  );
  // A wrapper lies over both options: its edge is red, and thick and dashed as the rest are.
  const wrapped = lowered(
    `GraphPlot(Graph([Style(UndirectedEdge(1, 2), Red), UndirectedEdge(2, 3)], EdgeStyle -> Thick), EdgeStyle -> Dashed)`,
  );
  expect(strokes(wrapped.box)).toEqual([
    [RED, 2.5, 1, [6, 4]],
    [RULE, 2.5, 1, [6, 4]],
  ]);
  // A size or a label is the most specific source's: the plot's rule, then Graph's one for all.
  const sized = lowered(`GraphPlot(Graph(${edges}, VertexSize -> 0.5), VertexSize -> [3 -> 0.2])`);
  expect(sized.box).toEqual(lowered(`GraphPlot(${TRIANGLE}, VertexSize -> [3 -> 0.2, 1 -> 0.5, 2 -> 0.5])`).box);
  const named = lowered(
    `GraphPlot(Graph([Labeled(UndirectedEdge(1, 2), "a"), UndirectedEdge(2, 3)]), EdgeLabels -> "Name")`,
  );
  expect(edgeLabels(named.box).map((l) => l.text)).toEqual(["a", "2 — 3"]);

  // What Graph's option says that is not read is said as Graph's, and so is an option not read at all.
  expect(
    lowered(`GraphPlot(Graph(${edges}, EdgeStyle -> Sideways, VertexLabels -> [1 -> "a"], VertexShape -> x))`).issues,
  ).toEqual([
    "GraphPlot: Graph's VertexShape -> x is not read",
    "GraphPlot: Graph's EdgeStyle -> Sideways: Sideways is not a style; read are a color, Opacity, Thickness and Dashing",
    'GraphPlot: Graph\'s VertexLabels -> [1 -> "a"]: read are "Name", Automatic and None',
  ]);
  expect(lowered(`GraphPlot(Graph(${edges}, EdgeStyle -> [UndirectedEdge(4, 5) -> Red]))`).issues).toEqual([
    "GraphPlot: EdgeStyle: 4 -> 5 is not an edge",
  ]);
});

test("styles merge by attribute, the more specific source over the less", () => {
  const RED: GraphicsLook = { color: "red" };
  const thick = (px: number): GraphicsLook => ({ thickness: { px } });
  const dashed = (px: number): GraphicsLook => ({ dashing: [{ px }] });
  const look = (color: string, px: number, dash: number, opacity: number): GraphicsLook => ({
    color,
    ...thick(px),
    ...dashed(dash),
    opacity,
  });
  // Each source sets every attribute the ones over it leave unset, and one more of its own.
  const plot: GraphStyling = {
    edgeStyle: { rules: [[["1", "2"], { ...thick(2) }]], all: { ...thick(3), ...dashed(3) } },
    vertexStyle: { rules: [["1", { color: "plot rule" }]], all: { color: "plot all", opacity: 0.3 } },
  };
  const own: OwnStyling = {
    wrapped: { edgeStyle: { rules: [[["1", "2"], RED]] }, vertexStyle: { rules: [["1", { edge: null }]] } },
    options: {
      edgeStyle: { rules: [[["1", "2"], look("graph rule", 4, 4, 0.4)]], all: look("graph all", 5, 5, 0.5) },
      vertexStyle: {
        rules: [["1", { color: "graph rule", face: null }]],
        all: { color: "graph all", glow: "graph all" },
      },
    },
  };
  const styling = stylingUnder(plot, () => true, own);
  const edge = (a: string, b: string) => edgeSetting(styling.edgeStyle, a, b, false, lookOver);
  // 1. the wrapper's color; 2. the plot's rule's thickness; 3. the plot's dashing for all; 4. the opacity of Graph's rule.
  expect(edge("1", "2")).toEqual({ ...RED, ...thick(2), ...dashed(3), opacity: 0.4 });
  // An edge only the ones for all name: the plot's, then Graph's.
  expect(edge("2", "3")).toEqual({ color: "graph all", ...thick(3), ...dashed(3), opacity: 0.5 });
  expect(vertexSetting(styling.vertexStyle, "1", lookOver)).toEqual({
    edge: null,
    color: "plot rule",
    opacity: 0.3,
    face: null,
    glow: "graph all",
  });
  // 5. What no source sets is left to the drawer's default.
  expect(
    edgeSetting(stylingUnder({}, () => false, { wrapped: {}, options: {} }).edgeStyle, "1", "2", false, lookOver),
  ).toBe(undefined);
  // Without the merge, the most specific source's setting is the whole of it.
  expect(edgeSetting(styling.edgeStyle, "1", "2", false)).toEqual(RED);

  // An option the plot gives that sets nothing stands in place of Graph's; one it does not give leaves Graph's.
  expect(stylingUnder({}, () => true, own).edgeStyle).toEqual(own.wrapped.edgeStyle);
  expect(edgeSetting(stylingUnder({}, () => false, own).edgeStyle, "2", "3", false, lookOver)).toEqual(
    look("graph all", 5, 5, 0.5),
  );

  // Drawn: a red wrapper under EdgeStyle -> Thick is red and thick, and under Graph's Dashed dashed too.
  const merged = lowered("GraphPlot([Style(1 -> 2, Red), 2 -> 3, 3 -> 1], EdgeStyle -> Thick)");
  expect(merged.issues).toEqual([]);
  expect(strokes(merged.box)).toEqual([
    ["#ff5a5f", 2.5, 1, []],
    [RULE, 2.5, 1, []],
    [RULE, 2.5, 1, []],
  ]);
  const vertex = lowered(
    "GraphPlot(Graph([Style(1, Red), 2], [UndirectedEdge(1, 2)], VertexStyle -> Opacity(0.5)), VertexStyle -> [1 -> EdgeForm(Thick)])",
  );
  expect(vertex.issues).toEqual([]);
  const [first, second] = disks(vertex.box).map((d) => d.look);
  expect([first!.FaceForm, first!.Opacity, (first!.EdgeForm as unknown[][])[0]![1]]).toEqual(["#ff5a5f", 0.5, 2.5]);
  expect([second!.Opacity, (second!.EdgeForm as unknown[][])[0]![1]]).toEqual([
    0.5,
    (disks(PLAIN_EDGE.box)[0]!.look.EdgeForm as unknown[][])[0]![1],
  ]);
});

test('EdgeLabels -> "EdgeWeight" labels each edge with its weight of the Graph\'s EdgeWeight', () => {
  const texts = (text: string): string[] => edgeLabels(lowered(text).box).map((l) => l.text);
  const weighted = (edges: string, weights: string): string => `Graph(${edges}, EdgeWeight -> ${weights})`;
  const triangle = weighted(TRIANGLE, "[5, 7, 2.5]");
  const plot = lowered(`GraphPlot(${triangle}, EdgeLabels -> "EdgeWeight")`);
  expect(plot.issues).toEqual([]);
  expect(edgeLabels(plot.box).map((l) => l.text)).toEqual(["5", "7", "2.5"]);
  // The Graph's own EdgeLabels asks as the plot's does, and a weight is written as it is given.
  expect(texts(`GraphPlot(Graph(${TRIANGLE}, EdgeWeight -> [a, "b", 1/2], EdgeLabels -> "EdgeWeight"))`)).toEqual([
    "a",
    "b",
    "1 / 2",
  ]);
  expect(texts(`LayeredGraphPlot(${weighted("[1 -> 2, 1 -> 3]", "[4, 6]")}, EdgeLabels -> "EdgeWeight")`)).toEqual([
    "4",
    "6",
  ]);
  // A weight goes by its edge's place in the list: parallel edges keep their own, and a tree's, drawn
  // in another order (1 -> 3, 1 -> 2, then 2 -> 4), theirs.
  expect(texts(`GraphPlot(${weighted("[1 -> 2, 1 -> 2, 2 -> 3]", "[8, 9, 1]")}, EdgeLabels -> "EdgeWeight")`)).toEqual([
    "8",
    "9",
    "1",
  ]);
  const tree = lowered(
    `TreeGraph(${weighted("[2 -> 4, 1 -> 3, 1 -> 2]", "[10, 20, 30]")}, EdgeLabels -> "EdgeWeight")`,
  );
  expect(tree.issues).toEqual([]);
  expect(edgeLabels(tree.box).map((l) => l.text)).toEqual(["20", "30", "10"]);
  // A rule or a wrapper names its edge over the weights.
  expect(
    texts(`GraphPlot(${weighted('[Labeled(1 -> 2, "a"), 2 -> 3]', "[5, 7]")}, EdgeLabels -> "EdgeWeight")`),
  ).toEqual(["a", "7"]);
  // Weights no label asks for change nothing, and are not said.
  expect(lowered(`GraphPlot(${triangle})`)).toEqual(lowered(`GraphPlot(Graph(${TRIANGLE}))`));
});

test('EdgeLabels -> "EdgeWeight" with no weights labels nothing, and says so', () => {
  const NONE = 'EdgeLabels -> "EdgeWeight": the graph gives no EdgeWeight, so its edges have no labels';
  for (const [head, graph] of [
    ["GraphPlot", TRIANGLE],
    ["GraphPlot", `Graph(${TRIANGLE})`],
    ["GraphPlot", '{edges: [["a", "b"], ["b", "c"]]}'],
    ["LayeredGraphPlot", "[1 -> 2, 1 -> 3]"],
    ["TreeGraph", "[1 -> 2, 1 -> 3]"],
    ["TreeGraph", '{label: "1", children: [{label: "2"}, {label: "3"}]}'],
  ] as const) {
    const plot = lowered(`${head}(${graph}, EdgeLabels -> "EdgeWeight")`);
    expect(plot.issues, `${head} ${graph}`).toEqual([`${head}: ${NONE}`]);
    expect(edgeLabels(plot.box), `${head} ${graph}`).toEqual([]);
    expect(plotItems(plot.box as BoxNode), `${head} ${graph}`).toEqual(
      plotItems(lowered(`${head}(${graph})`).box as BoxNode),
    );
  }
  // Weights that are not one for each edge are said, and are no weights.
  const short = lowered(`GraphPlot(Graph(${TRIANGLE}, EdgeWeight -> [5, 7]), EdgeLabels -> "EdgeWeight")`);
  expect(short.issues).toEqual([
    "GraphPlot: Graph's EdgeWeight -> [5, 7]: read is a list of 3 weights, one for each edge in their order, or edge -> weight rules",
    `GraphPlot: ${NONE}`,
  ]);
  expect(edgeLabels(short.box)).toEqual([]);
  expect(lowered(`GraphPlot(Graph(${TRIANGLE}, EdgeWeight -> 3))`).issues).toHaveLength(1);
});

const weightTexts = (text: string): string[] => edgeLabels(lowered(text).box).map((l) => l.text);
const BY_WEIGHT = 'EdgeLabels -> "EdgeWeight"';

test("EdgeWeight as edge -> weight rules weighs the edges they name, and no other", () => {
  // An undirected edge is named either way round; the edge no rule names has no label.
  const some = lowered(
    `GraphPlot(Graph(${TRIANGLE}, DirectedEdges -> False, EdgeWeight -> [(2 -> 1) -> 5, UndirectedEdge(2, 3) -> 7]), ${BY_WEIGHT})`,
  );
  expect(some.issues).toEqual([]);
  expect(edgeLabels(some.box).map((l) => l.text)).toEqual(["5", "7"]);
  const whole = lowered(`GraphPlot(Graph(${TRIANGLE}, DirectedEdges -> False, EdgeWeight -> [5, 7, 2]), ${BY_WEIGHT})`);
  expect(edgeLabels(some.box)).toEqual(edgeLabels(whole.box).slice(0, 2));
  // A directed edge is named the way it points; parallel edges share their rule.
  const directed = `Graph([DirectedEdge(1, 2), DirectedEdge(2, 1), DirectedEdge(1, 2)], EdgeWeight -> [DirectedEdge(1, 2) -> a])`;
  expect(weightTexts(`GraphPlot(${directed}, ${BY_WEIGHT})`)).toEqual(["a", "a"]);
  expect(weightTexts(`LayeredGraphPlot(Graph([1 -> 2, 1 -> 3], EdgeWeight -> [(1 -> 3) -> 6]), ${BY_WEIGHT})`)).toEqual(
    ["6"],
  );
  // A tree's edges are drawn in another order (1 -> 3, 1 -> 2, then 2 -> 4), each with its own.
  const tree = lowered(
    `TreeGraph(Graph([2 -> 4, 1 -> 3, 1 -> 2], EdgeWeight -> [(2 -> 4) -> 10, (1 -> 2) -> 30]), ${BY_WEIGHT})`,
  );
  expect(tree.issues).toEqual([]);
  expect(edgeLabels(tree.box).map((l) => l.text)).toEqual(["30", "10"]);
  // The first rule that names an edge is its weight, and a label's rule still names its edge first.
  expect(
    weightTexts(
      `GraphPlot(Graph(${TRIANGLE}, DirectedEdges -> False, EdgeWeight -> [(1 -> 2) -> 5, (2 -> 1) -> 9]), EdgeLabels -> [(1 -> 2) -> "a"])`,
    ),
  ).toEqual(["a"]);
  expect(
    weightTexts(
      `GraphPlot(Graph(${TRIANGLE}, DirectedEdges -> False, EdgeWeight -> [(1 -> 2) -> 5, (2 -> 1) -> 9]), ${BY_WEIGHT})`,
    ),
  ).toEqual(["5"]);
  // Rules no label asks for change nothing.
  expect(lowered(`GraphPlot(Graph(${TRIANGLE}, DirectedEdges -> False, EdgeWeight -> [(1 -> 2) -> 5]))`)).toEqual(
    lowered(`GraphPlot(Graph(${TRIANGLE}, DirectedEdges -> False))`),
  );
});

test("EdgeWeight is the plot's option too, over the Graph's", () => {
  for (const [head, graph, weights, labels] of [
    ["GraphPlot", TRIANGLE, "[5, 7, 2]", ["5", "7", "2"]],
    ["GraphPlot", TRIANGLE, "[(3 -> 1) -> 2]", ["2"]],
    ["GraphPlot", '{edges: [["a", "b"], ["b", "c"]]}', "[4, 6]", ["4", "6"]],
    ["LayeredGraphPlot", "[1 -> 2, 1 -> 3]", "[(1 -> 3) -> 6]", ["6"]],
    ["TreeGraph", "[2 -> 4, 1 -> 3, 1 -> 2]", "[10, 20, 30]", ["20", "30", "10"]],
    ["TreeGraph", '{label: "1", children: [{label: "2"}, {label: "3"}]}', "[(1 -> 3) -> 6]", ["6"]],
    ["TreeGraph", '{label: "1", children: [{label: "2"}, {label: "3"}]}', "[4, 6]", ["4", "6"]],
  ] as const) {
    const plot = lowered(`${head}(${graph}, EdgeWeight -> ${weights}, ${BY_WEIGHT})`);
    expect(plot.issues, `${head} ${weights}`).toEqual([]);
    expect(
      edgeLabels(plot.box).map((l) => l.text),
      `${head} ${weights}`,
    ).toEqual(labels);
    // Weights no label asks for change nothing.
    expect(lowered(`${head}(${graph}, EdgeWeight -> ${weights})`), `${head} ${weights}`).toEqual(
      lowered(`${head}(${graph})`),
    );
  }
  // An edge takes the plot's weight where it gives one, a rule's or its place's in a list, else the Graph's.
  const own = `Graph(${TRIANGLE}, EdgeWeight -> [5, 7, 2])`;
  expect(weightTexts(`GraphPlot(${own}, EdgeWeight -> [(2 -> 3) -> 70], ${BY_WEIGHT})`)).toEqual(["5", "70", "2"]);
  expect(weightTexts(`GraphPlot(${own}, EdgeWeight -> [50, 70, 20], ${BY_WEIGHT})`)).toEqual(["50", "70", "20"]);
  const ruled = `Graph(${TRIANGLE}, EdgeWeight -> [(1 -> 2) -> 5, (2 -> 3) -> 7])`;
  expect(weightTexts(`GraphPlot(${ruled}, EdgeWeight -> [(2 -> 3) -> 70, (3 -> 1) -> 20], ${BY_WEIGHT})`)).toEqual([
    "5",
    "70",
    "20",
  ]);
  // The Graph's own EdgeLabels asks as the plot's does.
  expect(weightTexts(`GraphPlot(Graph(${TRIANGLE}, ${BY_WEIGHT}), EdgeWeight -> [5, 7, 2])`)).toEqual(["5", "7", "2"]);
});

test("an EdgeWeight that sets no weights stands in place of the Graph's, and what is not read is said", () => {
  const own = `Graph(${TRIANGLE}, EdgeWeight -> [5, 7, 2])`;
  const NONE =
    'GraphPlot: EdgeLabels -> "EdgeWeight": the plot\'s EdgeWeight gives no weights, so its edges have no labels';
  for (const none of ["Automatic", "None"]) {
    const plot = lowered(`GraphPlot(${own}, EdgeWeight -> ${none}, ${BY_WEIGHT})`);
    expect(plot.issues, none).toEqual([NONE]);
    expect(edgeLabels(plot.box), none).toEqual([]);
    expect(lowered(`GraphPlot(${own}, EdgeWeight -> ${none})`), none).toEqual(lowered(`GraphPlot(${own})`));
  }
  const short = lowered(`GraphPlot(${own}, EdgeWeight -> [5, 7], ${BY_WEIGHT})`);
  expect(short.issues).toEqual([
    "GraphPlot: EdgeWeight -> [5, 7]: read is a list of 3 weights, one for each edge in their order, or edge -> weight rules",
    NONE,
  ]);
  expect(edgeLabels(short.box)).toEqual([]);
  // A rule that names no edge is said, of the plot's and of the Graph's, and the rules that do still weigh.
  const stray = lowered(`GraphPlot(${TRIANGLE}, EdgeWeight -> [(4 -> 5) -> 1, (1 -> 2) -> 5], ${BY_WEIGHT})`);
  expect(stray.issues).toEqual(["GraphPlot: EdgeWeight: 4 -> 5 is not an edge"]);
  expect(edgeLabels(stray.box).map((l) => l.text)).toEqual(["5"]);
  expect(lowered(`GraphPlot(Graph(${TRIANGLE}, EdgeWeight -> [(4 -> 5) -> 1]))`).issues).toEqual([
    "GraphPlot: EdgeWeight: 4 -> 5 is not an edge",
  ]);
  // A directed edge is not named against its arrow.
  expect(
    lowered(`GraphPlot(Graph([DirectedEdge(1, 2)], EdgeWeight -> [DirectedEdge(2, 1) -> 5]), ${BY_WEIGHT})`).issues,
  ).toEqual(["GraphPlot: EdgeWeight: 2 -> 1 is not an edge"]);
  expect(lowered(`GraphPlot(${TRIANGLE}, EdgeWeight -> [1 -> 5])`).issues).toEqual([
    "GraphPlot: EdgeWeight -> [1 -> 5]: 1 -> 5 is not read; an edge is written (a -> b), DirectedEdge(a, b) or UndirectedEdge(a, b)",
  ]);
  const both = lowered(`GraphPlot(${TRIANGLE}, EdgeWeight -> [(1 -> 2) -> 5, 7, 2])`).issues;
  expect(both).toHaveLength(1);
  expect(both[0]).toMatch(/^GraphPlot: EdgeWeight -> .*: a list is weights or edge -> weight rules, not both$/);
  expect(lowered(`GraphPlot(${TRIANGLE}, EdgeWeight -> 3)`).issues).toHaveLength(1);
});
