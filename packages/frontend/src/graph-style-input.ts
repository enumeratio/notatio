// What a graph plot's styling options say, read from each option's value as written: Wolfram's
// `EdgeStyle`, `VertexStyle`, `VertexSize` and `EdgeLabels`. A style is the directives a plot's
// `PlotStyle` reads (`directives.ts`); each option is one setting for every vertex or edge, or a
// list of rules for some of them. What a value says that is not read is a note, a sentence each,
// for the options' issues. A graph's own text says the same of itself, in the `Style` and `Labeled`
// wrapped round an edge or vertex and in `Graph`'s options (`readWritten`).

import { type GraphicsLook, lookOf } from "./directives.ts";
import { type GraphWritten, isRule, vertexOf } from "./graph-input.ts";
import {
  EDGE_INDEX,
  EDGE_NAME,
  EDGE_WEIGHT,
  GRAPH_STYLE_MEMBERS,
  type EdgeKey,
  type EdgeWeights,
  type GraphStyleOption,
  type GraphStyling,
  type Keyed,
  type OwnStyling,
} from "./graph-style.ts";
import { epsil, headOf, numOf, opsOf, strOf, symOf } from "./mathjson.ts";

type Json = Parameters<typeof epsil>[0];

/** What a value reads as, and what it says that is not read. */
export interface Reading<T> {
  readonly read?: T;
  readonly notes: readonly string[];
}

const EDGE_KEY_FORMS = "an edge is written (a -> b), DirectedEdge(a, b) or UndirectedEdge(a, b)";

const edgeKeyOf = (node: Json): EdgeKey | undefined => {
  const head = headOf(node);
  const [a, b, ...rest] = opsOf(node);
  const edge =
    isRule(node) || head === "DirectedEdge" || head === "UndirectedEdge" || head === "TwoWayRule" || head === "List";
  return edge && a !== undefined && b !== undefined && rest.length === 0 ? [vertexOf(a), vertexOf(b)] : undefined;
};

/** A list of rules; undefined for one setting, which a list of directives is. */
const rulesOf = (value: Json): Json[] | undefined => {
  const items = opsOf(value);
  return headOf(value) === "List" && items.length > 0 && items.every(isRule) ? items : undefined;
};

function keyed<K, V>(
  value: Json,
  keyOf: (node: Json) => K | undefined,
  valueOf: (node: Json) => Reading<V>,
  keyForms: string,
): Reading<Keyed<K, V>> {
  const rules = rulesOf(value);
  if (rules === undefined) {
    const one = valueOf(value);
    return { ...(one.read !== undefined && { read: { all: one.read, rules: [] } }), notes: one.notes };
  }
  const read: [K, V][] = [];
  const notes: string[] = [];
  for (const rule of rules) {
    const [left, right] = opsOf(rule);
    const key = left === undefined ? undefined : keyOf(left);
    if (key === undefined || right === undefined) {
      notes.push(`${epsil(rule)} is not read; ${keyForms}`);
      continue;
    }
    const one = valueOf(right);
    notes.push(...one.notes);
    if (one.read !== undefined) read.push([key, one.read]);
  }
  return { ...(read.length > 0 && { read: { rules: read } }), notes };
}

/** A style whose look has only the `members` a graph's drawer reads; another member is a note. */
const styleOf =
  (members: readonly (keyof GraphicsLook)[], reads: string) =>
  (value: Json): Reading<GraphicsLook> => {
    const look = lookOf(value);
    if (look === undefined) return { notes: [`${epsil(value)} is not a style; read are ${reads}`] };
    const others = Object.keys(look).some((member) => !members.includes(member as keyof GraphicsLook));
    return { read: look, notes: others ? [`of ${epsil(value)}, read are ${reads}`] : [] };
  };

const edgeStyleOf = styleOf(["color", "opacity", "thickness", "dashing"], "a color, Opacity, Thickness and Dashing");
const vertexStyleOf = styleOf(["color", "opacity", "edge", "face"], "a color, Opacity, EdgeForm and FaceForm");

const fractionOf = (node: Json): number | undefined => {
  const [p, q] = headOf(node) === "Rational" || headOf(node) === "Divide" ? opsOf(node).map(numOf) : [numOf(node), 1];
  const value = p !== undefined && q ? p / q : undefined;
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
};

/** Wolfram's size words, as fractions of the least vertex distance. Ours: Wolfram gives them no numbers. */
const SIZE_WORDS: Readonly<Record<string, number>> = { Tiny: 0.1, Small: 0.2, Medium: 0.4, Large: 0.7 };

/** A size `s`, Wolfram's own name for the same, `["Nearest", s]`, or one of its size words. */
const sizeOf = (value: Json): Reading<number> => {
  const [named, inner, ...rest] = headOf(value) === "List" ? opsOf(value) : [];
  const nearest = named !== undefined && strOf(named) === "Nearest" && inner !== undefined && rest.length === 0;
  const word = symOf(value);
  const size =
    word !== undefined && Object.hasOwn(SIZE_WORDS, word) ? SIZE_WORDS[word] : fractionOf(nearest ? inner : value);
  return size === undefined
    ? {
        notes: [
          `${epsil(value)} is not a size; read are a positive number, a fraction of the least vertex distance, and Tiny, Small, Medium and Large`,
        ],
      }
    : { read: size, notes: [] };
};

const isWord = (value: Json, word: string): boolean => symOf(value) === word;

const labelOf = (label: Json): string => strOf(label) ?? epsil(label);

/** `EdgeStyle`: a style for every edge, or `edge -> style` rules. */
export const readEdgeStyle = (value: Json): Reading<Keyed<EdgeKey, GraphicsLook>> =>
  isWord(value, "Automatic") ? { notes: [] } : keyed(value, edgeKeyOf, edgeStyleOf, EDGE_KEY_FORMS);

