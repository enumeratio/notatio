// Graph & hierarchical layouts as `GraphicsBox`es (the wiki's Archive-Box-Primitives-Design, §6
// slice 4): TreePlot, GraphPlot, LayeredGraphPlot and Dendrogram from Wolfram's Data Visualization
// guide. Vertices are `DiskBox`es, edges `LineBox`es (`ArrowBox`es when directed), labels
// `InsetBox`es; `diagram.ts` draws the box.
//
// Every layout here is a pure, deterministic function of its input: no Math.random, no Date, no
// DOM measurement. These render server-side (VitePress SSR) and are asserted on exact
// coordinates, so the same input must always produce the same box.

import type { Box } from "@notatio/boxes";
import { ACCENT, GROUND, INK, RULE, Sketch, type Look, type Stroke, type TextStyle } from "./diagram.ts";
import { type GraphicsLook, pixels } from "./directives.ts";
import {
  breadthFirstLayers,
  type GraphLayout,
  isTree,
  layeredDigraphPlacement,
  layeredPlacement,
  longestPathLayers,
  type Placement,
  springPlacement,
} from "./graph-layout.ts";
import {
  EDGE_INDEX,
  EDGE_NAME,
  EDGE_WEIGHT,
  edgeSetting,
  type GraphStyling,
  lookOver,
  type Named,
  vertexSetting,
} from "./graph-style.ts";

const EDGE_STROKE: Stroke = { color: RULE, width: 1.5 };
const VERTEX_STROKE: Stroke = { color: ACCENT, width: 1.5 };
const EDGE: Look = { stroke: EDGE_STROKE };
const ARROW: Look = { fill: ACCENT, stroke: EDGE_STROKE };
const VERTEX: Look = { fill: GROUND, stroke: VERTEX_STROKE };
const NAME: TextStyle = { size: 9, color: INK, anchor: "middle", mono: true, opacity: 0.75 };
/** Mono text at `NAME`'s size is about 5.4px a character. */
const NAME_ADVANCE = 5.4;

/** A minimal empty frame for missing/invalid input. */
const emptyFrame = (label: string): Box => new Sketch(80, 40, { label }).box();

/** A frame saying why a figure is not drawn. */
export function problemBox(label: string, why: string): Box {
  const width = Math.max(80, Math.ceil(why.length * NAME_ADVANCE) + 16);
  const sketch = new Sketch(width, 40, { label });
  sketch.text([width / 2, 23], why, NAME);
  return sketch.box();
}

const vertexLabel = (sketch: Sketch, x: number, y: number, text: string): void => {
  sketch.text([x, y], text, NAME);
};

// ---------------------------------------------------------------------------
// Shared node/edge shapes
// ---------------------------------------------------------------------------

/** Nested-tree input shared by TreePlot and Dendrogram. */
export interface TreeNode {
  label?: string;
  /** Merge height (Dendrogram only -- TreePlot ignores it). */
  height?: number;
  /** The edge from the parent, where it is directed: `down` into this node, `up` out of it. */
  arrow?: "down" | "up";
  children?: TreeNode[];
}

/** Graph input shared by GraphPlot and LayeredGraphPlot. Node ids are strings. */
export interface GraphData {
  /** Explicit node id list (kept even if disconnected); inferred from edges when omitted. */
  nodes?: readonly string[];
  edges: readonly (readonly [string, string])[];
  /** Per edge, whether it is directed; left out, the plot's `directed` decides. */
  arrows?: readonly boolean[];
}

/** Union of `nodes` (in order) and every id appearing in `edges` (first-seen order). */
export function collectNodes(data: GraphData): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of data.nodes ?? [])
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  for (const [a, b] of data.edges)
    for (const id of [a, b])
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
  return out;
}

/**
 * A tree's graph as the nested tree `TreeGraph` draws, hung from `root` or else its own root, a
 * directed edge keeping the way it is written; undefined for a graph that is no tree.
 */
export function treeOfGraph(data: GraphData, root?: string): TreeNode | undefined {
  const ids = collectNodes(data);
  if (!isTree(ids, data.edges)) return undefined;
  const { parent, roots } = breadthFirstLayers(ids, data.edges, root);
  const nodes = new Map(ids.map((id): [string, TreeNode] => [id, { label: id }]));
  for (const [child, above] of parent) (nodes.get(above)!.children ??= []).push(nodes.get(child)!);
  for (const [i, [a, b]] of data.edges.entries())
    if (data.arrows?.[i]) {
      const down = parent.get(b) === a;
      nodes.get(down ? b : a)!.arrow = down ? "down" : "up";
    }
  return nodes.get(roots[0]!);
}

/**
 * A graph's vertices and edges as styling rules name them. An edge is directed where `arrows` says,
 * else where `directed` does; left out, every edge not written undirected is (a layered plot's).
 */
