import { type Box, type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { diagramBoxOf } from "../src/diagram-lowering.ts";
import { dendrogramBox, type GraphData, graphPlotBox, ORIENTATIONS, type TreeNode } from "../src/graph.ts";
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
  const named = 'VertexLabels -> "Name"';
  const nested = lowered(`TreeGraph({"label": "1", "children": [{"label": "2"}, {"label": "3"}]}, ${named})`).box;
  expect(labels(nested)).toEqual(["1", "2", "3"]);
  for (const text of [
    `TreeGraph([UndirectedEdge(1, 2), UndirectedEdge(1, 3)], ${named})`,
    `TreeGraph(Graph([1 -> 2, 1 -> 3], DirectedEdges -> False), ${named})`,
  ]) {
    const { box, issues } = lowered(text);
    expect(issues).toEqual([]);
    expect(box).toEqual(nested);
  }
  for (const text of [`TreeGraph([1 -> 2, 1 -> 3], ${named})`, `TreeGraph(Graph([1 -> 2, 1 -> 3]), ${named})`]) {
    const { box, issues } = lowered(text);
    expect(issues).toEqual([]);
    expect(centers(box)).toEqual(centers(nested));
    expect(labels(box)).toEqual(labels(nested));
  }
  expect(labels(lowered(`TreeGraph([2 -> 1, 3 -> 1, 1 -> 4], ${named})`).box)).toEqual(["1", "2", "3", "4"]);
});

const edgePoints = (box: Box, mark: "ArrowBox" | "LineBox"): [number, number][][] =>
  plotItems(box as BoxNode)
    .filter((i) => i.prim[0] === mark && i.role === "Edge")
    .map((i) => (optionsOfBox(i.prim) as { Points: [number, number][] }).Points);

test("TreeGraph draws a directed edge as an arrow the way it is written, an undirected one as a line", () => {
  const { box } = lowered("TreeGraph([DirectedEdge(1, 2), UndirectedEdge(1, 3), DirectedEdge(4, 3)])");
  const [one, two, three, four] = centers(box) as [number, number][];
  expect(edgePoints(box, "LineBox")).toEqual([[one, three]]);
  const arrows = edgePoints(box, "ArrowBox");
  expect(arrows).toHaveLength(2);
  // An arrow runs between the rims of its two disks (radius 9), its last point at the head.
  const along = ([from, to]: [number, number][], a: [number, number], b: [number, number]): void => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const [end, center] of [
      [from, a],
      [to, b],
    ] as const)
      expect(Math.hypot(end[0] - center[0], end[1] - center[1])).toBeCloseTo(9, 9);
    expect(Math.hypot(to![0] - from![0], to![1] - from![1])).toBeCloseTo(length - 18, 9);
  };
  along(arrows[0]!, one!, two!);
  // 4 -> 3 is written toward the root: the head is on 3, the upper of the two.
  along(arrows[1]!, four!, three!);
  expect(four![1]).toBeLessThan(three![1]);
});

// ---------------------------------------------------------------------------
// "RootVertex"
// ---------------------------------------------------------------------------

test("a root vertex is the root of its own part, and the other parts keep theirs", () => {
  const edges: Edges = [
    ["a", "b"],
    ["b", "c"],
    ["x", "y"],
  ];
  const layers = breadthFirstLayers(idsOf(edges), edges, "c");
  expect(layers.roots).toEqual(["c", "x"]);
  expect(Object.fromEntries(layers.depth)).toEqual({ a: 2, b: 1, c: 0, x: 0, y: 1 });
  // The path a - b - c hung from its middle: b on top, its neighbors a column apart below it.
  const path = edges.slice(0, 2);
  expect(points(layeredPlacement(idsOf(path), path, "b"))).toEqual({ a: [0, 54], b: [23, 0], c: [46, 54] });
  // The binary tree from a: a's neighbors r, c, d in the order the edges name them, r's subtree first.
  const rooted = layeredPlacement(idsOf(binary), binary, "a");
  expect(["r", "c", "d"].map((id) => rooted.at.get(id))).toEqual([
    { x: 23, y: 54 },
    { x: 92, y: 54 },
    { x: 138, y: 54 },
  ]);
  expect(rooted.at.get("a")).toEqual({ x: (23 + 92 + 138) / 3, y: 0 });
  expect(layeredPlacement(idsOf(binary), binary, "nowhere")).toEqual(layeredPlacement(idsOf(binary), binary));
});

