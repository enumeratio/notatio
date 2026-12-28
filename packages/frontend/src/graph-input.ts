// What a graph plot's first argument says, read from the expression as written: the dictionary
// `{nodes?, edges}`, Wolfram's list of edges (`[a -> b, …]`) or a `Graph(…)`. Engine-free. Anything
// it can't draw is said (`problem`, or a note for what was left off), never drawn as an empty frame.

import type { GraphData } from "./graph.ts";
import { epsil, headOf, opsOf, strOf, symOf } from "./mathjson.ts";

type Json = Parameters<typeof epsil>[0];

export interface GraphReading {
  readonly data?: GraphData;
  /** Why nothing is drawn. */
  readonly problem?: string;
  /** What is drawn without it. */
  readonly notes: readonly string[];
}

const EDGE_FORMS = "an edge is a -> b, DirectedEdge(a, b) or UndirectedEdge(a, b)";

/** A vertex's name: a string or symbol as it is, any other expression as its Epsil. */
export const vertexOf = (node: Json): string => strOf(node) ?? symOf(node) ?? epsil(node);

export const isRule = (node: unknown): boolean => headOf(node) === "Rule" || headOf(node) === "KeyValuePair";

/** `name -> value` for a symbol-named option, as `Graph`'s trailing arguments hold them. */
const optionOf = (node: Json): [string, Json] | undefined => {
  if (!isRule(node)) return undefined;
  const [key, value] = opsOf(node);
  const name = key === undefined ? undefined : (symOf(key) ?? strOf(key));
  return name !== undefined && value !== undefined && /^[A-Z]/.test(name) ? [name, value] : undefined;
};

interface Edge {
  readonly ends: [string, string];
  readonly arrow: boolean;
}

/** The edge `node` spells, a `Rule` being directed where `rulesDirected`; undefined for no edge. */
function edgeOf(node: Json, rulesDirected: boolean, notes: Set<string>): Edge | undefined {
  const head = headOf(node);
  const [a, b, ...rest] = opsOf(node);
  if (head === "Labeled" || head === "Style") {
    notes.add(`${head}(…): edge labels and styles are not drawn`);
    return a === undefined ? undefined : edgeOf(a, rulesDirected, notes);
  }
  if (a === undefined || b === undefined) return undefined;
  const arrow = isRule(node)
    ? rulesDirected
    : head === "DirectedEdge"
      ? true
      : head === "UndirectedEdge" || head === "TwoWayRule"
        ? false
        : undefined;
  if (arrow === undefined) return undefined;
  if (rest.length > 0) notes.add("edge tags are not drawn");
  return { ends: [vertexOf(a), vertexOf(b)], arrow };
}

function edgeList(nodes: readonly Json[] | undefined, edges: Json, rulesDirected: boolean, notes: Set<string>) {
  if (headOf(edges) !== "List") return { problem: `${epsil(edges)} is not a list of edges; ${EDGE_FORMS}` };
  const items = opsOf(edges);
  if (items.length > 0 && items.every((e) => headOf(e) === "List"))
    return { problem: `adjacency matrices and pairs are not read; ${EDGE_FORMS}` };
  const read: Edge[] = [];
  for (const item of items) {
    const edge = edgeOf(item, rulesDirected, notes);
    if (edge === undefined) return { problem: `${epsil(item)} is not an edge; ${EDGE_FORMS}` };
    read.push(edge);
  }
  const vertices = nodes?.map(vertexOf);
  if (read.length === 0 && !vertices?.length) return { problem: "there are no vertices to draw" };
  return {
    data: {
      ...(vertices && { nodes: vertices }),
      edges: read.map((e) => e.ends),
      arrows: read.map((e) => e.arrow),
    } satisfies GraphData,
  };
}

/** `Graph(edges)` or `Graph(vertices, edges)`; its rules are directed unless `DirectedEdges -> False`. */
function graphHead(node: Json, notes: Set<string>) {
  const args = [...opsOf(node)];
  let rulesDirected = true;
  while (args.length > 1) {
    const option = optionOf(args.at(-1)!);
    if (option === undefined) break;
    args.pop();
    const [name, value] = option;
    if (name === "DirectedEdges" && (symOf(value) === "True" || symOf(value) === "False"))
      rulesDirected = symOf(value) === "True";
    else notes.add(`Graph's ${name} -> ${epsil(value)} is not read`);
  }
  const [first, second, ...rest] = args;
  if (first === undefined || rest.length > 0) return { problem: `${epsil(node)} is not Graph(vertices?, edges)` };
  return second === undefined
    ? edgeList(undefined, first, rulesDirected, notes)
    : edgeList(headOf(first) === "List" ? opsOf(first) : [first], second, rulesDirected, notes);
}

/** A dictionary's entries, as plain data: `edges` pairs of ids and `nodes` ids. */
function dictionaryOf(value: unknown, notes: Set<string>) {
  const isId = (v: unknown): boolean => typeof v === "string" || typeof v === "number";
  const { nodes, edges, ...others } = (value ?? {}) as Record<string, unknown>;
  if (!Array.isArray(edges) && !Array.isArray(nodes))
    return { problem: "a graph dictionary has edges (and nodes); write rules as a list, [a -> b, …]" };
  for (const key of Object.keys(others)) notes.add(`the dictionary key ${key} is not read`);
  const pairs = Array.isArray(edges) ? edges : [];
  const good = pairs.filter((e) => Array.isArray(e) && e.length === 2 && e.every(isId));
  if (good.length < pairs.length) notes.add("an edge that is not a pair [a, b] is not drawn");
  if (good.length === 0 && !(Array.isArray(nodes) && nodes.some(isId)))
    return { problem: "there are no vertices to draw" };
  return { data: value as GraphData };
}

/**
 * The graph `node` describes. `rulesDirected` is `DirectedEdges` for a bare list of rules
 * (undirected, as Wolfram's `GraphPlot` reads it); `plain` turns a dictionary into JSON data.
 */
export function readGraph(
  node: Json | undefined,
  rulesDirected: boolean,
  plain: (node: Json) => unknown,
): GraphReading {
  const notes = new Set<string>();
  const read = ((): { data?: GraphData; problem?: string } => {
    if (node === undefined) return { problem: "there is no graph to draw" };
    const head = headOf(node);
    if (head === "Graph") return graphHead(node, notes);
    if (head === "List") return edgeList(undefined, node, rulesDirected, notes);
    if (head === "Dictionary" || (node as { dict?: unknown }).dict !== undefined)
      return dictionaryOf(plain(node), notes);
    return { problem: `${epsil(node)} is not a graph; give a list of edges or Graph(…)` };
  })();
  return { ...read, notes: [...notes] };
}