export function namedGraph(data: GraphData, directed?: boolean): Named {
  return {
    vertices: collectNodes(data),
    edges: data.edges.map(([a, b], i) => [
      a,
      b,
      directed === undefined ? data.arrows?.[i] !== false : (data.arrows?.[i] ?? directed),
    ]),
  };
}

/** A tree's vertices, by label, and its edges: parent to child, or the way an arrow is written. */
export function namedTree(root: TreeNode): Named {
  const vertices: string[] = [];
  const edges: [string, string, boolean][] = [];
  const walk = (node: TreeNode): void => {
    vertices.push(node.label ?? "");
    for (const child of node.children ?? []) {
      const [from, to] = child.arrow === "up" ? [child, node] : [node, child];
      edges.push([from.label ?? "", to.label ?? "", child.arrow !== undefined]);
      walk(child);
    }
  };
  walk(root);
  return { vertices, edges };
}

/** A line trimmed by each end's node radius, so it meets the nodes' boundaries, not their centers. */
function trimmedLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || dist <= r1 + r2) return { x1, y1, x2, y2 };
  const ux = dx / dist;
  const uy = dy / dist;
  return { x1: x1 + ux * r1, y1: y1 + uy * r1, x2: x2 - ux * r2, y2: y2 - uy * r2 };
}

interface At {
  readonly x: number;
  readonly y: number;
}

/** A disk on the page: its center and radius. */
interface Disk extends At {
  readonly r: number;
}

/** A directed edge: an arrow from the rim of `from`'s disk to the rim of `to`'s, the head on `to`. */
function arrowEdge(sketch: Sketch, from: Disk, to: Disk, look: Look = ARROW): void {
  const t = trimmedLine(from.x, from.y, to.x, to.y, from.r, to.r);
  sketch.arrow(
    [
      [t.x1, t.y1],
      [t.x2, t.y2],
    ],
    look,
  );
}

/** An undirected edge: a line between the rims of two disks. */
function lineEdge(sketch: Sketch, from: Disk, to: Disk, look: Look = EDGE): void {
  const t = trimmedLine(from.x, from.y, to.x, to.y, from.r, to.r);
  sketch.line(
    [
      [t.x1, t.y1],
      [t.x2, t.y2],
    ],
    look,
  );
}

// ---------------------------------------------------------------------------
// Styles, sizes and edge labels
// ---------------------------------------------------------------------------

/** A stroke as a style draws it: what the style leaves out is `plain`'s. */
const strokeOf = (style: GraphicsLook, plain: Stroke): Stroke => ({
  color: style.color ?? plain.color,
  width: style.thickness ? pixels(style.thickness) : plain.width,
  ...(style.opacity !== undefined && { opacity: style.opacity }),
  ...(style.dashing?.length && { dashing: style.dashing.map(pixels) }),
});

/** An edge's look under its `EdgeStyle`: an arrow's head takes the edge's color. */
function edgeLook(style: GraphicsLook | undefined, arrowed: boolean): Look {
  if (style === undefined) return arrowed ? ARROW : EDGE;
  return { ...(arrowed && { fill: style.color ?? ACCENT }), stroke: strokeOf(style, EDGE_STROKE) };
}

/** A vertex's look under its `VertexStyle`: the color fills the disk, `EdgeForm` is its rim. */
function vertexLook(style: GraphicsLook | undefined): Look {
  if (style === undefined) return VERTEX;
  const face = style.face === null ? undefined : { ...style, ...style.face };
  const rim = style.edge === null ? undefined : style.edge ? strokeOf(style.edge, VERTEX_STROKE) : VERTEX_STROKE;
  return {
    ...(face && { fill: face.color ?? GROUND }),
    ...(face?.opacity !== undefined && { opacity: face.opacity }),
    ...(rim && { stroke: rim }),
  };
}

/** The least distance between two of `points`; undefined for fewer than two, or two in one place. */
function leastDistance(points: readonly At[]): number | undefined {
  let least = Number.POSITIVE_INFINITY;
  for (const [i, p] of points.entries())
    for (const q of points.slice(i + 1)) least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y));
  return Number.isFinite(least) && least > 0 ? least : undefined;
}

/**
 * Each vertex's radius: `VertexSize` is its diameter as a fraction of the least distance between
 * two vertices, so at 1 the two nearest touch. A vertex with no size keeps `plain`.
 */
const radiusOf =
  (sizes: GraphStyling["vertexSize"], least: number | undefined, plain: number) =>
  (id: string): number => {
    const size = least === undefined ? undefined : vertexSetting(sizes, id);
    return size === undefined ? plain : (size * least!) / 2;
  };

