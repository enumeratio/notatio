import { type Box, type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { diagramBoxOf } from "../src/diagram-lowering.ts";
import { type GraphData, graphPlotBox } from "../src/graph.ts";
import {
  breadthFirstLayers,
  type Edges,
  isTree,
  layeredDigraphPlacement,
  layeredPlacement,
  longestPathLayers,
  type Placement,
  springPlacement,
} from "../src/graph-layout.ts";
import { plotItems } from "../src/plot-box.ts";
import { optionIssuesOf, plotOfText } from "../src/symbols.ts";

const idsOf = (edges: Edges): string[] => [...new Set(edges.flat())];
const points = (placed: Placement): Record<string, [number, number]> =>
  Object.fromEntries([...placed.at].map(([id, p]) => [id, [p.x, p.y]]));

/** The least distance between two vertices of a placement. */
const closest = (placed: Placement): number => {
  const all = [...placed.at.values()];
  return Math.min(...all.flatMap((p, i) => all.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y))));
};

const binary: Edges = [
  ["r", "a"],
  ["r", "b"],
  ["a", "c"],
  ["a", "d"],
  ["b", "e"],
  ["b", "f"],
];
const diamond: Edges = [
  ["a", "b"],
  ["a", "c"],
  ["b", "d"],
  ["c", "d"],
];
const tailed: Edges = [
  ["1", "2"],
  ["2", "3"],
  ["3", "1"],
  ["3", "4"],
];

test("a tree is connected with one edge fewer than vertices", () => {
  expect(isTree(idsOf(binary), binary)).toBe(true);
  expect(isTree(["solo"], [])).toBe(true);
  expect(isTree(idsOf(diamond), diamond)).toBe(false);
  // Two edges on three vertices, but a loop and a repeat join nothing new.
  expect(
    isTree(
      ["a", "b", "c"],
      [
        ["a", "a"],
        ["a", "b"],
      ],
    ),
  ).toBe(false);
  expect(
    isTree(
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["b", "a"],
      ],
    ),
  ).toBe(false);
  expect(
    isTree(
      ["a", "b", "c", "d"],
      [
        ["a", "b"],
        ["c", "d"],
        ["d", "c"],
      ],
    ),
  ).toBe(false);
  expect(isTree([], [])).toBe(false);
});

test("breadth-first layers: a vertex's depth is its distance from the root", () => {
  const { depth, roots } = breadthFirstLayers(idsOf(binary), binary);
  expect(roots).toEqual(["r"]);
  expect(Object.fromEntries(depth)).toEqual({ r: 0, a: 1, b: 1, c: 2, d: 2, e: 2, f: 2 });
  // A cycle with a tail has no vertex nothing points into, so it is layered from its first vertex.
  expect(Object.fromEntries(breadthFirstLayers(idsOf(tailed), tailed).depth)).toEqual({ 1: 0, 2: 1, 3: 1, 4: 2 });
});

test("the root is the one vertex no edge enters, else a tree's center, else the first vertex", () => {
  const rootsOf = (edges: Edges): readonly string[] => breadthFirstLayers(idsOf(edges), edges).roots;
  expect(
    rootsOf([
      ["b", "c"],
      ["a", "b"],
    ]),
  ).toEqual(["a"]);
  // Two edges into `hub`: `x` and `y` are both unentered, so the tree hangs from its center.
  expect(
    rootsOf([
      ["x", "hub"],
      ["y", "hub"],
      ["hub", "z"],
    ]),
  ).toEqual(["hub"]);
  expect(
    rootsOf([
      ["1", "2"],
      ["2", "3"],
      ["3", "1"],
    ]),
  ).toEqual(["1"]);
  expect(
    rootsOf([
      ["1", "2"],
      ["3", "4"],
    ]),
  ).toEqual(["1", "3"]);
});

test("layered embedding: leaves take the columns, a parent the mean of its children", () => {
  const placed = layeredPlacement(idsOf(binary), binary);
  expect(points(placed)).toEqual({
    r: [69, 0],
    a: [23, 54],
    b: [115, 54],
    c: [0, 108],
    d: [46, 108],
    e: [92, 108],
    f: [138, 108],
  });
  expect([placed.width, placed.height]).toEqual([138, 108]);
  expect(closest(placed)).toBeGreaterThanOrEqual(46);
});

test("layered embedding of a graph with a cycle draws its breadth-first tree", () => {
  expect(points(layeredPlacement(idsOf(tailed), tailed))).toEqual({
    1: [23, 0],
    2: [0, 54],
    3: [46, 54],
    4: [46, 108],
  });
});

