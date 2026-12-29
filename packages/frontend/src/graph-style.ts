// How a graph plot's vertices and edges look, as its settings hold it: what `EdgeStyle`,
// `VertexStyle`, `VertexSize` and `EdgeLabels` read as (`graph-style-input.ts`), each one setting
// for every vertex or edge, or rules for some of them. Engine-free: the drawer reads it as data.

import type { GraphicsLook } from "./directives.ts";

/** An edge a rule names, by its ends as written. */
export type EdgeKey = readonly [string, string];

/**
 * One setting for all, or rules for some: the first rule that names a vertex or edge is its setting,
 * before the one for all. `under` is a less specific source, which sets what this one leaves unset.
 */
export interface Keyed<K, V> {
  readonly all?: V;
  readonly rules: readonly (readonly [K, V])[];
  readonly under?: Keyed<K, V>;
}

export interface GraphStyling {
  readonly edgeStyle?: Keyed<EdgeKey, GraphicsLook>;
  readonly vertexStyle?: Keyed<string, GraphicsLook>;
  /** A vertex's diameter, as a fraction of the least distance between two vertices. */
  readonly vertexSize?: Keyed<string, number>;
  /** An edge's label; `all` is `"Name"`, `"Index"` or `"EdgeWeight"`, each edge labelled with its own. */
  readonly edgeLabels?: Keyed<EdgeKey, string>;
  /** Each edge's weight as written, in the order of the edges, null where it has none: what `"EdgeWeight"` labels with. */
  readonly edgeWeights?: readonly (string | null)[];
}

/** `EdgeWeight` as it reads: a weight for each edge, in their order, or `edge -> weight` rules for some. */
export type EdgeWeights =
  | { readonly each: readonly string[] }
  | { readonly rules: readonly (readonly [EdgeKey, string])[] };

/** The label `EdgeLabels -> "Name"` gives every edge. */
export const EDGE_NAME = "Name";
/** The label `EdgeLabels -> "Index"` gives every edge: its place in the list of edges, from 1. */
export const EDGE_INDEX = "Index";
/** The label `EdgeLabels -> "EdgeWeight"` gives every edge: its weight, of the plot's `EdgeWeight` or the `Graph`'s. */
export const EDGE_WEIGHT = "EdgeWeight";

/** The setting that carries the edges' weights: a JSON list, each edge's weight as written, null where it has none. */
export const EDGE_WEIGHTS = "edge-weights";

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

type StyleMember = (typeof GRAPH_STYLE_MEMBERS)[GraphStyleOption];

/** How a graph's own text says it looks: its wrappers' rules, and what `Graph`'s options read as. */
export interface OwnStyling {
  readonly wrapped: GraphStyling;
  readonly options: GraphStyling;
  /** `Graph`'s `VertexLabels`: whether the names show. */
  readonly vertexLabels?: boolean;
}

/**
 * A graph's styling under its plot's, each source under the more specific one: a wrapper round an
 * edge or vertex, then the plot's option, then `Graph`'s. An option the plot gives (`given`) that
 * sets nothing (`Automatic`, `None`) still stands in place of `Graph`'s.
 */
export function stylingUnder(
  plot: GraphStyling,
  given: (option: GraphStyleOption) => boolean,
  own: OwnStyling,
): GraphStyling {
  const out: Record<string, Keyed<unknown, unknown>> = {};
  for (const [option, member] of Object.entries(GRAPH_STYLE_MEMBERS) as [GraphStyleOption, StyleMember][]) {
    const sources: (Keyed<unknown, unknown> | undefined)[] = [
      own.wrapped[member],
      plot[member],
      given(option) && plot[member] === undefined ? undefined : own.options[member],
    ];
    const layered = sources
      .filter((source) => source !== undefined)
      .reduceRight<Keyed<unknown, unknown> | undefined>(
        (under, source) => ({ ...source, ...(under && { under }) }),
        undefined,
      );
    if (layered) out[member] = layered;
  }
  return out as GraphStyling;
}

/** A style over a less specific one: each attribute is `look`'s where it sets one, else `under`'s. */
export const lookOver = (look: GraphicsLook, under: GraphicsLook): GraphicsLook => ({ ...under, ...look });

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
  const edgeWeights = weightsOf(settings[EDGE_WEIGHTS]);
  return {
    ...(edgeStyle && { edgeStyle }),
    ...(vertexStyle && { vertexStyle }),
    ...(vertexSize && { vertexSize }),
    ...(edgeLabels && { edgeLabels }),
    ...(edgeWeights && { edgeWeights }),
  };
}