/**
 * An edge's `EdgeLabels` text, from the most specific source that gives one: its rule's label, else
 * under `"Name"` its ends as the edge is drawn, under `"Index"` its place in the list, from 1, and
 * under `"EdgeWeight"` its weight of `weights`, the list's; an edge with no weight has no label.
 */
function edgeLabelOf(
  labels: GraphStyling["edgeLabels"],
  a: string,
  b: string,
  directed: boolean,
  index: number,
  weights?: readonly (string | null)[],
): string | undefined {
  for (let source = labels; source !== undefined; source = source.under) {
    const ruled = edgeSetting({ rules: source.rules }, a, b, directed);
    if (ruled !== undefined) return ruled;
    if (source.all === EDGE_NAME) return `${a} ${directed ? "→" : "—"} ${b}`;
    if (source.all === EDGE_INDEX) return String(index);
    if (source.all === EDGE_WEIGHT) return weights?.[index - 1] ?? undefined;
    if (source.all !== undefined) return source.all;
  }
  return undefined;
}

const LABEL_GAP = 5;

/**
 * A label at an edge's middle, set off to the side of the line away from the figure's center, so
 * the labels of edges that meet do not; an edge through the center has its label above (right, for
 * an upright edge). Where that side would run the label out of the frame, it takes the other.
 */
function edgeLabel(sketch: Sketch, from: At, to: At, text: string | undefined): void {
  if (text === undefined) return;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  let nx = (to.y - from.y) / length;
  let ny = -(to.x - from.x) / length;
  const outward = nx * (middle.x - sketch.width / 2) + ny * (middle.y - sketch.height / 2);
  if (Math.abs(outward) > 1e-9 ? outward < 0 : ny > 0 || (ny === 0 && nx < 0)) [nx, ny] = [-nx, -ny];
  const half = (text.length * NAME_ADVANCE) / 2;
  const off = LABEL_GAP + Math.abs(nx) * half + Math.abs(ny) * 3;
  const on = (side: 1 | -1): At => ({ x: middle.x + side * nx * off, y: middle.y + side * ny * off });
  const fits = (p: At): boolean =>
    p.x - half >= 0 && p.x + half <= sketch.width && p.y - NAME.size >= 0 && p.y + NAME.size <= sketch.height;
  const at = fits(on(1)) || !fits(on(-1)) ? on(1) : on(-1);
  sketch.text([at.x, at.y + 3], text, NAME, "EdgeLabel");
}

// ---------------------------------------------------------------------------
// TreePlot
// ---------------------------------------------------------------------------

const TREE_UNIT_X = 46;
const TREE_UNIT_Y = 54;
const TREE_R = 9;

export interface TreePlotOptions {
  title?: string;
  /** `VertexLabels -> "Name"` draws the names. */
  vertexLabels?: boolean;
  /** `EdgeStyle`, `VertexStyle`, `VertexSize` and `EdgeLabels`; a vertex is named by its label. */
  styling?: GraphStyling;
}

interface TreePlaced {
  x: number;
  depth: number;
  label: string;
  arrow?: "down" | "up";
  children: TreePlaced[];
}

/** Tidy layout: leaves take sequential x left-to-right, an internal node sits at the mean x of its children. */
function layoutTree(node: TreeNode, depth: number, leafCounter: { n: number }): TreePlaced {
  const kids = node.children ?? [];
  const own = { depth, label: node.label ?? "", ...(node.arrow && { arrow: node.arrow }) };
  if (kids.length === 0) {
    const x = leafCounter.n++;
    return { ...own, x, children: [] };
  }
  const placedKids = kids.map((k) => layoutTree(k, depth + 1, leafCounter));
  const x = placedKids.reduce((s, k) => s + k.x, 0) / placedKids.length;
  return { ...own, x, children: placedKids };
}

function maxDepthOf(node: TreePlaced): number {
  return node.children.reduce((m, k) => Math.max(m, maxDepthOf(k)), node.depth);
}