test('GraphLayout -> ["LayeredEmbedding", "RootVertex" -> v] hangs the layers from v', () => {
  const rules = "[1 -> 2, 2 -> 3, 3 -> 1, 3 -> 4]";
  const rooted = lowered(`GraphPlot(${rules}, GraphLayout -> ["LayeredEmbedding", "RootVertex" -> 4])`);
  expect(rooted.issues).toEqual([]);
  // 4 on top, 3 below it, then 2 and 1 side by side: the box is y-up.
  expect(centers(rooted.box)).toEqual([
    [72, 26],
    [26, 26],
    [49, 80],
    [49, 134],
  ]);
  const bare = lowered(`GraphPlot(${rules}, GraphLayout -> ["LayeredEmbedding"])`);
  expect(bare.issues).toEqual([]);
  expect(bare.box).toEqual(lowered(`GraphPlot(${rules}, GraphLayout -> "LayeredEmbedding")`).box);

  const tree = lowered(
    'TreeGraph([1 -> 2, 1 -> 3], GraphLayout -> ["LayeredEmbedding", "RootVertex" -> 2], VertexLabels -> "Name")',
  );
  expect(tree.issues).toEqual([]);
  expect(labels(tree.box)).toEqual(["2", "1", "3"]);
  const [two, one] = centers(tree.box) as [number, number][];
  // 1 -> 2 now points up, into the root.
  expect(edgePoints(tree.box, "ArrowBox")[0]!.at(-1)![1]).toBeGreaterThan(one![1]);
  expect(two![1]).toBeGreaterThan(one![1]);
});

test("a root that is no vertex, or a sub-option that is not read, is said and the figure drawn without it", () => {
  const rules = "[1 -> 2, 2 -> 3, 3 -> 1, 3 -> 4]";
  const layered = lowered(`GraphPlot(${rules}, GraphLayout -> "LayeredEmbedding")`).box;
  const missing = lowered(`GraphPlot(${rules}, GraphLayout -> ["LayeredEmbedding", "RootVertex" -> 9])`);
  expect(missing.issues).toEqual(["GraphPlot: RootVertex -> 9 is not a vertex"]);
  expect(missing.box).toEqual(layered);
  for (const layout of [
    '["LayeredEmbedding", "Orientation" -> Left]',
    '["LayeredEmbedding", "RootVertex" -> 1, "RootVertex" -> 2]',
  ]) {
    const unread = lowered(`GraphPlot(${rules}, GraphLayout -> ${layout})`);
    expect(unread.issues, layout).toHaveLength(1);
    expect(unread.box, layout).toEqual(layered);
  }
  const spring = lowered(`GraphPlot(${rules}, GraphLayout -> ["SpringElectricalEmbedding", "RootVertex" -> 1])`);
  expect(spring.issues).toHaveLength(1);
  expect(spring.box).toEqual(lowered(`GraphPlot(${rules}, GraphLayout -> "SpringElectricalEmbedding")`).box);

  const plain = lowered("TreeGraph([1 -> 2, 1 -> 3])").box;
  for (const layout of ['["LayeredEmbedding", "RootVertex" -> 9]', '"CircularEmbedding"']) {
    const tree = lowered(`TreeGraph([1 -> 2, 1 -> 3], GraphLayout -> ${layout})`);
    expect(tree.issues, layout).toHaveLength(1);
    expect(tree.box, layout).toEqual(plain);
  }
  expect(lowered('TreeGraph([1 -> 2, 1 -> 3], GraphLayout -> "LayeredEmbedding")')).toEqual({ box: plain, issues: [] });
  const nested = 'TreeGraph({"label": "1", "children": [{"label": "2"}]}';
  const dictionary = lowered(`${nested}, GraphLayout -> ["LayeredEmbedding", "RootVertex" -> 2])`);
  expect(dictionary.issues).toHaveLength(1);
  expect(dictionary.box).toEqual(lowered(`${nested})`).box);
});

test("what is no tree is said, in the frame and as an issue", () => {
  for (const text of [
    "TreeGraph([1 -> 2, 2 -> 3, 3 -> 1])",
    "TreeGraph([1 -> 2, 3 -> 4])",
    "TreeGraph([[0, 1], [1, 0]])",
    "TreeGraph(5)",
    "Dendrogram(5)",
    "Dendrogram([])",
    'Dendrogram(["a", "b"])',
    "Dendrogram([1, [2, 3]])",
    "Dendrogram([[1, 2], [3]])",
    'Dendrogram([1, 2, 5] -> ["a", "b"])',
  ]) {
    const { box, issues } = lowered(text);
    expect(issues, text).toHaveLength(1);
    expect(labels(box), text).toHaveLength(1);
    expect(centers(box), text).toEqual([]);
  }
});

// ---------------------------------------------------------------------------
// Dendrogram from data
// ---------------------------------------------------------------------------