function weightsOf(text: string | undefined): (string | null)[] | undefined {
  try {
    const value: unknown = text?.trim() ? JSON.parse(text) : undefined;
    return Array.isArray(value) && value.every((weight) => typeof weight === "string" || weight === null)
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the edges no rule names are labelled with their weights: the most specific source that
 * sets one label for all says `"EdgeWeight"`.
 */
export function labelsByWeight(labels: Keyed<EdgeKey, string> | undefined): boolean {
  for (let source = labels; source !== undefined; source = source.under)
    if (source.all !== undefined) return source.all === EDGE_WEIGHT;
  return false;
}

/** Whether a rule's edge is the edge `a`, `b`: its ends in that order, or either way round where the edge is undirected. */
const namesEdge = (key: EdgeKey, a: string, b: string, directed: boolean): boolean =>
  (key[0] === a && key[1] === b) || (!directed && key[0] === b && key[1] === a);

/**
 * Each of `edges`' weight, from the first of `sources`, the most specific first, that gives it one:
 * its place's in a list, or that of the first rule that names it. null for an edge with none.
 */
export function edgeWeightsOf(sources: readonly EdgeWeights[], edges: Named["edges"]): (string | null)[] {
  return edges.map(([a, b, directed], i) => {
    for (const source of sources) {
      const weight =
        "each" in source ? source.each[i] : source.rules.find(([key]) => namesEdge(key, a, b, directed))?.[1];
      if (weight !== undefined) return weight;
    }
    return null;
  });
}

/** What each source sets for the vertex or edge `names` picks out, the most specific first. */
function settingsOf<K, V>(keyed: Keyed<K, V> | undefined, names: (key: K) => boolean): V[] {
  const found: V[] = [];
  for (let source = keyed; source !== undefined; source = source.under) {
    const ruled = source.rules.find(([key]) => names(key))?.[1];
    if (ruled !== undefined) found.push(ruled);
    if (source.all !== undefined) found.push(source.all);
  }
  return found;
}

const settled = <V>(found: readonly V[], over: ((setting: V, under: V) => V) | undefined): V | undefined =>
  over === undefined
    ? found[0]
    : found.length > 0
      ? found.reduceRight((under, setting) => over(setting, under))
      : undefined;

/**
 * An edge's setting: the most specific source's, a rule that names it before the one for all. With
 * `over`, every source's, each laid over the less specific ones (`lookOver`).
 */
export function edgeSetting<V>(
  keyed: Keyed<EdgeKey, V> | undefined,
  a: string,
  b: string,
  directed: boolean,
  over?: (setting: V, under: V) => V,
): V | undefined {
  return settled(
    settingsOf(keyed, (key) => namesEdge(key, a, b, directed)),
    over,
  );
}

/** A vertex's setting, as `edgeSetting` reads an edge's. */
export function vertexSetting<V>(
  keyed: Keyed<string, V> | undefined,
  id: string,
  over?: (setting: V, under: V) => V,
): V | undefined {
  return settled(
    settingsOf(keyed, (key) => key === id),
    over,
  );
}

/** A setting's rules, with those of the sources under it. */
function rulesOf<K, V>(keyed: Keyed<K, V> | undefined): (readonly [K, V])[] {
  return keyed === undefined ? [] : [...keyed.rules, ...rulesOf(keyed.under)];
}

/**
 * `labels` with `"Index"` and `"EdgeWeight"` spelled out as a rule for each of `edges`, its place
 * in that list from 1 or its weight there: for a drawer that does not hold the edges in the order
 * they are written (a tree's). With no `weights`, or an edge with none, `"EdgeWeight"` stays, and
 * labels nothing there.
 */
export function orderSpelled(
  labels: Keyed<EdgeKey, string> | undefined,
  edges: readonly EdgeKey[],
  weights?: readonly (string | null)[],
): Keyed<EdgeKey, string> | undefined {
  if (labels === undefined) return undefined;
  const { all, rules, under } = labels;
  const below = orderSpelled(under, edges, weights);
  const each = all === EDGE_INDEX ? edges.map((_, i) => String(i + 1)) : all === EDGE_WEIGHT ? weights : undefined;
  const spelled = (each ?? []).flatMap((one, i): [EdgeKey, string][] => (one == null ? [] : [[edges[i]!, one]]));
  return {
    ...(all !== undefined && spelled.length < edges.length && { all }),
    rules: [...rules, ...spelled],
    ...(below && { under: below }),
  };
}

/** A graph as the rules are held to it: its vertices, and its edges with whether each is directed. */
export interface Named {
  readonly vertices: readonly string[];
  readonly edges: readonly (readonly [string, string, boolean])[];
}

/** The `option`'s rules that name no edge of the graph, a sentence each. */
export const unmatchedEdges = (
  option: string,
  rules: readonly (readonly [EdgeKey, unknown])[],
  graph: Named,
): string[] =>
  rules
    .filter(([key]) => !graph.edges.some(([a, b, directed]) => namesEdge(key, a, b, directed)))
    .map(([key]) => `${option}: ${key[0]} -> ${key[1]} is not an edge`);

/** The rules that name no vertex or edge of the graph, a sentence each. */
export function unmatchedRules(styling: GraphStyling, graph: Named): string[] {
  const edges = (option: string, keyed: Keyed<EdgeKey, unknown> | undefined): string[] =>
    unmatchedEdges(option, rulesOf(keyed), graph);
  const vertices = (option: string, keyed: Keyed<string, unknown> | undefined): string[] =>
    rulesOf(keyed)
      .filter(([key]) => !graph.vertices.includes(key))
      .map(([key]) => `${option}: ${key} is not a vertex`);
  return [
    ...edges("EdgeStyle", styling.edgeStyle),
    ...vertices("VertexStyle", styling.vertexStyle),
    ...vertices("VertexSize", styling.vertexSize),
    ...edges("EdgeLabels", styling.edgeLabels),
  ];
}