/** A rooted tree laid out tidily by depth: nodes as circles, parent -> child edges as lines, or arrows where directed. */
export function treePlotBox(root: TreeNode | undefined, opts: TreePlotOptions = {}): Box {
  if (!root) return emptyFrame("tree plot");

  const placed = layoutTree(root, 0, { n: 0 });
  const leaves = Math.max(1, countLeaves(placed));
  const depth = maxDepthOf(placed);

  const styling = opts.styling ?? {};
  const nodes: TreePlaced[] = [];
  const collect = (p: TreePlaced): void => {
    nodes.push(p);
    p.children.forEach(collect);
  };
  collect(placed);
  const least = leastDistance(nodes.map((p) => ({ x: p.x * TREE_UNIT_X, y: p.depth * TREE_UNIT_Y })));
  const radius = radiusOf(styling.vertexSize, least, TREE_R);
  // The widest vertex is the room the frame leaves around every center.
  const room = Math.max(TREE_R, ...nodes.map((p) => radius(p.label)));

  const mT = opts.title ? 24 : 12;
  const mL = 16;
  const mR = 16;
  const mB = 16;
  const disk = (p: TreePlaced): Disk => ({
    x: mL + p.x * TREE_UNIT_X + room,
    y: mT + p.depth * TREE_UNIT_Y + room,
    r: radius(p.label),
  });

  const w = mL + Math.max(0, leaves - 1) * TREE_UNIT_X + 2 * room + mR;
  const h = mT + depth * TREE_UNIT_Y + 2 * room + mB;
  const sketch = new Sketch(w, h, { label: "tree plot", title: opts.title });

  // A nested tree's edges are listed as the walk comes to them.
  let walked = 0;
  const walk = (p: TreePlaced): void => {
    for (const k of p.children) {
      walked += 1;
      const [from, to] = k.arrow === "up" ? [k, p] : [p, k];
      const directed = k.arrow !== undefined;
      const look = edgeLook(edgeSetting(styling.edgeStyle, from.label, to.label, directed, lookOver), directed);
      if (directed) arrowEdge(sketch, disk(from), disk(to), look);
      // A line runs center to center under its disks, and rim to rim where a style may show through them.
      else if (styling.vertexStyle) lineEdge(sketch, disk(from), disk(to), look);
      else
        sketch.line(
          [
            [disk(from).x, disk(from).y],
            [disk(to).x, disk(to).y],
          ],
          look,
        );
      edgeLabel(sketch, disk(from), disk(to), edgeLabelOf(styling.edgeLabels, from.label, to.label, directed, walked));
      walk(k);
    }
  };
  walk(placed);
  for (const p of nodes) {
    const at = disk(p);
    sketch.disk([at.x, at.y], at.r, vertexLook(vertexSetting(styling.vertexStyle, p.label, lookOver)));
    if (opts.vertexLabels) vertexLabel(sketch, at.x, at.y + at.r + 11, p.label);
  }
  return sketch.box();
}

function countLeaves(p: TreePlaced): number {
  return p.children.length === 0 ? 1 : p.children.reduce((s, k) => s + countLeaves(k), 0);
}

// ---------------------------------------------------------------------------
// GraphPlot
// ---------------------------------------------------------------------------

const GRAPH_R = 10;

export interface GraphPlotOptions {
  title?: string;
  /** Draw arrowheads a -> b (Wolfram's `DirectedEdge`). */
  directed?: boolean;
  /** `VertexLabels -> "Name"` draws the names. */
  vertexLabels?: boolean;
  /** `GraphLayout`; left out (`Automatic`), a tree is layered and any other graph circular. */
  layout?: GraphLayout;
  /** `"RootVertex"`: the vertex a layered layout hangs its part of the graph from. */
  root?: string;
  /** `EdgeStyle`, `VertexStyle`, `VertexSize` and `EdgeLabels`. */
  styling?: GraphStyling;
}

const PLACEMENTS: Record<
  Exclude<GraphLayout, "circular">,
  (ids: readonly string[], edges: GraphData["edges"], root?: string) => Placement
> = {
  layered: layeredPlacement,
  "layered-digraph": layeredDigraphPlacement,
  spring: springPlacement,
};

/** A deterministic circular layout: node i of n sits at angle (i/n)*2*PI, starting at the top. */
function circularPositions(
  ids: readonly string[],
  R: number,
  cx: number,
  cy: number,
): Map<string, { x: number; y: number }> {
  const n = ids.length;
  const pos = new Map<string, { x: number; y: number }>();
  ids.forEach((id, i) => {
    if (n === 1) {
      pos.set(id, { x: cx, y: cy });
      return;
    }
    const angle = (i / n) * 2 * Math.PI - Math.PI / 2;
    pos.set(id, { x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle) });
  });
  return pos;
}

