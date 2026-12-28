// Where a graph's vertices go: Wolfram's `GraphLayout` embeddings, as pure functions of the vertex
// ids and the edges as written. Engine-free and deterministic (no Math.random, no Date): the same
// graph always lands on the same points, so a figure can be asserted on its coordinates.
//
// A placement is in page pixels, y down, its bounding box starting at the origin; the caller adds
// its margins.

export type Edges = readonly (readonly [string, string])[];

/** `GraphLayout`'s embeddings, by the name the settings carry. */
export const GRAPH_LAYOUTS = {
  CircularEmbedding: "circular",
  LayeredEmbedding: "layered",
  LayeredDigraphEmbedding: "layered-digraph",
  SpringElectricalEmbedding: "spring",
} as const;

export type GraphLayout = (typeof GRAPH_LAYOUTS)[keyof typeof GRAPH_LAYOUTS];

export const isGraphLayout = (name: string | undefined): name is GraphLayout =>
  Object.values(GRAPH_LAYOUTS).includes(name as GraphLayout);

export interface Placement {
  readonly at: ReadonlyMap<string, { readonly x: number; readonly y: number }>;
  readonly width: number;
  readonly height: number;
}

/** Each vertex's neighbors, in the order the edges name them; loops and repeats left out. */
function neighborsOf(ids: readonly string[], edges: Edges): Map<string, string[]> {
  const near = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [a, b] of edges) {
    if (a === b || !near.has(a) || !near.has(b) || near.get(a)!.includes(b)) continue;
    near.get(a)!.push(b);
    near.get(b)!.push(a);
  }
  return near;
}

/** The connected components, each in vertex order, ordered by their first vertex. */
function componentsOf(ids: readonly string[], near: ReadonlyMap<string, readonly string[]>): string[][] {
  const component = new Map<string, number>();
  const parts: string[][] = [];
  for (const start of ids) {
    if (component.has(start)) continue;
    const stack = [start];
    component.set(start, parts.length);
    while (stack.length > 0)
      for (const next of near.get(stack.pop()!)!)
        if (!component.has(next)) {
          component.set(next, parts.length);
          stack.push(next);
        }
    parts.push([]);
  }
  for (const id of ids) parts[component.get(id)!]!.push(id);
  return parts;
}

/** A tree: connected, with one edge fewer than vertices (so no loop, repeat or cycle). */
export function isTree(ids: readonly string[], edges: Edges): boolean {
  if (ids.length === 0 || edges.length !== ids.length - 1) return false;
  const near = neighborsOf(ids, edges);
  const links = [...near.values()].reduce((sum, list) => sum + list.length, 0) / 2;
  return links === ids.length - 1 && componentsOf(ids, near).length === 1;
}

/** A tree's center: the vertex left when its leaves are peeled off round by round, the earlier of two. */
function centerOf(part: readonly string[], near: ReadonlyMap<string, readonly string[]>): string {
  const degree = new Map(part.map((id) => [id, near.get(id)!.length]));
  let left = [...part];
  while (left.length > 2) {
    const leaves = new Set(left.filter((id) => degree.get(id)! <= 1));
    for (const leaf of leaves) for (const next of near.get(leaf)!) degree.set(next, degree.get(next)! - 1);
    left = left.filter((id) => !leaves.has(id));
  }
  return left[0]!;
}

/**
 * The vertex a component is layered from: the one vertex no edge is written into, where there is
 * exactly one (`r -> a, r -> b` hangs from `r`); else a tree's center; else the first vertex.
 */
function rootOf(part: readonly string[], near: ReadonlyMap<string, readonly string[]>, edges: Edges): string {
  const entered = new Set(edges.filter(([a, b]) => a !== b).map(([, b]) => b));
  const sources = part.filter((id) => !entered.has(id));
  if (sources.length === 1) return sources[0]!;
  const links = part.reduce((sum, id) => sum + near.get(id)!.length, 0) / 2;
  return links === part.length - 1 ? centerOf(part, near) : part[0]!;
}

