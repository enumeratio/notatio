import { type Box, type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { isDiagramBox, renderDiagram } from "../src/diagram.ts";
import {
  clusterTree,
  dendrogramBox,
  type Distance,
  DISTANCES,
  type GraphData,
  graphPlotBox,
  layeredGraphPlotBox,
  type Linkage,
  LINKAGES,
  treePlotBox,
  type TreeNode,
} from "../src/graph.ts";
import { diagramBoxOf } from "../src/diagram-lowering.ts";
import { plotItems } from "../src/plot-box.ts";
import { optionIssuesOf, planeShowOf, plotOfText } from "../src/symbols.ts";

// The boxes are y-up, as every Wolfram `Graphics`: a vertex at pixel row r of a frame H high is at H - r.
const prims = (box: Box, head: string): Record<string, unknown>[] =>
  plotItems(box as BoxNode)
    .filter((i) => i.prim[0] === head)
    .map((i) => optionsOfBox(i.prim));
const size = (box: Box): unknown => optionsOfBox(box as BoxNode).ImageSize;
const centers = (box: Box): unknown[] => prims(box, "DiskBox").map((o) => o.Center);
const labels = (box: Box): string[] =>
  plotItems(box as BoxNode)
    .filter((i) => i.prim[0] === "InsetBox")
    .map((i) => i.prim[1] as string);
const svgOf = (box: Box): string => renderDiagram(box as BoxNode);

test("each figure is a diagram GraphicsBox, and its SVG has a viewBox the size of its frame", () => {
  const box = treePlotBox({ label: "solo" });
  expect(isDiagramBox(box)).toBe(true);
  expect(svgOf(box)).toContain('viewBox="0 0 50 46"');
});

// ---------------------------------------------------------------------------
// TreePlot
// ---------------------------------------------------------------------------

const smallTree: TreeNode = {
  label: "root",
  children: [{ label: "a", children: [{ label: "a1" }, { label: "a2" }] }, { label: "b" }],
};

test("tree plot draws one disk per node and one line per edge", () => {
  const box = treePlotBox(smallTree);
  expect(prims(box, "DiskBox")).toHaveLength(5); // root, a, b, a1, a2
  expect(prims(box, "LineBox")).toHaveLength(4); // root-a, root-b, a-a1, a-a2
});

test("tree plot layout: leaves at sequential x, parent x = mean of children", () => {
  const box = treePlotBox(smallTree);
  // mL + 2*unitX + 2r + mR by mT + 2*unitY + 2r + mB
  expect(size(box)).toEqual([142, 154]);
  expect(centers(box)).toEqual(
    expect.arrayContaining([
      [25, 25], // a1 (leaf 0, depth 2)
      [71, 25], // a2 (leaf 1)
      [48, 79], // a: mean(0,1)=0.5
      [117, 79], // b
      [82.5, 133], // root: mean(0.5,2)=1.25
    ]),
  );
});

test("tree plot names every node where the names are asked for, and none otherwise", () => {
  expect(labels(treePlotBox(smallTree))).toEqual([]);
  const named = treePlotBox(smallTree, { vertexLabels: true });
  expect(labels(named).toSorted()).toEqual(["a", "a1", "a2", "b", "root"]);
  expect(svgOf(named)).toContain(">root<");
});

test("a single node draws one disk and no edges", () => {
  const box = treePlotBox({ label: "solo" });
  expect(prims(box, "DiskBox")).toHaveLength(1);
  expect(prims(box, "LineBox")).toHaveLength(0);
  expect(size(box)).toEqual([50, 46]);
});

test("missing/invalid input yields an empty placeholder frame", () => {
  const box = treePlotBox(undefined);
  expect(size(box)).toEqual([80, 40]);
  expect(prims(box, "DiskBox")).toHaveLength(0);
});

test("tree plot is a pure function: same input twice -> identical box", () => {
  expect(treePlotBox(JSON.parse(JSON.stringify(smallTree)))).toEqual(
    treePlotBox(JSON.parse(JSON.stringify(smallTree))),
  );
});

// ---------------------------------------------------------------------------
// GraphPlot
// ---------------------------------------------------------------------------

const square: GraphData = {
  edges: [
    ["a", "b"],
    ["b", "c"],
    ["c", "d"],
    ["d", "a"],
  ],
};

test("graph plot draws one disk per node and one line per edge", () => {
  const box = graphPlotBox(square);
  expect(prims(box, "DiskBox")).toHaveLength(4);
  expect(prims(box, "LineBox")).toHaveLength(4);
});

test("graph plot nodes sit on a deterministic circle, node 0 at the top", () => {
  const box = graphPlotBox(square);
  // n=4, R=52 (max(50, 4*13)), so cardinal angles land on exact integers; the frame is 156 by 168.
  expect(size(box)).toEqual([156, 168]);
  const [a, b] = centers(box) as number[][];
  expect(a).toEqual([78, 130]); // a: top of circle (angle -90deg)
  expect(b).toEqual([130, 78]); // b: right (angle 0deg)
});

test("nodes are inferred from edges when `nodes` is omitted", () => {
  const box = graphPlotBox({ edges: [["x", "y"]] }, { vertexLabels: true });
  expect(prims(box, "DiskBox")).toHaveLength(2);
  expect(labels(box)).toEqual(["x", "y"]);
});

test("a disconnected node (in `nodes` but no edges) still renders", () => {
  const box = graphPlotBox({ nodes: ["a", "b", "isolated"], edges: [["a", "b"]] }, { vertexLabels: true });
  expect(prims(box, "DiskBox")).toHaveLength(3);
  expect(labels(box)).toContain("isolated");
});

test("directed graphs draw their edges as arrows", () => {
  expect(prims(graphPlotBox(square), "ArrowBox")).toHaveLength(0);
  const directed = graphPlotBox(square, { directed: true });
  expect(prims(directed, "ArrowBox")).toHaveLength(4);
  expect(prims(directed, "LineBox")).toHaveLength(0);
  // Each arrow's head is a filled triangle after its line.
  expect(svgOf(directed).match(/<path/g)!.length).toBeGreaterThan(svgOf(graphPlotBox(square)).match(/<path/g)!.length);
});

test("a self-loop is a ring beside its node, not a line", () => {
  const box = graphPlotBox({ edges: [["a", "a"]] });
  expect(prims(box, "DiskBox")).toHaveLength(2); // the node and its loop
  expect(prims(box, "LineBox")).toHaveLength(0);
});

test("a single node with no edges renders without throwing", () => {
  const box = graphPlotBox({ nodes: ["only"], edges: [] });
  expect(prims(box, "DiskBox")).toHaveLength(1);
  expect(prims(box, "LineBox")).toHaveLength(0);
});

test("empty graph data yields an empty placeholder frame", () => {
  expect(size(graphPlotBox({ edges: [] }))).toEqual([80, 40]);
});

test("graph plot is a pure function: same input twice -> identical box", () => {
  expect(graphPlotBox(JSON.parse(JSON.stringify(square)))).toEqual(graphPlotBox(JSON.parse(JSON.stringify(square))));
});

// ---------------------------------------------------------------------------
// LayeredGraphPlot
// ---------------------------------------------------------------------------

const dag: GraphData = {
  edges: [
    ["a", "b"],
    ["a", "c"],
    ["b", "d"],
    ["c", "d"],
  ],
};

test("layered graph plot assigns longest-path layers", () => {
  const box = layeredGraphPlotBox(dag);
  // a: layer 0, b/c: layer 1 (side by side), d: layer 2 -- exact node centers.
  expect(size(box)).toEqual([140, 176]);
  expect(centers(box)).toEqual(
    expect.arrayContaining([
      [70, 154], // a
      [35, 90], // b
      [105, 90], // c
      [70, 26], // d
    ]),
  );
});

test("layered graph plot always draws arrows (a DAG is directed)", () => {
  expect(prims(layeredGraphPlotBox(dag), "ArrowBox")).toHaveLength(4);
});

test("a cyclic input still renders without hanging", () => {
  const box = layeredGraphPlotBox({
    edges: [
      ["a", "b"],
      ["b", "c"],
      ["c", "a"],
    ],
  });
  expect(prims(box, "DiskBox")).toHaveLength(3);
});

test("empty layered graph data yields an empty placeholder frame", () => {
  expect(size(layeredGraphPlotBox({ edges: [] }))).toEqual([80, 40]);
});

test("layered graph plot is a pure function: same input twice -> identical box", () => {
  expect(layeredGraphPlotBox(JSON.parse(JSON.stringify(dag)))).toEqual(
    layeredGraphPlotBox(JSON.parse(JSON.stringify(dag))),
  );
});

// ---------------------------------------------------------------------------
// Dendrogram
// ---------------------------------------------------------------------------

const merges: TreeNode = {
  height: 3,
  children: [{ height: 1, children: [{ label: "x" }, { label: "y" }] }, { label: "z" }],
};

test("dendrogram draws one disk per leaf and brackets at each merge height", () => {
  const box = dendrogramBox(merges);
  expect(prims(box, "DiskBox")).toHaveLength(3); // x, y, z
  expect(prims(box, "LineBox")).toHaveLength(6); // 2 merges * (2 verticals + 1 horizontal)
});

test("dendrogram layout: leaves along x, merges at their declared height", () => {
  const box = dendrogramBox(merges);
  expect(size(box)).toEqual([112, 180]); // mL + 2*unitX + mR by mT + plotH + mB
  expect(centers(box)).toEqual([
    [16, 18], // x (leaf 0, height 0 -> bottom)
    [56, 18], // y (leaf 1)
    [96, 18], // z (leaf 2)
  ]);
  // z's vertical drop spans the full range: from the leaf baseline up to the root merge height 3.
  expect(prims(box, "LineBox").map((o) => o.Points)).toContainEqual([
    [96, 18],
    [96, 168],
  ]);
});

test("a missing internal height is inferred as 1 + max(child height)", () => {
  const box = dendrogramBox({
    children: [{ children: [{ label: "x" }, { label: "y" }] }, { label: "z" }],
  });
  // inner merge (x,y) has no children with height, so it infers height 1;
  // the root then infers 1 + 1 = 2.
  expect(prims(box, "DiskBox")).toHaveLength(3);
  expect(prims(box, "LineBox")).toHaveLength(6);
});

test("a single node (no merges) draws one leaf, no brackets", () => {
  const box = dendrogramBox({ label: "solo" });
  expect(prims(box, "DiskBox")).toHaveLength(1);
  expect(prims(box, "LineBox")).toHaveLength(0);
});

test("missing/invalid input yields an empty placeholder frame", () => {
  expect(size(dendrogramBox(undefined))).toEqual([80, 40]);
});

test("a dendrogram's orientation is the side its root sits on, its leaves and their labels across from it", () => {
  const drawn = (orientation: "Top" | "Bottom" | "Left" | "Right"): Box => dendrogramBox(merges, { orientation });
  const names = (box: Box): unknown[] => prims(box, "InsetBox").map((o) => [o.Center, o.Alignment]);
  // z's drop runs from its leaf to the root's merge, the whole 150 of the heights.
  const drop = (box: Box): unknown => prims(box, "LineBox").map((o) => o.Points)[1];
  expect(drawn("Top")).toEqual(dendrogramBox(merges));

  // Leaves 18 under the top margin for their labels, which stand over them; the root 150 below.
  const bottom = drawn("Bottom");
  expect(size(bottom)).toEqual([112, 192]);
  expect(centers(bottom)).toEqual([
    [16, 162],
    [56, 162],
    [96, 162],
  ]);
  expect(drop(bottom)).toEqual([
    [96, 162],
    [96, 12],
  ]);
  expect(names(bottom)).toEqual([
    [[16, 172], "middle"],
    [[56, 172], "middle"],
    [[96, 172], "middle"],
  ]);

  // On its side the leaves are 24 apart, the first on top, and a label starts 10 past its leaf.
  const left = drawn("Left");
  expect(size(left)).toEqual([186, 72]);
  expect(centers(left)).toEqual([
    [162, 60],
    [162, 36],
    [162, 12],
  ]);
  expect(drop(left)).toEqual([
    [162, 12],
    [12, 12],
  ]);
  expect(names(left)).toEqual([
    [[172, 57], "start"],
    [[172, 33], "start"],
    [[172, 9], "start"],
  ]);

  const right = drawn("Right");
  expect(size(right)).toEqual([186, 72]);
  expect(centers(right)).toEqual([
    [24, 60],
    [24, 36],
    [24, 12],
  ]);
  expect(drop(right)).toEqual([
    [24, 12],
    [174, 12],
  ]);
  expect(names(right)).toEqual([
    [[14, 57], "end"],
    [[14, 33], "end"],
    [[14, 9], "end"],
  ]);
  for (const box of [bottom, left, right]) expect(labels(box)).toEqual(["x", "y", "z"]);
});

test("a dendrogram on its side is as wide as its longest label needs", () => {
  const long: TreeNode = { height: 1, children: [{ label: "a" }, { label: "a long label" }] };
  // 12 characters at 5.4 each, by one: 59 more of room.
  for (const orientation of ["Left", "Right"] as const)
    expect(size(dendrogramBox(long, { orientation }))).toEqual([186 + 59, 48]);
  expect(centers(dendrogramBox(long, { orientation: "Right" }))).toEqual([
    [83, 36],
    [83, 12],
  ]);
});

/** A merge tree as nested labels and heights: a leaf its label, a merge `[height, ...children]`. */
const shape = (node: TreeNode | undefined): unknown =>
  node?.children ? [node.height, ...node.children.map(shape)] : node?.label;
const clustered = (points: number[][], linkage?: Linkage, distance?: Distance): unknown =>
  shape(clusterTree(points, points.map(String), linkage, distance));

test("clustering merges the two clusters least far apart, at that distance", () => {
  const line = [[1], [2], [4], [8]];
  expect(clustered(line)).toEqual([4, [2, [1, "1", "2"], "4"], "8"]);
  expect(clustered(line, "Single")).toEqual(clustered(line));
  // {1, 2} is 3 from 4 at the farthest and 2.5 on average; {1, 2, 4} is 7 and (7 + 6 + 4) / 3 from 8.
  expect(clustered(line, "Complete")).toEqual([7, [3, [1, "1", "2"], "4"], "8"]);
  expect(clustered(line, "Average")).toEqual([17 / 3, [2.5, [1, "1", "2"], "4"], "8"]);
  // The linkage decides the tree too: 3 is 2 from both sides at the nearest (the earlier pair merges), 3 and 2.5 at the farthest.
  expect(clustered([[0], [1], [3], [5], [5.5]], "Single")).toEqual([2, [2, [1, "0", "1"], "3"], [0.5, "5", "5.5"]]);
  expect(clustered([[0], [1], [3], [5], [5.5]], "Complete")).toEqual([
    5.5,
    [1, "0", "1"],
    [2.5, "3", [0.5, "5", "5.5"]],
  ]);
});

test("clustering takes points in the plane by their Euclidean distance", () => {
  const points = [
    [0, 0],
    [3, 4],
    [0, 1],
    [10, 0],
  ];
  // (0,0)-(0,1) is 1; (3,4)-(0,1) is 3 sqrt 2, nearer than (3,4)-(0,0) at 5; (10,0)-(3,4) is sqrt 65.
  expect(clustered(points)).toEqual([Math.hypot(7, 4), [Math.hypot(3, 3), [1, "0,0", "0,1"], "3,4"], "10,0"]);
  expect(clustered(points, "Complete")).toEqual([Math.hypot(10, 1), [5, [1, "0,0", "0,1"], "3,4"], "10,0"]);
});

test("among pairs equally far apart the first in the order given merges", () => {
  expect(clustered([[1], [2], [3]])).toEqual([1, [1, "1", "2"], "3"]);
  // 3 stands first, and is 1 from 2 as 1 is: {3, 2} merges, and stands where 3 does.
  expect(clustered([[3], [1], [2]])).toEqual([1, [1, "3", "2"], "1"]);
  expect(clustered([[0], [0], [0]])).toEqual([0, [0, "0", "0"], "0"]);
  expect(clustered([[5]])).toEqual("5");
  expect(clusterTree([], [])).toBeUndefined();
});

test("weighted-average linkage averages the two merged clusters, whatever their sizes", () => {
  const line = [[1], [2], [4], [8]];
  // {1, 2} is (3 + 2) / 2 from 4, as on average; {1, 2, 4} is ((7 + 6) / 2 + 4) / 2 from 8, not 17 / 3.
  expect(clustered(line, "WeightedAverage")).toEqual([5.25, [2.5, [1, "1", "2"], "4"], "8"]);
  // It is average linkage until a merge of two clusters of different sizes has another cluster left to measure to.
  for (const points of [
    [[1], [2], [5]],
    [[0], [1], [10], [12]],
    [
      [0, 0],
      [3, 4],
      [0, 1],
    ],
  ])
    expect(clustered(points, "WeightedAverage")).toEqual(clustered(points, "Average"));
});

test("Ward linkage merges two points at their distance, and clusters by their centroids", () => {
  const line = [[1], [2], [4], [8]];
  // sqrt(2 |A| |B| / (|A| + |B|)) by the centroids' distance: {1, 2} at 1.5 and 4, then {1, 2, 4} at 7/3 and 8.
  const [top, [middle, pair]] = clustered(line, "Ward") as [number, [number, unknown]];
  expect(pair).toEqual([1, "1", "2"]);
  expect(middle).toBeCloseTo(Math.sqrt((2 * 2 * 1) / 3) * 2.5, 12);
  expect(top).toBeCloseTo(Math.sqrt((2 * 3 * 1) / 4) * (17 / 3), 12);
  // Two points merge as under every linkage; two pairs 10 apart at sqrt(2 * 2 * 2 / 4) * 10.
  expect(clustered([[0], [3]], "Ward")).toEqual(clustered([[0], [3]], "Complete"));
  const [pairs] = clustered([[0], [1], [10], [11]], "Ward") as [number];
  expect(pairs).toBeCloseTo(Math.SQRT2 * 10, 12);
});

/** The leaves under a node, as the points their labels name. */
const members = (node: TreeNode): number[][] =>
  node.children ? node.children.flatMap(members) : [node.label!.split(",").map(Number)];
const mean = (values: number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;
const centroid = (points: number[][]): number[] => points[0]!.map((_, k) => mean(points.map((p) => p[k]!)));
const between = (a: number[][], b: number[][]): number[] =>
  a.flatMap((p) => b.map((q) => DISTANCES.EuclideanDistance(p, q)));
/** How far apart two clusters are by a linkage's definition, from their members (or, weighted, their halves). */
const DEFINED: Record<Linkage, (a: TreeNode, b: TreeNode) => number> = {
  Single: (a, b) => Math.min(...between(members(a), members(b))),
  Complete: (a, b) => Math.max(...between(members(a), members(b))),
  Average: (a, b) => mean(between(members(a), members(b))),
  WeightedAverage: (a, b) =>
    a.children
      ? mean(a.children.map((half) => DEFINED.WeightedAverage(half, b)))
      : b.children
        ? mean(b.children.map((half) => DEFINED.WeightedAverage(a, half)))
        : DEFINED.Single(a, b),
  Ward: (a, b) => {
    const [p, q] = [members(a), members(b)];
    return (
      Math.sqrt((2 * p.length * q.length) / (p.length + q.length)) *
      DISTANCES.EuclideanDistance(centroid(p), centroid(q))
    );
  },
};

test("every merge is at the height its linkage defines, and none below the merges under it", () => {
  const points = [
    [0, 0],
    [1, 0],
    [0, 3],
    [5, 5],
    [6, 5],
    [5, 7],
    [9, 0],
    [2, 2],
  ];
  for (const linkage of LINKAGES) {
    const walk = (node: TreeNode): void => {
      if (!node.children) return;
      const [a, b] = node.children as [TreeNode, TreeNode];
      expect(node.height, linkage).toBeCloseTo(DEFINED[linkage](a, b), 10);
      for (const child of [a, b]) expect(child.height ?? 0, linkage).toBeLessThanOrEqual(node.height! + 1e-12);
      walk(a);
      walk(b);
    };
    const tree = clusterTree(points, points.map(String), linkage)!;
    expect(members(tree)).toHaveLength(points.length);
    walk(tree);
  }
});

test("clustering takes points by the distance named", () => {
  const points = [
    [0, 0],
    [3, 4],
    [0, 1],
  ];
  expect(clustered(points, "Single", "EuclideanDistance")).toEqual(clustered(points));
  // (3,4) from (0,1): 3 sqrt 2 as the crow flies, 18 squared, 6 along the axes, 3 on the larger axis.
  expect(clustered(points, "Single", "SquaredEuclideanDistance")).toEqual([18, [1, "0,0", "0,1"], "3,4"]);
  expect(clustered(points, "Single", "ManhattanDistance")).toEqual([6, [1, "0,0", "0,1"], "3,4"]);
  expect(clustered(points, "Single", "ChessboardDistance")).toEqual([3, [1, "0,0", "0,1"], "3,4"]);
  expect(clustered(points, "Complete", "ManhattanDistance")).toEqual([7, [1, "0,0", "0,1"], "3,4"]);
  // By angle alone: (1,0) and (2,0) point one way, (0,3) at a right angle to both.
  expect(
    clustered(
      [
        [1, 0],
        [0, 3],
        [2, 0],
      ],
      "Single",
      "CosineDistance",
    ),
  ).toEqual([1, [0, "1,0", "2,0"], "0,3"]);
  expect(DISTANCES.CosineDistance([1, 0], [-2, 0])).toBe(2);
  expect(DISTANCES.CosineDistance([0, 0], [1, 2])).toBe(0);
  // The distance decides the tree too. From (0,0), (3,3) and (4,0): the last two are nearest as the crow flies
  // (sqrt 10); the first two, in order, on the larger axis (3, as the last two); the outer two along the axes (4).
  const corner = [
    [0, 0],
    [3, 3],
    [4, 0],
  ];
  expect(clustered(corner)).toEqual([4, "0,0", [Math.hypot(1, 3), "3,3", "4,0"]]);
  expect(clustered(corner, "Single", "ChessboardDistance")).toEqual([3, [3, "0,0", "3,3"], "4,0"]);
  expect(clustered(corner, "Single", "ManhattanDistance")).toEqual([4, [4, "0,0", "4,0"], "3,3"]);
});

test("dendrogram is a pure function: same input twice -> identical box", () => {
  expect(dendrogramBox(JSON.parse(JSON.stringify(merges)))).toEqual(dendrogramBox(JSON.parse(JSON.stringify(merges))));
});

// ---------------------------------------------------------------------------
// Shared chrome
// ---------------------------------------------------------------------------

test("a title is the box's PlotLabel, centred above each frame", () => {
  for (const [box, title] of [
    [treePlotBox(smallTree, { title: "Family" }), "Family"],
    [graphPlotBox(square, { title: "Cycle" }), "Cycle"],
    [layeredGraphPlotBox(dag, { title: "DAG" }), "DAG"],
    [dendrogramBox(merges, { title: "Clusters" }), "Clusters"],
  ] as const) {
    expect(optionsOfBox(box as BoxNode).PlotLabel).toBe(title);
    expect(svgOf(box)).toContain(`>${title}<`);
  }
});

// ---------------------------------------------------------------------------
// Graphs written as Wolfram writes them
// ---------------------------------------------------------------------------

/** What `text` draws as, and what was said about it. */
const lowered = (text: string): { box: Box; issues: string[] } => {
  const plot = plotOfText(text)!;
  return { box: diagramBoxOf(plot.settings) as Box, issues: optionIssuesOf(plot.json as never) };
};
const counts = (box: Box): [number, number] => [prims(box, "LineBox").length, prims(box, "ArrowBox").length];

test("a list of rules is undirected, a Graph's rules directed, unless DirectedEdges says", () => {
  expect(counts(lowered("GraphPlot([1 -> 2, 2 -> 3])").box)).toEqual([2, 0]);
  expect(counts(lowered("GraphPlot([1 -> 2, 2 -> 3], DirectedEdges -> True)").box)).toEqual([0, 2]);
  expect(counts(lowered("GraphPlot(Graph([1 -> 2, 2 -> 3]))").box)).toEqual([0, 2]);
  expect(counts(lowered("GraphPlot(Graph([1 -> 2], DirectedEdges -> False))").box)).toEqual([1, 0]);
  const mixed = lowered(
    'GraphPlot(Graph([a, b, c, d], [DirectedEdge(a, b), UndirectedEdge(b, c)]), VertexLabels -> "Name")',
  );
  expect(counts(mixed.box)).toEqual([1, 1]);
  expect(labels(mixed.box)).toEqual(["a", "b", "c", "d"]);
  expect(mixed.issues).toEqual([]);
});

test("LayeredGraphPlot reads rules as directed", () => {
  expect(counts(lowered("LayeredGraphPlot([1 -> 2, 1 -> 3])").box)).toEqual([0, 2]);
});

test("input that can't be drawn says why, in the frame and as an issue", () => {
  for (const text of ["GraphPlot([[0, 1], [1, 0]])", "GraphPlot(PetersenGraph())", "GraphPlot([])"]) {
    const { box, issues } = lowered(text);
    expect(issues).toHaveLength(1);
    expect(labels(box)).toHaveLength(1);
  }
});

test('VertexLabels: no names by default or for None, names for "Name" and Automatic, another value or option is said', () => {
  for (const head of ["GraphPlot", "LayeredGraphPlot", "TreeGraph"]) {
    expect(labels(lowered(`${head}([1 -> 2])`).box), head).toEqual([]);
    expect(labels(lowered(`${head}([1 -> 2], VertexLabels -> None)`).box), head).toEqual([]);
    expect(labels(lowered(`${head}([1 -> 2], VertexLabels -> "Name")`).box), head).toEqual(["1", "2"]);
    expect(labels(lowered(`${head}([1 -> 2], VertexLabels -> Automatic)`).box), head).toEqual(["1", "2"]);
  }
  expect(lowered('GraphPlot([1 -> 2], VertexLabels -> "Index", Foo -> 1)').issues).toHaveLength(2);
});

test("a self-loop's ring is an Edge, with an arrowhead when directed", () => {
  const roles = (box: Box): unknown[] => plotItems(box as BoxNode).map((i) => [i.prim[0], i.role]);
  expect(roles(graphPlotBox({ edges: [["a", "a"]] }))).toContainEqual(["DiskBox", "Edge"]);
  expect(counts(graphPlotBox({ edges: [["a", "a"]] }))).toEqual([0, 0]);
  expect(counts(graphPlotBox({ edges: [["a", "a"]] }, { directed: true }))).toEqual([0, 1]);
});

test("Show of a list draws as Show of its layers", () => {
  const plots = "Plot(x, (x, 0, 1)), Plot(x^2, (x, 0, 1))";
  const list = plotOfText(`Show([${plots}], Frame -> True)`)!;
  const spread = plotOfText(`Show(${plots}, Frame -> True)`)!;
  expect(planeShowOf(list.json as never)).toEqual(planeShowOf(spread.json as never));
});