/** A graph's vertices where its layout puts them, edges as lines, or arrows where directed. */
export function graphPlotBox(data: GraphData | undefined, opts: GraphPlotOptions = {}): Box {
  const edges = data?.edges ?? [];
  const ids = data ? collectNodes(data) : [];
  if (ids.length === 0) return emptyFrame("graph plot");

  const styling = opts.styling ?? {};
  const mT = opts.title ? 24 : 12;
  const labelPad = 16;
  const layout = opts.layout ?? (isTree(ids, edges) ? "layered" : "circular");
  const R = Math.max(50, ids.length * 13);
  const placed = layout === "circular" ? undefined : PLACEMENTS[layout](ids, edges, opts.root);
  const radius = radiusOf(
    styling.vertexSize,
    leastDistance([...(placed?.at ?? circularPositions(ids, R, 0, 0)).values()]),
    GRAPH_R,
  );
  // The widest vertex is the room the frame leaves around every center, with the label's.
  const pad = Math.max(GRAPH_R, ...ids.map(radius)) + labelPad;
  let pos: Map<string, { x: number; y: number }>;
  let sketch: Sketch;
  if (placed === undefined) {
    const size = 2 * (R + pad);
    pos = circularPositions(ids, R, size / 2, mT + size / 2);
    const hasSelfLoop = edges.some(([a, b]) => a === b && pos.has(a));
    sketch = new Sketch(size, mT + size + (hasSelfLoop ? 4 : 0), { label: "graph plot", title: opts.title });
  } else {
    // The same room around the vertices as the circle leaves: a self-loop's ring fits above the top row.
    pos = new Map([...placed.at].map(([id, p]) => [id, { x: pad + p.x, y: mT + pad + p.y }]));
    sketch = new Sketch(placed.width + 2 * pad, mT + placed.height + 2 * pad, {
      label: "graph plot",
      title: opts.title,
    });
  }
  const disk = (id: string): Disk | undefined => {
    const p = pos.get(id);
    return p && { ...p, r: radius(id) };
  };

  for (const [i, [a, b]] of edges.entries()) {
    const pa = disk(a);
    const pb = disk(b);
    if (!pa || !pb) continue;
    const arrowed = (data?.arrows?.[i] ?? opts.directed) === true;
    const look = edgeLook(edgeSetting(styling.edgeStyle, a, b, arrowed, lookOver), arrowed);
    const label = edgeLabelOf(styling.edgeLabels, a, b, arrowed, i + 1, styling.edgeWeights);
    if (a === b) {
      selfLoop(sketch, pa, arrowed, look, label);
      continue;
    }
    if (arrowed) arrowEdge(sketch, pa, pb, look);
    else lineEdge(sketch, pa, pb, look);
    edgeLabel(sketch, pa, pb, label);
  }
  for (const id of ids) {
    const p = disk(id);
    if (!p) continue;
    sketch.disk([p.x, p.y], p.r, vertexLook(vertexSetting(styling.vertexStyle, id, lookOver)));
    if (opts.vertexLabels) vertexLabel(sketch, p.x, p.y + 3, id);
  }
  return sketch.box();
}

const LOOP_R = 8;

/** A ring touching its node's top, its label beside it; a directed one carries an arrowhead running into the node. */
function selfLoop(sketch: Sketch, node: Disk, arrowed: boolean, look: Look, label: string | undefined): void {
  const center: [number, number] = [node.x, node.y - node.r - LOOP_R];
  sketch.disk(center, LOOP_R, { stroke: look.stroke }, "Edge");
  if (label !== undefined)
    sketch.text([center[0] + LOOP_R + LABEL_GAP, center[1] + 3], label, { ...NAME, anchor: "start" }, "EdgeLabel");
  if (!arrowed) return;
  // Two points on the ring's lower right, in page angle (y down): the head lands next to the node.
  const at = (degrees: number): [number, number] => [
    center[0] + LOOP_R * Math.cos((degrees * Math.PI) / 180),
    center[1] + LOOP_R * Math.sin((degrees * Math.PI) / 180),
  ];
  sketch.arrow([at(40), at(100)], look);
}

// ---------------------------------------------------------------------------
// LayeredGraphPlot
// ---------------------------------------------------------------------------

const LAYER_UNIT_X = 70;
const LAYER_UNIT_Y = 64;

export interface LayeredGraphPlotOptions {
  title?: string;
  /** `VertexLabels -> "Name"` draws the names. */
  vertexLabels?: boolean;
  /** `EdgeStyle`, `VertexStyle`, `VertexSize` and `EdgeLabels`. */
  styling?: GraphStyling;
}