export interface Layering {
  /** Each vertex's layer: its distance from its component's root. */
  readonly depth: ReadonlyMap<string, number>;
  /** Each vertex's parent in the breadth-first tree; a root has none. */
  readonly parent: ReadonlyMap<string, string>;
  readonly roots: readonly string[];
}

/**
 * Breadth-first layers, edges read as undirected: a vertex's depth is its distance from the root.
 * `root` (`"RootVertex"`) is the root of the component it is in; the others keep their own.
 */
export function breadthFirstLayers(ids: readonly string[], edges: Edges, root?: string): Layering {
  const near = neighborsOf(ids, edges);
  const depth = new Map<string, number>();
  const parent = new Map<string, string>();
  const roots = componentsOf(ids, near).map((part) =>
    root !== undefined && part.includes(root) ? root : rootOf(part, near, edges),
  );
  for (const root of roots) {
    depth.set(root, 0);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!;
      for (const next of near.get(id)!) {
        if (depth.has(next)) continue;
        depth.set(next, depth.get(id)! + 1);
        parent.set(next, id);
        queue.push(next);
      }
    }
  }
  return { depth, parent, roots };
}

/**
 * Longest-path layers for a directed graph, by Kahn's algorithm: layer(v) = 1 + max(layer(u)) over
 * the edges u -> v, sources at layer 0. A cycle's members stay at the layer they last reached, so
 * cyclic input still gets a placement.
 */
export function longestPathLayers(ids: readonly string[], edges: Edges): Map<string, number> {
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  const waiting = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const [a, b] of edges) {
    if (!out.has(a) || !waiting.has(b)) continue;
    out.get(a)!.push(b);
    waiting.set(b, waiting.get(b)! + 1);
  }
  const layer = new Map<string, number>(ids.map((id) => [id, 0]));
  const visited = new Set<string>();
  const queue = ids.filter((id) => waiting.get(id) === 0);
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i]!;
    visited.add(u);
    for (const v of out.get(u)!) {
      layer.set(v, Math.max(layer.get(v)!, layer.get(u)! + 1));
      waiting.set(v, waiting.get(v)! - 1);
      if (waiting.get(v) === 0 && !visited.has(v)) queue.push(v);
    }
  }
  return layer;
}

export const LAYER_STEP_X = 46;
export const LAYER_STEP_Y = 54;