test("Dendrogram clusters a list of numbers or of vectors into its merge tree", () => {
  const tree = (text: string): unknown => JSON.parse(plotOfText(text)!.settings["data"]!);
  const leaf = (label: string): unknown => ({ label });
  const merge = (height: number, ...children: unknown[]): unknown => ({ height, children });
  const numbers = merge(4, merge(2, merge(1, leaf("1"), leaf("2")), leaf("4")), leaf("8"));
  expect(tree("Dendrogram([1, 2, 4, 8])")).toEqual(numbers);
  expect(lowered("Dendrogram([1, 2, 4, 8])").issues).toEqual([]);
  expect(lowered("Dendrogram([1, 2, 4, 8])").box).toEqual(
    lowered(
      `Dendrogram({"height": 4, "children": [{"height": 2, "children": [{"height": 1, "children":
        [{"label": "1"}, {"label": "2"}]}, {"label": "4"}]}, {"label": "8"}]})`,
    ).box,
  );
  expect(tree("Dendrogram([[0, 0], [3, 4], [0, 1]])")).toEqual(
    merge(Math.hypot(3, 3), merge(1, leaf("[0, 0]"), leaf("[0, 1]")), leaf("[3, 4]")),
  );
  expect(tree("Dendrogram([1/2, 1, Pi])")).toEqual(
    merge(Math.PI - 1, merge(0.5, leaf("1 / 2"), leaf("1")), leaf("Pi")),
  );
});

test("Dendrogram names its leaves by element -> label, or data -> labels", () => {
  const named = lowered('Dendrogram([1 -> "a", 2 -> "b", 5 -> "c"])');
  expect(named.issues).toEqual([]);
  expect(labels(named.box)).toEqual(["a", "b", "c"]);
  expect(lowered('Dendrogram([1, 2, 5] -> ["a", "b", "c"])')).toEqual(named);
  expect(centers(named.box)).toEqual(centers(lowered("Dendrogram([1, 2, 5])").box));
  // Two elements alike, told apart by their labels.
  expect(labels(lowered("Dendrogram([1 -> 2, 1 -> 3])").box)).toEqual(["2", "3"]);
});

test("Dendrogram reads its orientation after data or a merge tree", () => {
  const given = '{"height": 2, "children": [{"label": "1"}, {"label": "3"}]}';
  const tree: TreeNode = { height: 2, children: [{ label: "1" }, { label: "3" }] };
  for (const first of ["[1, 3]", given]) {
    for (const orientation of ORIENTATIONS) {
      const { box, issues } = lowered(`Dendrogram(${first}, ${orientation})`);
      expect(issues, orientation).toEqual([]);
      expect(box, orientation).toEqual(dendrogramBox(tree, { orientation }));
    }
    const upright = lowered(`Dendrogram(${first})`);
    expect(lowered(`Dendrogram(${first}, Top)`)).toEqual(upright);
    expect(lowered(`Dendrogram(${first}, Left)`).box).not.toEqual(upright.box);
    // What is no side is said, and the tree drawn upright.
    for (const stray of ["Sideways", '"Left"', "2", "[Left]"]) {
      const { box, issues } = lowered(`Dendrogram(${first}, ${stray})`);
      expect(issues, stray).toHaveLength(1);
      expect(issues[0], stray).toContain("is not an orientation; give Top, Bottom, Left or Right");
      expect(box, stray).toEqual(upright.box);
    }
    const twice = lowered(`Dendrogram(${first}, Left, Right)`);
    expect(twice.issues).toEqual(["Dendrogram: Right: not read"]);
    expect(twice.box).toEqual(lowered(`Dendrogram(${first}, Left)`).box);
    const titled = lowered(`Dendrogram(${first}, Bottom, PlotLabel -> "t")`);
    expect(titled.issues).toEqual([]);
    expect(titled.box).toEqual(dendrogramBox(tree, { orientation: "Bottom", title: "t" }));
  }
  const complete = lowered('Dendrogram([1, 2, 4, 8], Right, ClusterDissimilarityFunction -> "Complete")');
  expect(complete.issues).toEqual([]);
  expect(complete.box).not.toEqual(lowered("Dendrogram([1, 2, 4, 8], Right)").box);
  expect(lowered(`Dendrogram(${given}, Sideways, ClusterDissimilarityFunction -> "Complete")`).issues).toHaveLength(2);
});