/** A DAG laid out top-to-bottom by longest-path layer, nodes ordered deterministically within each layer. */
export function layeredGraphPlotBox(data: GraphData | undefined, opts: LayeredGraphPlotOptions = {}): Box {
  const edges = data?.edges ?? [];
  const ids = data ? collectNodes(data) : [];
  if (ids.length === 0) return emptyFrame("layered graph plot");

  const layer = longestPathLayers(ids, edges);
  const maxLayer = Math.max(0, ...ids.map((id) => layer.get(id) ?? 0));

  const byLayer: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const id of ids) byLayer[layer.get(id) ?? 0].push(id);
  const maxCount = Math.max(1, ...byLayer.map((l) => l.length));

  const mT = opts.title ? 24 : 12;
  const mB = 16;
  const plotW = Math.max(2 * LAYER_UNIT_X, maxCount * LAYER_UNIT_X);

  const pos = new Map<string, { x: number; y: number }>();
  byLayer.forEach((layerIds, L) => {
    const k = layerIds.length;
    layerIds.forEach((id, i) => {
      const x = ((i + 0.5) / k) * plotW;
      const y = mT + L * LAYER_UNIT_Y + GRAPH_R;
      pos.set(id, { x, y });
    });
  });

  const styling = opts.styling ?? {};
  const radius = radiusOf(styling.vertexSize, leastDistance([...pos.values()]), GRAPH_R);
  // A vertex wider than the plain one pushes the frame out by the difference, on every side.
  const more = Math.max(GRAPH_R, ...ids.map(radius)) - GRAPH_R;
  const disk = (id: string): Disk | undefined => {
    const p = pos.get(id);
    return p && { x: p.x + more, y: p.y + more, r: radius(id) };
  };

  const h = mT + maxLayer * LAYER_UNIT_Y + 2 * GRAPH_R + mB;
  const sketch = new Sketch(plotW + 2 * more, h + 2 * more, { label: "layered graph plot", title: opts.title });

  for (const [i, [a, b]] of edges.entries()) {
    const pa = disk(a);
    const pb = disk(b);
    if (!pa || !pb || a === b) continue;
    const arrowed = data?.arrows?.[i] !== false;
    const look = edgeLook(edgeSetting(styling.edgeStyle, a, b, arrowed, lookOver), arrowed);
    if (arrowed) arrowEdge(sketch, pa, pb, look);
    else lineEdge(sketch, pa, pb, look);
    edgeLabel(sketch, pa, pb, edgeLabelOf(styling.edgeLabels, a, b, arrowed, i + 1, styling.edgeWeights));
  }
  for (const id of ids) {
    const p = disk(id);
    if (!p) continue;
    sketch.disk([p.x, p.y], p.r, vertexLook(vertexSetting(styling.vertexStyle, id, lookOver)));
    if (opts.vertexLabels) vertexLabel(sketch, p.x, p.y + 3, id);
  }
  return sketch.box();
}

// ---------------------------------------------------------------------------
// Dendrogram
// ---------------------------------------------------------------------------

const DENDRO_UNIT_X = 40;
const DENDRO_UNIT_Y = 24;
const DENDRO_PLOT_H = 150;
const DENDRO_R = 6;
/** From a leaf's center to where its label starts, beside it. */
const DENDRO_LABEL_GAP = DENDRO_R + 4;

/** The side a dendrogram's root sits on; its leaves are across from it. */
export const ORIENTATIONS = ["Top", "Bottom", "Left", "Right"] as const;
export type Orientation = (typeof ORIENTATIONS)[number];
export const isOrientation = (name: unknown): name is Orientation =>
  (ORIENTATIONS as readonly unknown[]).includes(name);

export interface DendrogramOptions {
  title?: string;
  orientation?: Orientation;
}

/** How far apart two clusters are, from how far apart their members are. */
export const LINKAGES = ["Single", "Complete", "Average", "WeightedAverage", "Ward"] as const;
export type Linkage = (typeof LINKAGES)[number];

/** How far apart two points are, by the name Wolfram gives the distance. */
export const DISTANCES = {
  EuclideanDistance: (p, q) => Math.hypot(...p.map((v, k) => v - q[k]!)),
  SquaredEuclideanDistance: (p, q) => p.reduce((sum, v, k) => sum + (v - q[k]!) ** 2, 0),
  ManhattanDistance: (p, q) => p.reduce((sum, v, k) => sum + Math.abs(v - q[k]!), 0),
  ChessboardDistance: (p, q) => Math.max(...p.map((v, k) => Math.abs(v - q[k]!))),
  // 1 - cos of the angle between them; a zero vector has no angle, and is 0 from every point.
  CosineDistance: (p, q) => {
    const dot = p.reduce((sum, v, k) => sum + v * q[k]!, 0);
    const norms = Math.hypot(...p) * Math.hypot(...q);
    return norms === 0 ? 0 : Math.max(0, 1 - dot / norms);
  },
} as const satisfies Record<string, (p: readonly number[], q: readonly number[]) => number>;
export type Distance = keyof typeof DISTANCES;
export const isDistance = (name: unknown): name is Distance =>
  typeof name === "string" && Object.hasOwn(DISTANCES, name);

/** The most elements clustered: every merge scans every pair, so the work grows as their cube. */
export const CLUSTER_LIMIT = 400;

/**
 * The Lance-Williams update: the distance from the merged cluster of A and B to a cluster K, from
 * `a` = d(A, K), `b` = d(B, K), `between` = d(A, B) and the three sizes. Every linkage here keeps
 * heights from falling as clusters merge, which centroid and median linkage do not.
 */
const JOIN: Record<
  Linkage,
  (a: number, b: number, between: number, sizeA: number, sizeB: number, sizeK: number) => number