test("layered embedding sets unconnected parts side by side", () => {
  const edges: Edges = [
    ["a", "b"],
    ["c", "d"],
  ];
  expect(points(layeredPlacement(["a", "b", "c", "d", "alone"], edges))).toEqual({
    a: [0, 0],
    b: [0, 54],
    c: [46, 0],
    d: [46, 54],
    alone: [92, 0],
  });
});

test("layered digraph embedding: longest-path layers, sources on top", () => {
  expect(Object.fromEntries(longestPathLayers(idsOf(diamond), diamond))).toEqual({ a: 0, b: 1, c: 1, d: 2 });
  // A shortcut a -> d leaves d below b and c: its layer is the longest path's.
  const shortcut: Edges = [...diamond, ["a", "d"]];
  expect(longestPathLayers(idsOf(shortcut), shortcut).get("d")).toBe(2);
  expect(points(layeredDigraphPlacement(idsOf(diamond), diamond))).toEqual({
    a: [23, 0],
    b: [0, 54],
    c: [46, 54],
    d: [23, 108],
  });
});

test("spring embedding is the same every time, with every vertex clear of the others", () => {
  for (const edges of [
    binary,
    diamond,
    tailed,
    [
      ["1", "2"],
      ["3", "4"],
    ] as Edges,
  ]) {
    const placed = springPlacement(idsOf(edges), edges);
    expect(points(placed)).toEqual(points(springPlacement(idsOf(edges), edges)));
    // Vertices are disks of radius 10.
    expect(closest(placed)).toBeGreaterThan(25);
    for (const p of placed.at.values()) {
      expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
      expect(p.x >= 0 && p.x <= placed.width && p.y >= 0 && p.y <= placed.height).toBe(true);
    }
  }
});

test("spring embedding keeps a graph's symmetry: a triangle's sides are equal, a path's ends mirror", () => {
  const between = (placed: Placement, a: string, b: string): number =>
    Math.hypot(placed.at.get(a)!.x - placed.at.get(b)!.x, placed.at.get(a)!.y - placed.at.get(b)!.y);
  const triangle: Edges = [
    ["a", "b"],
    ["b", "c"],
    ["c", "a"],
  ];
  const sides = springPlacement(idsOf(triangle), triangle);
  for (const [a, b] of triangle) expect(Math.abs(between(sides, a, b) - 60)).toBeLessThanOrEqual(1);
  const path: Edges = [
    ["a", "b"],
    ["b", "c"],
  ];
  const bent = springPlacement(idsOf(path), path);
  expect(Math.abs(between(bent, "a", "b") - between(bent, "b", "c"))).toBeLessThanOrEqual(1);
  expect(springPlacement(["solo"], []).at.get("solo")).toEqual({ x: 0, y: 0 });
});

// ---------------------------------------------------------------------------
// GraphPlot's GraphLayout
// ---------------------------------------------------------------------------

const centers = (box: Box): unknown[] =>
  plotItems(box as BoxNode)
    .filter((i) => i.prim[0] === "DiskBox")
    .map((i) => optionsOfBox(i.prim).Center);
const labels = (box: Box): string[] =>
  plotItems(box as BoxNode)
    .filter((i) => i.prim[0] === "InsetBox")
    .map((i) => i.prim[1] as string);
const size = (box: Box): unknown => optionsOfBox(box as BoxNode).ImageSize;
const lowered = (text: string): { box: Box; issues: string[] } => {
  const plot = plotOfText(text)!;
  return { box: diagramBoxOf(plot.settings) as Box, issues: optionIssuesOf(plot.json as never) };
};

test("Automatic layers a tree, root on top, and leaves any other graph on its circle", () => {
  const tree = graphPlotBox({ edges: binary });
  // 138 by 108 between centers, 26 of room each side, 12 above; the box is y-up.
  expect(size(tree)).toEqual([190, 172]);
  expect(centers(tree)).toEqual([
    [95, 134],
    [49, 80],
    [141, 80],
    [26, 26],
    [72, 26],
    [118, 26],
    [164, 26],
  ]);
  const cycle: GraphData = { edges: [...binary, ["f", "r"]] };
  expect(graphPlotBox(cycle)).toEqual(graphPlotBox(cycle, { layout: "circular" }));
  expect(graphPlotBox({ edges: binary })).toEqual(graphPlotBox({ edges: binary }, { layout: "layered" }));
});