test("Dendrogram reads ClusterDissimilarityFunction for data", () => {
  const heights = (text: string): number[] => {
    const all: number[] = [];
    const walk = (node: { height?: number; children?: never[] }): void => {
      if (node.height !== undefined) all.push(node.height);
      (node.children ?? []).forEach(walk);
    };
    walk(JSON.parse(plotOfText(text)!.settings["data"]!));
    return all;
  };
  const of = (linkage: string): string => `Dendrogram([1, 2, 4, 8], ClusterDissimilarityFunction -> ${linkage})`;
  expect(heights(of('"Single"'))).toEqual([4, 2, 1]);
  expect(heights(of("Automatic"))).toEqual([4, 2, 1]);
  expect(heights(of('"Complete"'))).toEqual([7, 3, 1]);
  expect(heights(of('"Average"'))).toEqual([17 / 3, 2.5, 1]);
  for (const linkage of ['"Single"', "Automatic", '"Complete"', '"Average"'])
    expect(lowered(of(linkage)).issues, linkage).toEqual([]);
  expect(heights(of('"WeightedAverage"'))).toEqual([5.25, 2.5, 1]);
  expect(heights(of('"Ward"')).map((h) => h.toFixed(9))).toEqual(
    [17 / Math.sqrt(6), 5 / Math.sqrt(3), 1].map((h) => h.toFixed(9)),
  );
  for (const linkage of ['"WeightedAverage"', '"Ward"']) expect(lowered(of(linkage)).issues, linkage).toEqual([]);
  // A linkage whose merges can fall below the ones under them is said, as any other not read, and the default drawn.
  for (const [linkage, why] of [
    ['"Centroid"', "a merge can come out lower than the merges under it"],
    ['"Median"', "a merge can come out lower than the merges under it"],
    ['"Nearest"', 'read are "Single", "Complete", "Average", "WeightedAverage", "Ward"'],
    ["Function(d, d)", 'read are "Single", "Complete", "Average", "WeightedAverage", "Ward"'],
  ] as const) {
    const unread = lowered(of(linkage));
    expect(unread.issues, linkage).toHaveLength(1);
    expect(unread.issues[0], linkage).toContain(`ClusterDissimilarityFunction -> ${linkage}: `);
    expect(unread.issues[0], linkage).toContain(why);
    expect(unread.box, linkage).toEqual(lowered("Dendrogram([1, 2, 4, 8])").box);
  }
  const given = 'Dendrogram({"height": 2, "children": [{"label": "x"}, {"label": "y"}]}';
  const tree = lowered(`${given}, ClusterDissimilarityFunction -> "Complete")`);
  expect(tree.issues).toHaveLength(1);
  expect(tree.box).toEqual(lowered(`${given})`).box);
});

test("Dendrogram reads DistanceFunction for data", () => {
  const tree = (text: string): unknown => JSON.parse(plotOfText(text)!.settings["data"]!);
  const leaf = (label: string): unknown => ({ label });
  const merge = (height: number, ...children: unknown[]): unknown => ({ height, children });
  const of = (distance: string, more = ""): string =>
    `Dendrogram([[0, 0], [3, 4], [0, 1]], DistanceFunction -> ${distance}${more})`;
  const plain = "Dendrogram([[0, 0], [3, 4], [0, 1]])";
  const pair = merge(1, leaf("[0, 0]"), leaf("[0, 1]"));
  expect(tree(of("EuclideanDistance"))).toEqual(tree(plain));
  expect(tree(of("Automatic"))).toEqual(tree(plain));
  expect(tree(of("SquaredEuclideanDistance"))).toEqual(merge(18, pair, leaf("[3, 4]")));
  expect(tree(of("ManhattanDistance"))).toEqual(merge(6, pair, leaf("[3, 4]")));
  expect(tree(of("ChessboardDistance"))).toEqual(merge(3, pair, leaf("[3, 4]")));
  expect(tree(of("ManhattanDistance", ', ClusterDissimilarityFunction -> "Complete"'))).toEqual(
    merge(7, pair, leaf("[3, 4]")),
  );
  expect(tree("Dendrogram([[1, 0], [0, 3], [2, 0]], DistanceFunction -> CosineDistance)")).toEqual(
    merge(1, merge(0, leaf("[1, 0]"), leaf("[2, 0]")), leaf("[0, 3]")),
  );
  for (const distance of [
    "EuclideanDistance",
    "Automatic",
    "SquaredEuclideanDistance",
    "ManhattanDistance",
    "ChessboardDistance",
    "CosineDistance",
  ])
    expect(lowered(of(distance)).issues, distance).toEqual([]);
  // A distance not read, a function among them, is said and the Euclidean one drawn.
  for (const distance of ["CanberraDistance", '"ManhattanDistance"', "Function(x, x)"]) {
    const unread = lowered(of(distance));
    expect(unread.issues, distance).toHaveLength(1);
    expect(unread.issues[0], distance).toContain(
      "read are EuclideanDistance, SquaredEuclideanDistance, ManhattanDistance, ChessboardDistance, CosineDistance",
    );
    expect(unread.box, distance).toEqual(lowered(plain).box);
  }
  const given = 'Dendrogram({"height": 2, "children": [{"label": "x"}, {"label": "y"}]}';
  const drawn = lowered(`${given}, DistanceFunction -> ManhattanDistance)`);
  expect(drawn.issues).toEqual([
    "Dendrogram: DistanceFunction -> ManhattanDistance is read for data; a merge tree has its heights",
  ]);
  expect(drawn.box).toEqual(lowered(`${given})`).box);
});