> = {
  Single: (a, b) => Math.min(a, b),
  Complete: (a, b) => Math.max(a, b),
  Average: (a, b, _, sizeA, sizeB) => (sizeA * a + sizeB * b) / (sizeA + sizeB),
  WeightedAverage: (a, b) => (a + b) / 2,
  // Ward's update is on squared distances; distances go in and come out, so two points merge at
  // their distance, and two Euclidean clusters at sqrt(2 |A| |B| / (|A| + |B|)) times their centroids'.
  Ward: (a, b, between, sizeA, sizeB, sizeK) =>
    Math.sqrt(
      Math.max(0, (sizeA + sizeK) * a * a + (sizeB + sizeK) * b * b - sizeK * between * between) /
        (sizeA + sizeB + sizeK),
    ),
};

/**
 * The merge tree of agglomerative clustering: every point starts as its own cluster, and the two
 * clusters least far apart merge, at that distance as the height, until one is left. Points are
 * `distance` apart, Euclidean unless said. A cluster stands where its first point does in the order
 * given; among pairs equally far apart the one whose earlier cluster stands first merges, then the
 * one whose later cluster does, and the earlier cluster is the first child. Undefined for no points.
 */
export function clusterTree(
  points: readonly (readonly number[])[],
  labels: readonly string[],
  linkage: Linkage = "Single",
  distance: Distance = "EuclideanDistance",
): TreeNode | undefined {
  const nodes = points.map((_, i): TreeNode => ({ label: labels[i] ?? "" }));
  const sizes = points.map(() => 1);
  const apart = points.map((p) => points.map((q) => DISTANCES[distance](p, q)));
  const live = points.map((_, i) => i);
  while (live.length > 1) {
    let first = 0;
    let second = 1;
    let least = Infinity;
    for (let a = 0; a < live.length; a++)
      for (let b = a + 1; b < live.length; b++) {
        const d = apart[live[a]!]![live[b]!]!;
        if (d < least) [first, second, least] = [a, b, d];
      }
    const i = live[first]!;
    const j = live[second]!;
    for (const k of live)
      if (k !== i && k !== j)
        apart[i]![k] = apart[k]![i] = JOIN[linkage](
          apart[i]![k]!,
          apart[j]![k]!,
          least,
          sizes[i]!,
          sizes[j]!,
          sizes[k]!,
        );
    nodes[i] = { height: least, children: [nodes[i]!, nodes[j]!] };
    sizes[i]! += sizes[j]!;
    live.splice(second, 1);
  }
  return nodes[live[0] ?? 0];
}

interface DendroPlaced {
  x: number;
  height: number;
  label: string;
  children: DendroPlaced[];
}

/**
 * Merge-tree layout: leaves get sequential x in traversal order, an internal
 * node's x is the mean of its children's x. Height comes from `node.height`
 * when given; otherwise it's inferred as one more than its tallest child, so a
 * tree with no heights still renders a well-formed dendrogram.
 */
function layoutDendrogram(node: TreeNode, leafCounter: { n: number }): DendroPlaced {
  const kids = node.children ?? [];
  if (kids.length === 0) {
    const x = leafCounter.n++;
    return { x, height: 0, label: node.label ?? "", children: [] };
  }
  const placedKids = kids.map((k) => layoutDendrogram(k, leafCounter));
  const x = placedKids.reduce((s, k) => s + k.x, 0) / placedKids.length;
  const childMax = Math.max(...placedKids.map((k) => k.height));
  const height =
    typeof node.height === "number" && Number.isFinite(node.height) ? Math.max(node.height, childMax) : childMax + 1;
  return { x, height, label: node.label ?? "", children: placedKids };
}

type Spot = readonly [number, number];

/** Where a dendrogram's marks go: `at` a leaf position and a height, and a leaf's label by its spot. */
interface DendroFrame {
  width: number;
  height: number;
  /** The spot `across` leaf positions in, `up` the way from the leaves (0) to the root (1). */
  at: (across: number, up: number) => Spot;
  name: (leaf: Spot) => { at: Spot; look: TextStyle };
}

/**
 * The frame for `leaves` leaves with the root on the `orientation` side. Heights run toward the
 * root; a leaf's label is on the far side of it, below or above a leaf of an upright tree and
 * beside one of a tree on its side, which is as wide as its longest label (`labelRoom`) needs.
 */