/** `VertexStyle`: a style for every vertex, or `vertex -> style` rules. */
export const readVertexStyle = (value: Json): Reading<Keyed<string, GraphicsLook>> =>
  isWord(value, "Automatic") ? { notes: [] } : keyed(value, vertexOf, vertexStyleOf, "a rule is vertex -> style");

/** `VertexSize`: a size for every vertex, or `vertex -> size` rules. */
export const readVertexSize = (value: Json): Reading<Keyed<string, number>> =>
  isWord(value, "Automatic") ? { notes: [] } : keyed(value, vertexOf, sizeOf, "a rule is vertex -> size");

/**
 * `EdgeLabels`: `"Name"` for each edge's own name, `"Index"` for its place in the list,
 * `"EdgeWeight"` for its weight, or `edge -> label` rules.
 */
export function readEdgeLabels(value: Json): Reading<Keyed<EdgeKey, string>> {
  if (isWord(value, "None")) return { notes: [] };
  const word = strOf(value);
  if (word === EDGE_NAME || word === EDGE_INDEX || word === EDGE_WEIGHT)
    return { read: { all: word, rules: [] }, notes: [] };
  if (rulesOf(value) === undefined)
    return {
      notes: [`${epsil(value)} is not read; read are "Name", "Index", "EdgeWeight", None and edge -> label rules`],
    };
  return keyed(value, edgeKeyOf, (label) => ({ read: labelOf(label), notes: [] }), EDGE_KEY_FORMS);
}

/**
 * `EdgeWeight`, the plot's or `Graph`'s: a weight for each of the graph's `edges`, in their order,
 * or `edge -> weight` rules for some, each weight as it is written. `Automatic` and `None` set none.
 */
export function readEdgeWeights(value: Json, edges: number): Reading<EdgeWeights> {
  if (isWord(value, "Automatic") || isWord(value, "None")) return { notes: [] };
  const rules = rulesOf(value);
  if (rules !== undefined) {
    const { read, notes } = keyed(value, edgeKeyOf, (weight) => ({ read: labelOf(weight), notes: [] }), EDGE_KEY_FORMS);
    return { ...(read !== undefined && { read: { rules: read.rules } }), notes };
  }
  const weights = headOf(value) === "List" ? opsOf(value) : undefined;
  if (weights?.some(isRule)) return { notes: ["a list is weights or edge -> weight rules, not both"] };
  return weights?.length === edges
    ? { read: { each: weights.map(labelOf) }, notes: [] }
    : { notes: [`read is a list of ${edges} weights, one for each edge in their order, or edge -> weight rules`] };
}

const READERS = {
  EdgeStyle: readEdgeStyle,
  VertexStyle: readVertexStyle,
  VertexSize: readVertexSize,
  EdgeLabels: readEdgeLabels,
} satisfies Record<GraphStyleOption, (value: Json) => Reading<unknown>>;

/** What one of the four options reads from its value. */
export const readGraphStyle = (option: GraphStyleOption, value: Json): Reading<unknown> => READERS[option](value);

/** The rules a graph's wrappers make: each wrapped edge or vertex, with what its wrapper reads as. */
function wrapped<K, V>(
  pairs: readonly (readonly [K, Json])[],
  valueOf: (node: Json) => Reading<V>,
  notes: string[],
): Keyed<K, V> | undefined {
  const rules: [K, V][] = [];
  for (const [key, value] of pairs) {
    const one = valueOf(value);
    notes.push(...one.notes);
    if (one.read !== undefined) rules.push([key, one.read]);
  }
  return rules.length > 0 ? { rules } : undefined;
}

/** `VertexLabels` as `Graph` gives it: whether the names show; undefined where it does not say. */
function vertexLabelsOf(value: Json, notes: string[]): boolean | undefined {
  if (strOf(value) === "Name" || isWord(value, "Automatic")) return true;
  if (isWord(value, "None")) return false;
  notes.push(`Graph's VertexLabels -> ${epsil(value)}: read are "Name", Automatic and None`);
  return undefined;
}

/**
 * How a graph's own text says it looks: its wrappers' rules, and what `Graph`'s options read as. An
 * option `Graph` gives twice is read from the first, as Wolfram reads it.
 */
export function readWritten(written: GraphWritten): OwnStyling & { readonly notes: readonly string[] } {
  const notes: string[] = [];
  const edgeStyle = wrapped(written.edgeStyles, edgeStyleOf, notes);
  const edgeLabels = wrapped(written.edgeLabels, (label) => ({ read: labelOf(label), notes: [] }), notes);
  const vertexStyle = wrapped(written.vertexStyles, vertexStyleOf, notes);
  const options: Record<string, unknown> = {};
  let vertexLabels: boolean | undefined;
  const seen = new Set<string>();
  for (const [name, value] of written.options) {
    if (seen.has(name)) continue;
    seen.add(name);
    if (name === "VertexLabels") {
      vertexLabels = vertexLabelsOf(value, notes);
      continue;
    }
    const option = name as GraphStyleOption;
    const { read, notes: said } = readGraphStyle(option, value);
    if (said.length > 0) notes.push(`Graph's ${name} -> ${epsil(value)}: ${said.join("; ")}`);
    if (read !== undefined) options[GRAPH_STYLE_MEMBERS[option]] = read;
  }
  return {
    wrapped: {
      ...(edgeStyle && { edgeStyle }),
      ...(vertexStyle && { vertexStyle }),
      ...(edgeLabels && { edgeLabels }),
    },
    options: options as GraphStyling,
    ...(vertexLabels !== undefined && { vertexLabels }),
    notes,
  };
}