function placementOf(points: ReadonlyMap<string, { x: number; y: number }>): Placement {
  const xs = [...points.values()].map((p) => p.x);
  const ys = [...points.values()].map((p) => p.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const at = new Map([...points].map(([id, p]) => [id, { x: p.x - left, y: p.y - top }]));
  return { at, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/**
 * `"LayeredEmbedding"`: the breadth-first tree drawn tidily, root on top. Leaves take the columns
 * left to right and a parent sits at the mean of its children, so two vertices of a layer are at
 * least a column apart; an edge off the tree joins vertices already placed.
 */
export function layeredPlacement(ids: readonly string[], edges: Edges, root?: string): Placement {
  const { depth, parent, roots } = breadthFirstLayers(ids, edges, root);
  const children = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [child, above] of parent) children.get(above)!.push(child);
  const column = new Map<string, number>();
  let leaves = 0;
  const place = (id: string): number => {
    const below = children.get(id)!.map(place);
    const x = below.length === 0 ? leaves++ : below.reduce((sum, c) => sum + c, 0) / below.length;
    column.set(id, x);
    return x;
  };
  roots.forEach(place);
  return placementOf(
    new Map(ids.map((id) => [id, { x: column.get(id)! * LAYER_STEP_X, y: depth.get(id)! * LAYER_STEP_Y }])),
  );
}

/** `"LayeredDigraphEmbedding"`: longest-path layers, sources on top, each layer centred in the order its vertices are named. */
export function layeredDigraphPlacement(ids: readonly string[], edges: Edges): Placement {
  const layer = longestPathLayers(ids, edges);
  const rows = new Map<number, string[]>();
  for (const id of ids) rows.set(layer.get(id)!, [...(rows.get(layer.get(id)!) ?? []), id]);
  const points = new Map<string, { x: number; y: number }>();
  for (const [row, members] of rows)
    members.forEach((id, i) =>
      points.set(id, { x: (i - (members.length - 1) / 2) * LAYER_STEP_X, y: row * LAYER_STEP_Y }),
    );
  return placementOf(points);
}

const SPRING_ITERATIONS = 300;
/** A step is this much of the force: small enough that the points settle rather than swing past. */
const SPRING_STEP = 0.05;
/** The longest first step, in natural lengths; the cap falls linearly to zero. */
const SPRING_TEMPERATURE = 0.5;
/** The pull toward the middle that keeps unconnected parts from drifting off, in natural lengths. */
const SPRING_GRAVITY = 0.2;
const SPRING_EDGE_LENGTH = 60;
/** The least distance between two vertices' centers, in pixels. */
const SPRING_MIN_GAP = 30;

/**
 * `"SpringElectricalEmbedding"`: Fruchterman and Reingold's force layout with natural length 1.
 * Every pair repels by 1/d, an edge pulls its ends together by d^2, and each of `SPRING_ITERATIONS`
 * steps moves a vertex by `SPRING_STEP` of its force, capped by a temperature that falls to zero. It starts from the
 * circular layout, not from random points, so there is no seed to fix. The result is scaled to a
 * mean edge of `SPRING_EDGE_LENGTH` (wider if two vertices would be closer than `SPRING_MIN_GAP`)
 * and rounded to whole pixels.
 */
export function springPlacement(ids: readonly string[], edges: Edges): Placement {
  const n = ids.length;
  const near = neighborsOf(ids, edges);
  const index = new Map(ids.map((id, i) => [id, i]));
  const links = ids
    .flatMap((id, i) => near.get(id)!.map((other) => [i, index.get(other)!] as const))
    .filter(([i, j]) => i < j);
  const radius = Math.max(1, n / (2 * Math.PI));
  const x = ids.map((_, i) => radius * Math.cos((i / n) * 2 * Math.PI - Math.PI / 2));
  const y = ids.map((_, i) => radius * Math.sin((i / n) * 2 * Math.PI - Math.PI / 2));

  for (let step = 0; step < SPRING_ITERATIONS; step++) {
    const temperature = SPRING_TEMPERATURE * (1 - step / SPRING_ITERATIONS);
    const fx = x.map((v) => -SPRING_GRAVITY * v);
    const fy = y.map((v) => -SPRING_GRAVITY * v);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        // Two vertices on one point are pushed apart along x, by their order.
        const dx = x[i]! - x[j]! || (i - j) * 1e-3;
        const dy = y[i]! - y[j]!;
        const d2 = dx * dx + dy * dy;
        fx[i]! += dx / d2;
        fy[i]! += dy / d2;
        fx[j]! -= dx / d2;
        fy[j]! -= dy / d2;
      }
    for (const [i, j] of links) {
      const dx = x[i]! - x[j]!;
      const dy = y[i]! - y[j]!;
      const d = Math.hypot(dx, dy);
      fx[i]! -= dx * d;
      fy[i]! -= dy * d;
      fx[j]! += dx * d;
      fy[j]! += dy * d;
    }
    for (let i = 0; i < n; i++) {
      const force = Math.hypot(fx[i]!, fy[i]!);
      if (force === 0) continue;
      const move = Math.min(SPRING_STEP * force, temperature) / force;
      x[i]! += fx[i]! * move;
      y[i]! += fy[i]! * move;
    }
  }

  const between = (i: number, j: number): number => Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!);
  let closest = Infinity;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) closest = Math.min(closest, between(i, j));
  const meanEdge = links.reduce((sum, [i, j]) => sum + between(i, j), 0) / links.length;
  const scale = n === 1 ? 1 : Math.max(links.length > 0 ? SPRING_EDGE_LENGTH / meanEdge : 0, SPRING_MIN_GAP / closest);
  const placed = placementOf(new Map(ids.map((id, i) => [id, { x: x[i]! * scale, y: y[i]! * scale }])));
  const at = new Map([...placed.at].map(([id, p]) => [id, { x: Math.round(p.x), y: Math.round(p.y) }]));
  return { at, width: Math.ceil(placed.width), height: Math.ceil(placed.height) };
}