function dendroFrame(orientation: Orientation, leaves: number, labelRoom: number, titled: boolean): DendroFrame {
  const top = titled ? 24 : 12;
  const span = Math.max(0, leaves - 1);
  const long = DENDRO_PLOT_H;
  if (orientation === "Top" || orientation === "Bottom") {
    const left = 16;
    const width = left + span * DENDRO_UNIT_X + 16;
    const height = top + long + 18 + (orientation === "Top" ? 0 : 12);
    return orientation === "Top"
      ? {
          width,
          height,
          at: (across, up) => [left + across * DENDRO_UNIT_X, top + (1 - up) * long],
          name: ([x, y]) => ({ at: [x, y + DENDRO_R + 11], look: NAME }),
        }
      : {
          width,
          height,
          at: (across, up) => [left + across * DENDRO_UNIT_X, top + 18 + up * long],
          name: ([x, y]) => ({ at: [x, y - DENDRO_LABEL_GAP], look: NAME }),
        };
  }
  const width = 12 + long + DENDRO_LABEL_GAP + labelRoom + 8;
  const height = top + span * DENDRO_UNIT_Y + 12;
  const leafX = orientation === "Left" ? 12 + long : 8 + labelRoom + DENDRO_LABEL_GAP;
  const toRoot = orientation === "Left" ? -1 : 1;
  return {
    width,
    height,
    at: (across, up) => [leafX + toRoot * up * long, top + across * DENDRO_UNIT_Y],
    name: ([x, y]) => ({
      at: [x - toRoot * DENDRO_LABEL_GAP, y + 3],
      look: { ...NAME, anchor: orientation === "Left" ? "start" : "end" },
    }),
  };
}

/**
 * A hierarchical-clustering merge tree: brackets joined at merge heights, the root on the
 * `orientation` side (the top unless said) and the leaves in a row across from it.
 */
export function dendrogramBox(root: TreeNode | undefined, opts: DendrogramOptions = {}): Box {
  if (!root) return emptyFrame("dendrogram");

  const placed = layoutDendrogram(root, { n: 0 });
  const maxHeight = placed.height;
  const labelRoom = Math.ceil(longestLabelD(placed) * NAME_ADVANCE);
  const frame = dendroFrame(opts.orientation ?? "Top", countLeavesD(placed), labelRoom, Boolean(opts.title));
  const at = (across: number, height: number): Spot => frame.at(across, maxHeight === 0 ? 0 : height / maxHeight);

  const sketch = new Sketch(frame.width, frame.height, { label: "dendrogram", title: opts.title });
  const walk = (p: DendroPlaced): void => {
    if (p.children.length === 0) {
      const leaf = at(p.x, 0);
      const name = frame.name(leaf);
      sketch.disk(leaf, DENDRO_R, VERTEX);
      sketch.text(name.at, p.label, name.look);
      return;
    }
    const across = p.children.map((c) => c.x);
    for (const c of p.children) sketch.line([at(c.x, c.height), at(c.x, p.height)], EDGE);
    sketch.line([at(Math.min(...across), p.height), at(Math.max(...across), p.height)], EDGE);
    for (const c of p.children) walk(c);
  };
  walk(placed);
  return sketch.box();
}

function longestLabelD(p: DendroPlaced): number {
  return p.children.length === 0 ? p.label.length : Math.max(...p.children.map(longestLabelD));
}

function countLeavesD(p: DendroPlaced): number {
  return p.children.length === 0 ? 1 : p.children.reduce((s, k) => s + countLeavesD(k), 0);
}

// ---------------------------------------------------------------------------
// Reading the data
// ---------------------------------------------------------------------------

const isId = (v: unknown): v is string | number => typeof v === "string" || typeof v === "number";

/**
 * Coerce raw JSON into a `TreeNode`: `{ label?, height?, children? }`, recursively. A non-object
 * (or an object whose `children` isn't a list) still reads as a valid (possibly childless) node
 * rather than throwing.
 */
export function treeNodeOf(data: unknown): TreeNode | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const obj = data as Record<string, unknown>;
  const node: TreeNode = {};
  if (typeof obj.label === "string") node.label = obj.label;
  if (typeof obj.height === "number" && Number.isFinite(obj.height)) node.height = obj.height;
  if (obj.arrow === "down" || obj.arrow === "up") node.arrow = obj.arrow;
  if (Array.isArray(obj.children)) {
    const kids = obj.children.map(treeNodeOf).filter((k): k is TreeNode => k !== undefined);
    if (kids.length > 0) node.children = kids;
  }
  return node;
}

/**
 * Coerce raw JSON into `GraphData`: `{ nodes?: [...], edges: [[a,b], ...] }`. Node ids (numbers
 * or strings) are normalized to strings; malformed edges are dropped rather than throwing.
 */
export function graphOf(data: unknown): GraphData | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const obj = data as Record<string, unknown>;
  const nodes = Array.isArray(obj.nodes) ? obj.nodes.filter(isId).map(String) : undefined;
  const rawEdges = Array.isArray(obj.edges) ? obj.edges : [];
  const edges = rawEdges
    .filter(
      (e): e is [string | number, string | number] => Array.isArray(e) && e.length === 2 && isId(e[0]) && isId(e[1]),
    )
    .map(([a, b]): [string, string] => [String(a), String(b)]);
  const arrows = Array.isArray(obj.arrows) ? obj.arrows.map(Boolean) : undefined;
  return { nodes, edges, ...(arrows && { arrows }) };
}
