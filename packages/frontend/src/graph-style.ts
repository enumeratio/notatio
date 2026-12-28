// How a graph plot's vertices and edges look, as its settings hold it: what `EdgeStyle`,
// `VertexStyle`, `VertexSize` and `EdgeLabels` read as (`graph-style-input.ts`), each one setting
// for every vertex or edge, or rules for some of them. Engine-free: the drawer reads it as data.

import type { GraphicsLook } from "./directives.ts";

/** An edge a rule names, by its ends as written. */
export type EdgeKey = readonly [string, string];

/** One setting for all, or rules for some: the first rule that names a vertex or edge is its setting. */
export interface Keyed<K, V> {
  readonly all?: V;
  readonly rules: readonly (readonly [K, V])[];
}

export interface GraphStyling {
  readonly edgeStyle?: Keyed<EdgeKey, GraphicsLook>;
  readonly vertexStyle?: Keyed<string, GraphicsLook>;
  /** A vertex's diameter, as a fraction of the least distance between two vertices. */
  readonly vertexSize?: Keyed<string, number>;
  /** An edge's label; `all` is `"Name"`, each edge labelled with its own name. */
  readonly edgeLabels?: Keyed<EdgeKey, string>;
}

/** The label `EdgeLabels -> "Name"` gives every edge. */
export const EDGE_NAME = "Name";

/** The settings that carry the four options, each what its option reads as, in JSON. */
export const GRAPH_STYLE_SETTINGS = {
  EdgeStyle: "edge-style",
  VertexStyle: "vertex-style",
  VertexSize: "vertex-size",
  EdgeLabels: "edge-labels",
} as const;

export type GraphStyleOption = keyof typeof GRAPH_STYLE_SETTINGS;

/** Each option's member of a `GraphStyling`. */
export const GRAPH_STYLE_MEMBERS = {
  EdgeStyle: "edgeStyle",
  VertexStyle: "vertexStyle",
  VertexSize: "vertexSize",
  EdgeLabels: "edgeLabels",
} as const satisfies Record<GraphStyleOption, keyof GraphStyling>;

/** How a graph's own text says it looks: its wrappers' rules, and what `Graph`'s options read as. */
export interface OwnStyling {
  readonly wrapped: GraphStyling;
  readonly options: GraphStyling;
  /** `Graph`'s `VertexLabels`: whether the names show. */
  readonly vertexLabels?: boolean;
}

/**
 * A graph's styling under its plot's. A wrapper round an edge or vertex is that one's setting; for
 * the rest an option the plot gives (`given`) stands in place of `Graph`'s, as Wolfram reads it.
 */
export function stylingUnder(
  plot: GraphStyling,
  given: (option: GraphStyleOption) => boolean,
  own: OwnStyling,
): GraphStyling {
  const out: Record<string, Keyed<unknown, unknown>> = {};
  for (const [option, member] of Object.entries(GRAPH_STYLE_MEMBERS) as [GraphStyleOption, keyof GraphStyling][]) {
    const base: Keyed<unknown, unknown> | undefined = given(option) ? plot[member] : own.options[member];
    const rules = [...(own.wrapped[member]?.rules ?? []), ...(base?.rules ?? [])];
    if (rules.length > 0 || base?.all !== undefined)
      out[member] = { ...(base?.all !== undefined && { all: base.all }), rules };
  }
  return out as GraphStyling;
}

function keyedOf(text: string | undefined): Keyed<never, never> | undefined {
  try {
    const value: unknown = text?.trim() ? JSON.parse(text) : undefined;
    return Array.isArray((value as { rules?: unknown } | undefined)?.rules)
      ? (value as Keyed<never, never>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** The styling a graph plot's settings hold. */
export function graphStylingOf(settings: Readonly<Record<string, string | undefined>>): GraphStyling {
  const edgeStyle = keyedOf(settings[GRAPH_STYLE_SETTINGS.EdgeStyle]);
  const vertexStyle = keyedOf(settings[GRAPH_STYLE_SETTINGS.VertexStyle]);
  const vertexSize = keyedOf(settings[GRAPH_STYLE_SETTINGS.VertexSize]);
  const edgeLabels = keyedOf(settings[GRAPH_STYLE_SETTINGS.EdgeLabels]);
  return {
    ...(edgeStyle && { edgeStyle }),
    ...(vertexStyle && { vertexStyle }),
    ...(vertexSize && { vertexSize }),
    ...(edgeLabels && { edgeLabels }),
  };
}

/** Whether a rule's edge is the edge `a`, `b`: its ends in that order, or either way round where the edge is undirected. */
const namesEdge = (key: EdgeKey, a: string, b: string, directed: boolean): boolean =>
  (key[0] === a && key[1] === b) || (!directed && key[0] === b && key[1] === a);

/** An edge's setting: the first rule that names it, else the one for all. */
export function edgeSetting<V>(
  keyed: Keyed<EdgeKey, V> | undefined,
  a: string,
  b: string,
  directed: boolean,
): V | undefined {
  return keyed?.rules.find(([key]) => namesEdge(key, a, b, directed))?.[1] ?? keyed?.all;
}

/** A vertex's setting: the first rule that names it, else the one for all. */
export function vertexSetting<V>(keyed: Keyed<string, V> | undefined, id: string): V | undefined {
  return keyed?.rules.find(([key]) => key === id)?.[1] ?? keyed?.all;
}

/** A graph as the rules are held to it: its vertices, and its edges with whether each is directed. */
export interface Named {
  readonly vertices: readonly string[];
  readonly edges: readonly (readonly [string, string, boolean])[];
}

/** The rules that name no vertex or edge of the graph, a sentence each. */
export function unmatchedRules(styling: GraphStyling, graph: Named): string[] {
  const edges = (option: string, keyed: Keyed<EdgeKey, unknown> | undefined): string[] =>
    (keyed?.rules ?? [])
      .filter(([key]) => !graph.edges.some(([a, b, directed]) => namesEdge(key, a, b, directed)))
      .map(([key]) => `${option}: ${key[0]} -> ${key[1]} is not an edge`);
  const vertices = (option: string, keyed: Keyed<string, unknown> | undefined): string[] =>
    (keyed?.rules ?? [])
      .filter(([key]) => !graph.vertices.includes(key))
      .map(([key]) => `${option}: ${key} is not a vertex`);
  return [
    ...edges("EdgeStyle", styling.edgeStyle),
    ...vertices("VertexStyle", styling.vertexStyle),
    ...vertices("VertexSize", styling.vertexSize),
    ...edges("EdgeLabels", styling.edgeLabels),
  ];
}