test("GraphLayout names the embedding, and Automatic is as none given", () => {
  const rules = "[1 -> 2, 2 -> 3, 3 -> 1, 3 -> 4]";
  const plain = lowered(`GraphPlot(${rules})`).box;
  expect(lowered(`GraphPlot(${rules}, GraphLayout -> Automatic)`).box).toEqual(plain);
  expect(lowered(`GraphPlot(${rules}, GraphLayout -> "CircularEmbedding")`).box).toEqual(plain);
  const layered = lowered(`GraphPlot(${rules}, GraphLayout -> "LayeredEmbedding")`);
  expect(layered.issues).toEqual([]);
  expect(centers(layered.box)).toEqual([
    [49, 134],
    [26, 80],
    [72, 80],
    [72, 26],
  ]);
  const digraph = lowered('GraphPlot([1 -> 2, 1 -> 3, 2 -> 4, 3 -> 4], GraphLayout -> "LayeredDigraphEmbedding")');
  expect(centers(digraph.box)).toEqual([
    [49, 134],
    [26, 80],
    [72, 80],
    [49, 26],
  ]);
  const spring = lowered(`GraphPlot(${rules}, GraphLayout -> "SpringElectricalEmbedding")`);
  expect(spring.issues).toEqual([]);
  expect(spring.box).not.toEqual(plain);
  expect(spring.box).toEqual(lowered(`GraphPlot(${rules}, GraphLayout -> "SpringElectricalEmbedding")`).box);
});

test("a tree can be put back on the circle, and an embedding that is not read is said", () => {
  const circle = lowered('GraphPlot([1 -> 2, 1 -> 3], GraphLayout -> "CircularEmbedding")');
  expect(size(circle.box)).toEqual([152, 164]);
  const unread = lowered('GraphPlot([1 -> 2, 1 -> 3], GraphLayout -> "SpiralEmbedding")');
  expect(unread.issues).toHaveLength(1);
  expect(unread.issues[0]).toContain("GraphLayout");
  expect(unread.box).toEqual(lowered("GraphPlot([1 -> 2, 1 -> 3])").box);
});

test("a self-loop's ring stays inside the frame in a layered or spring layout", () => {
  const looped: GraphData = {
    edges: [
      ["a", "a"],
      ["a", "b"],
      ["a", "c"],
    ],
  };
  for (const layout of ["layered", "spring"] as const) {
    const box = graphPlotBox(looped, { layout });
    const [, height] = size(box) as [number, number];
    const rings = plotItems(box as BoxNode).filter((i) => i.prim[0] === "DiskBox" && i.role === "Edge");
    expect(rings).toHaveLength(1);
    const { Center, Radius } = optionsOfBox(rings[0]!.prim) as { Center: [number, number]; Radius: number };
    expect(Center[1] + Radius).toBeLessThanOrEqual(height);
  }
});

// ---------------------------------------------------------------------------
// TreeGraph and Dendrogram from what is no dictionary
// ---------------------------------------------------------------------------

test("TreeGraph draws a list of edges or a Graph as the tree hung from its root", () => {
  const nested = lowered('TreeGraph({"label": "1", "children": [{"label": "2"}, {"label": "3"}]})').box;
  for (const text of [
    "TreeGraph([1 -> 2, 1 -> 3])",
    "TreeGraph([DirectedEdge(1, 2), UndirectedEdge(1, 3)])",
    "TreeGraph(Graph([1 -> 2, 1 -> 3]))",
  ]) {
    const { box, issues } = lowered(text);
    expect(issues).toEqual([]);
    expect(box).toEqual(nested);
  }
  expect(labels(lowered("TreeGraph([2 -> 1, 3 -> 1, 1 -> 4])").box)).toEqual(["1", "2", "3", "4"]);
});

test("what is no tree is said, in the frame and as an issue", () => {
  for (const text of [
    "TreeGraph([1 -> 2, 2 -> 3, 3 -> 1])",
    "TreeGraph([1 -> 2, 3 -> 4])",
    "TreeGraph([[0, 1], [1, 0]])",
    "TreeGraph(5)",
    "Dendrogram([1, 2, 5])",
    "Dendrogram([1 -> 2, 1 -> 3])",
  ]) {
    const { box, issues } = lowered(text);
    expect(issues, text).toHaveLength(1);
    expect(labels(box), text).toHaveLength(1);
    expect(centers(box), text).toEqual([]);
  }
});
