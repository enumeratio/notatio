import { chooseChartType } from "./chart.ts";
import {
  freeSymbols,
  inferControls,
  inferPlot,
  type InferContext,
  paramsOf,
  type PlotChoice,
} from "./infer-controls.ts";
import { COMPLEX_PART_HEADS } from "./complex-parts.ts";
import {
  CHART_HEADS,
  lineLooksOf,
  PLANE_LAYER_HEADS,
  type PlaneLayer,
  type PlaneShow,
  PLOT_HEADS,
} from "./plot-lowering.ts";
import { GRAPHICS_3D_HEADS } from "./graphics-3d-lowering.ts";
import { type MathJsonExpression } from "@cortex-js/compute-engine/epsil";
import {
  type Box,
  CONTROL_NOTATION_HEADS,
  LAYOUT_HEADS,
  LAYOUT_OPTIONS,
  makeBoxes,
  PROSE_HEADS,
  slot,
} from "@notatio/boxes";
import { optionsOf, withOptions } from "@notatio/formats";
import { flattenShow } from "./frame-json.ts";
import {
  CLUSTER_LIMIT,
  clusterTree,
  collectNodes,
  DISTANCES,
  type Distance,
  graphOf,
  isDistance,
  isOrientation,
  LINKAGES,
  type Linkage,
  namedGraph,
  namedTree,
  ORIENTATIONS,
  treeNodeOf,
  treeOfGraph,
} from "./graph.ts";
import { type GraphReading, isRule, readGraph, vertexOf } from "./graph-input.ts";
import { GRAPH_LAYOUTS } from "./graph-layout.ts";
import {
  EDGE_WEIGHTS,
  type EdgeKey,
  type EdgeWeights,
  edgeWeightsOf,
  GRAPH_STYLE_MEMBERS,
  GRAPH_STYLE_SETTINGS,
  type GraphStyleOption,
  graphStylingOf,
  labelsByWeight,
  type Named,
  orderSpelled,
  stylingUnder,
  unmatchedEdges,
  unmatchedRules,
} from "./graph-style.ts";
import { readEdgeWeights, readGraphStyle, readWritten } from "./graph-style-input.ts";
import { describeDiagnostic, parseExpression, serializeExpression } from "@notatio/formats/expression";
import { functionNamesOf } from "@notatio/formats/graphics-options";
import { FRAME_HEIGHT, figureLayerOf, VALUE_FRAMES } from "./figure-frames.ts";
import { renderBox } from "./box-render.ts";
import {
  fieldSourcesOf,
  functionOptionOf,
  levelOf,
  marginOf,
  marginPartsOf,
  piecewisePartsOf,
  predicateKindOf,
  regionMarginOf,
  solidOf,
} from "./field-margin.ts";
import { plainJson } from "./graphics-rules.ts";
import { DISCRETE_SCHEMES, GRADIENTS } from "./palettes.ts";
import { type Primitive, primitivesOf } from "./primitives.ts";
import type { ScaleName } from "./scales.ts";
import {
  clean,
  intervalAttributes,
  listedAttributes,
  locatorAttributes,
  planarAttributes,
  rangedAttributes,
  simpleAttributes,
  variable,
} from "./control-box.ts";
import { epsil, headOf, numOf, opsOf, optionAttribute, strOf, symOf, tupleOf } from "./mathjson.ts";

export { headOf, numOf, opsOf, optionAttribute, strOf, symOf, tupleOf, variable };
export { expandDictionaries } from "./latex.ts";

// A symbol and its component are the same thing seen from two ends
// (https://github.com/enumeratio/notatio/wiki/Vdom). This is the map between them: for every head that
// draws, which tag draws it and where its arguments land as attributes. It is pure --
// no DOM, no Lit -- so it can be read by the docs build to emit the Vue wrappers, by
// `<notatio-out>` to render an evaluated `Plot(…)`, and by anything else that holds an
// expression and wants a picture.
//
// The tag is the naming rule run backwards: kebab-case the symbol, put `notatio-` in
// front. A family component (`graphics-box`) draws several symbols, distinguished by an
// attribute; the family head (`Chart`) leaves that attribute unset and lets the component choose.

/**
 * What to render: a tag, its attributes, and any children (a `Manipulate` body, a
 * `Row`'s entries) -- or, for a string in a layout, a run of text.
 */
export interface Rendering {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children?: readonly Rendering[];
  readonly text?: string;
  /** A math run: the TeX the host typesets into this element (`text` is what it reads as until then). */
  readonly tex?: string;
}

/** One visual symbol: the tag it renders as, and the attributes its arguments become. */
export interface VisualSymbol {
  readonly head: string;
  readonly tag: string;
  /** Attributes fixed by the symbol itself -- a family member's `type`. */
  readonly fixed?: Readonly<Record<string, string>>;
  /** The argument-to-attribute map, over the head's POSITIONAL operands. */
  readonly attributes: (ops: readonly MathJsonExpression[]) => Record<string, string>;
  /** Operands that render as children rather than attributes (a `Manipulate` body). */
  readonly children?: (ops: readonly MathJsonExpression[]) => MathJsonExpression[];
  /**
   * The element's loose text is prose around its controls, with `$…$` islands as the only
   * expressions in it (a `DynamicModule`, a `Manipulate`); otherwise bare atoms in it are
   * argument leaves.
   */
  readonly prose?: true;
  /**
   * Where a Wolfram option lands when it is not simply the kebab-cased attribute:
   * `PlotLabel` is the plot's `label`, `AxesLabel` is two attributes. A string names
   * the attribute; a function returns the attributes.
   */
  /**
   * The element reads its options from its own expression, as written (`Show`): they stay in what
   * `attributes` is given rather than lowering to attributes, all but `Variables`, which declares
   * a scope and so must be an attribute the page's scopes can see.
   */
  readonly holdsOptions?: true;
  /** Whether the symbol draws these operands; where it does not, the head typesets as it did. */
  readonly when?: (ops: readonly MathJsonExpression[]) => boolean;
  readonly options?: Readonly<
    Record<string, string | ((value: MathJsonExpression, head?: string) => Record<string, string>)>
  >;
  /** The head reads only the `options` it names: another name is reported, not read as its kebab-cased attribute. */
  readonly closed?: true;
  /** Its element is told what the options left unread (`OPTION_ISSUES`, a line each), having no expression to read them from. */
  readonly carriesIssues?: true;
  /** For a control: the shape of what it binds, which is how `reduce` reads it statically. */
  readonly control?: ControlKind;
}

/**
 * What a control's arguments declare: a range `(min, max, step)`, a list of entries, a
 * point in a box, an interval in a range, a point on a plot, or a bare value.
 */
export type ControlKind = "ranged" | "listed" | "planar" | "interval" | "locator" | "simple";

type Json = MathJsonExpression;

/**
 * A complex literal as `[re, im]`: a number, `Complex(a, b)`, or the `a + b i` /
 * `b i` a parse leaves before the engine folds it -- or undefined.
 */
function complexOf(node: Json | undefined): [number, number] | undefined {
  if (node === undefined) return undefined;
  const n = realOf(node);
  if (n !== undefined) return [n, 0];
  // `i` (or Wolfram's `I`) is the symbol before the engine canonicalises it, `ImaginaryUnit` after.
  const sym = symOf(node);
  if (sym === "ImaginaryUnit" || sym === "i" || sym === "I") return [0, 1];
  const head = headOf(node);
  const ops = opsOf(node);
  if (head === "Complex" && ops.length === 2) {
    const re = realOf(ops[0]);
    const im = realOf(ops[1]);
    return re !== undefined && im !== undefined ? [re, im] : undefined;
  }
  if (head === "Negate" && ops.length === 1) {
    const inner = complexOf(ops[0]);
    return inner && [-inner[0], -inner[1]];
  }
  if (head === "Multiply" && ops.length === 2) {
    const [a, b] = [complexOf(ops[0]), complexOf(ops[1])];
    return a && b ? [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]] : undefined;
  }
  if (head === "Add" && ops.length >= 2) {
    const parts = ops.map(complexOf);
    if (parts.some((p) => p === undefined)) return undefined;
    return (parts as [number, number][]).reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]);
  }
  if (head === "Subtract" && ops.length === 2) {
    const [a, b] = [complexOf(ops[0]), complexOf(ops[1])];
    return a && b ? [a[0] - b[0], a[1] - b[1]] : undefined;
  }
  return undefined;
}

/**
 * A MathJSON dictionary: the literal (`{dict: {…}}`, compute-engine's own associative form), or
 * `Dictionary(KeyValuePair(key, value), …)`, which is what parsing `{"key" -> value}` leaves.
 */
const dictOf = (node: unknown): Readonly<Record<string, Json>> | undefined => {
  const dict = (node as { dict?: unknown })?.dict;
  if (dict !== null && typeof dict === "object") return dict as Record<string, Json>;
  if (headOf(node) !== "Dictionary") return undefined;
  const entries: [string, Json][] = [];
  for (const pair of opsOf(node)) {
    const [key, value] = opsOf(pair);
    const name = strOf(key) ?? symOf(key);
    if (headOf(pair) !== "KeyValuePair" || name === undefined || value === undefined) return undefined;
    entries.push([name, value]);
  }
  return Object.fromEntries(entries);
};

/**
 * A dictionary entry's value. A dictionary typed as `{"edges" -> [["a", "b"]]}` holds its lists
 * bare, without a `List` head, so a bare array there is a list of its entries.
 */
function dictValueOf(node: Json): unknown {
  return Array.isArray(node) && node[0] !== "List" && node[0] !== "Tuple"
    ? node.map((entry) => dictValueOf(entry as Json))
    : toJsonData(node);
}

/**
 * MathJSON data -- lists, tuples, dictionaries, numbers, strings -- as the plain JSON a
 * `data` attribute takes. A dictionary becomes a plain object, recursively, for a component
 * that takes a tree or a `{nodes?, edges}` shape rather than a flat/nested list
 * (`GraphPlot`'s `data`).
 */
export function toJsonData(node: Json): unknown {
  const n = numOf(node);
  if (n !== undefined) return n;
  const s = strOf(node);
  if (s !== undefined) return s;
  if (headOf(node) === "List" || headOf(node) === "Tuple") return opsOf(node).map(toJsonData);
  const dict = dictOf(node);
  if (dict !== undefined) return Object.fromEntries(Object.entries(dict).map(([k, v]) => [k, dictValueOf(v)]));
  const sym = symOf(node);
  if (sym === "True") return true;
  if (sym === "False") return false;
  return sym ?? epsil(node);
}

const json = (node: Json): string => JSON.stringify(toJsonData(node));

/**
 * A real constant as a finite number: a literal, or arithmetic over `Pi`, `ExponentialE`, `Sqrt`,
 * `Power`, `Exp` and rationals (`-Pi`, `Pi/2`, `Sqrt(2)`); else undefined (a symbol, a non-real, an overflow).
 */
function realOf(node: Json | undefined): number | undefined {
  if (node === undefined) return undefined;
  const n = numOf(node);
  if (n !== undefined) return Number.isFinite(n) ? n : undefined;
  const sym = symOf(node);
  if (sym === "Pi") return Math.PI;
  if (sym === "ExponentialE") return Math.E;
  const ops = opsOf(node).map(realOf);
  if (ops.length === 0 || ops.some((v) => v === undefined)) return undefined;
  const [a, b] = ops as number[];
  const value = ((): number | undefined => {
    switch (headOf(node)) {
      case "Negate":
        return ops.length === 1 ? -a! : undefined;
      case "Add":
        return (ops as number[]).reduce((sum, v) => sum + v, 0);
      case "Multiply":
        return (ops as number[]).reduce((product, v) => product * v, 1);
      case "Subtract":
        return ops.length === 2 ? a! - b! : undefined;
      case "Divide":
      case "Rational":
        return ops.length === 2 && b !== 0 ? a! / b! : undefined;
      case "Sqrt":
        return ops.length === 1 ? Math.sqrt(a!) : undefined;
      case "Exp":
        return ops.length === 1 ? Math.exp(a!) : undefined;
      case "Power":
        return ops.length === 2 ? a! ** b! : undefined;
      default:
        return undefined;
    }
  })();
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

/** A real number as attribute text, without the binary noise of a computed one (`Pi/2`, `0.1 + 0.2`). */
const numeral = (value: number): string => String(Number(value.toPrecision(12)));

/** A range's end as the attribute text: a constant as its plain decimal (a reader of `domain` takes `Number`), else Epsil. */
const endOf = (node: Json): string => {
  const value = realOf(node);
  return value === undefined ? epsil(node) : String(value);
};

/** A Wolfram iterator `(x, a, b)`, or `{x, a, b}` as Wolfram writes it: the variable and its range, or undefined. */
function iterator(node: Json | undefined): { variable?: string; range?: string } {
  const parts = tupleOf(node) ?? (headOf(node) === "Set" ? opsOf(node) : undefined);
  if (parts === undefined) return {};
  const [first, lo, hi] = parts;
  const variable = symOf(first);
  const range = lo !== undefined && hi !== undefined ? `${endOf(lo)},${endOf(hi)}` : undefined;
  return { variable, range };
}

/**
 * A complex iterator `(z, c0, c1)` or `{z, c0, c1}`: its variable and, when the corners are numbers
 * that span a real rectangle (`re0 < re1` and `im0 < im1`), that rectangle as `[re0, re1, im0, im1]`.
 * Corners that are not (reversed, equal, symbolic) give no rectangle, and the view keeps its default.
 */
function complexIterator(node: Json | undefined): { variable?: string; rect?: [number, number, number, number] } {
  const parts = tupleOf(node) ?? (headOf(node) === "Set" ? opsOf(node) : undefined);
  const variable = parts === undefined ? symOf(node) : symOf(parts[0]);
  const lo = complexOf(parts?.[1]);
  const hi = complexOf(parts?.[2]);
  const spans = lo !== undefined && hi !== undefined && lo[0] < hi[0] && lo[1] < hi[1];
  return { variable, ...(spans && { rect: [lo[0], hi[0], lo[1], hi[1]] as [number, number, number, number] }) };
}

/** Attributes for a function of one variable over an iterator. */
function oneVariable(
  ops: readonly Json[],
  names: { value: string; variable: string; range: string },
): Record<string, string> {
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) out[names.value] = epsil(ops[0]);
  const { variable, range } = iterator(ops[1]);
  if (variable) out[names.variable] = variable;
  if (range) out[names.range] = range;
  return out;
}

/** The most integers a `DiscretePlot` samples (a plot samples at most as many points). */
const DISCRETE_MAX = 1000;

/**
 * `DiscretePlot(f, (n, hi))`, `(n, lo, hi)` or `(n, lo, hi, step)`: `f` sampled at the integers of the
 * iterator (from 1 when `lo` is left out) and drawn as stems, so it is a `Plot` sampled at those points
 * (`samples`, `mode`, `fill`). A literal list is a chart of its values (`data`).
 */
function discreteAttributes(ops: readonly Json[]): Record<string, string> {
  if (headOf(ops[0]) === "List") return { type: "discrete", data: json(ops[0]) };
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) out["value"] = epsil(ops[0]);
  const parts = tupleOf(ops[1]) ?? (headOf(ops[1]) === "Set" ? opsOf(ops[1]) : undefined);
  const variable = symOf(parts?.[0]);
  if (variable) out["var"] = variable;
  if (parts === undefined) return out;
  const [lo, hi, step] =
    parts.length === 2
      ? [1, realOf(parts[1]), 1]
      : [realOf(parts[1]), realOf(parts[2]), parts[3] === undefined ? 1 : realOf(parts[3])];
  if (lo === undefined || hi === undefined || step === undefined || !(step > 0) || hi < lo) return out;
  const count = Math.min(DISCRETE_MAX, Math.floor((hi - lo) / step + 1e-9) + 1);
  return {
    ...out,
    domain: `${lo},${lo + step * (count - 1)}`,
    "ticks-x": "integers",
    samples: String(Math.max(2, count)),
    mode: "points",
    adaptive: "false",
    fill: "true",
  };
}

/** Attributes for a function of two variables over two iterators. */
function twoVariables(
  ops: readonly Json[],
  names: { value: string; x: string; y: string; xrange: string; yrange: string },
): Record<string, string> {
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) out[names.value] = epsil(ops[0]);
  const x = iterator(ops[1]);
  const y = iterator(ops[2]);
  if (x.variable) out[names.x] = x.variable;
  if (x.range) out[names.xrange] = x.range;
  if (y.variable) out[names.y] = y.variable;
  if (y.range) out[names.yrange] = y.range;
  return out;
}

const dataOnly = (ops: readonly Json[]): Record<string, string> => (ops[0] === undefined ? {} : { data: json(ops[0]) });

/** A data plot or chart: `<graphics-box>` with the member's `type` fixed. */
const chart = (head: string, type: string, options?: VisualSymbol["options"]): VisualSymbol => ({
  head,
  tag: "graphics-box",
  fixed: { type },
  attributes: dataOnly,
  ...(options && { options }),
});

/** A chart that reads only its declared options (`closed`). */
const declaredOnly = (symbol: VisualSymbol): VisualSymbol => ({ ...symbol, closed: true });

/** The names every chart takes: the category labels and the title. */
const CHART_NAMES = { ChartLabels: "labels", PlotLabel: "label" } satisfies VisualSymbol["options"];

/** Whether a `BoxWhiskerChart`'s second argument asks for `"Outliers"`: alone, or in a list of specs. */
const hasOutliers = (spec: Json | undefined): boolean =>
  spec !== undefined &&
  (strOf(spec) === "Outliers" || (entriesOf(spec)?.some((e) => strOf(e) === "Outliers") ?? false));

/** A graph or tree plot: its structure in `data`, drawn as a diagram by `<graphics-box>`. */
const graph = (head: string, layout: string): VisualSymbol => ({
  head,
  tag: "graphics-box",
  fixed: { layout },
  attributes: dataOnly,
  options: { PlotLabel: "label" },
});

/** The setting that names how a `Dendrogram`'s data is clustered. */
const LINKAGE = "linkage";

/**
 * What a `Dendrogram`'s arguments after its data say: the first is its orientation, the side its
 * root sits on (`Top`, the default, sets nothing); one that is no side, and any after it, is said.
 */
function orientationOf(trailing: readonly Json[]): { settings: Record<string, string>; said: string[] } {
  const [first, ...rest] = trailing;
  const side = first === undefined ? "Top" : symOf(first);
  const said = isOrientation(side)
    ? []
    : [
        `${epsil(first!)} is not an orientation; give ${ORIENTATIONS.slice(0, -1).join(", ")} or ${ORIENTATIONS.at(-1)}`,
      ];
  if (rest.length > 0) said.push(`${rest.map((op) => epsil(op)).join(", ")}: not read`);
  return { settings: isOrientation(side) && side !== "Top" ? { orientation: side } : {}, said };
}

/** The linkages whose merges can fall below the merges under them, which a dendrogram cannot draw. */
const INVERTING_LINKAGES = ["Centroid", "Median"];

/** `ClusterDissimilarityFunction -> ` a linkage's name, one of `LINKAGES`; `Automatic` is `"Single"`. */
const clusterDissimilarity = (value: Json): Record<string, string> => {
  if (symOf(value) === "Automatic") return {};
  const name = strOf(value);
  if ((LINKAGES as readonly (string | undefined)[]).includes(name)) return { [LINKAGE]: name! };
  const read = `read are ${LINKAGES.map((l) => `"${l}"`).join(", ")}`;
  return unread(
    "ClusterDissimilarityFunction",
    value,
    INVERTING_LINKAGES.includes(name ?? "")
      ? `a merge can come out lower than the merges under it, which is not drawn; ${read}`
      : read,
  );
};

/** The setting that names the distance between a `Dendrogram`'s elements. */
const DISTANCE = "distance";

/** `DistanceFunction -> ` a distance's name, one of `DISTANCES`; `Automatic` is `EuclideanDistance`. */
const distanceFunction = (value: Json): Record<string, string> => {
  const name = symOf(value);
  if (name === "Automatic") return {};
  return isDistance(name)
    ? { [DISTANCE]: name }
    : unread("DistanceFunction", value, `read are ${Object.keys(DISTANCES).join(", ")}`);
};

/** The setting that draws a graph's vertex names. */
const VERTEX_LABELS = "vertex-labels";

/** `VertexLabels -> "Name"` or `Automatic` draws the names; `None`, the default, leaves them out. */
const vertexLabels = (value: Json): Record<string, string> => {
  if (strOf(value) === "Name" || symOf(value) === "Automatic") return { [VERTEX_LABELS]: "true" };
  return symOf(value) === "None" ? {} : unread("VertexLabels", value, 'read are "Name", Automatic and None');
};

/** `name -> True` as the `directed` attribute, `False` as none. */
const directedOption =
  (name: string) =>
  (value: Json): Record<string, string> => {
    if (symOf(value) === "True" || strOf(value)?.toLowerCase() === "true") return { directed: "True" };
    return isOff(value) ? {} : unread(name, value, "read are True and False");
  };

/** The setting that carries `"RootVertex"`: a vertex's name. */
const ROOT_VERTEX = "root-vertex";

/** The vertex a layout's sub-options root it at: the `v` of a lone `"RootVertex" -> v`. */
const rootVertexOf = (subOptions: readonly Json[]): string | undefined => {
  const [key, vertex, ...rest] = subOptions.length === 1 && isRule(subOptions[0]) ? opsOf(subOptions[0]!) : [];
  const named = key !== undefined && (strOf(key) ?? symOf(key)) === "RootVertex";
  return named && vertex !== undefined && rest.length === 0 ? vertexOf(vertex) : undefined;
};

/**
 * `GraphLayout -> "LayeredEmbedding"`: where the vertices go; `Automatic` layers a tree and puts
 * any other graph on a circle. `["LayeredEmbedding", "RootVertex" -> v]` hangs the layers from `v`.
 */
const graphLayout = (value: Json): Record<string, string> => {
  if (symOf(value) === "Automatic") return {};
  const [named, ...subOptions] = headOf(value) === "List" ? opsOf(value) : [value];
  const layout = Object.entries(GRAPH_LAYOUTS).find(([name]) => named !== undefined && name === strOf(named))?.[1];
  if (layout === undefined)
    return unread(
      "GraphLayout",
      value,
      `read are Automatic, ${Object.keys(GRAPH_LAYOUTS)
        .map((n) => `"${n}"`)
        .join(", ")}`,
    );
  if (subOptions.length === 0) return { "graph-layout": layout };
  const root = layout === "layered" ? rootVertexOf(subOptions) : undefined;
  return root === undefined
    ? {
        "graph-layout": layout,
        ...unread("GraphLayout", value, 'the sub-option read is "RootVertex" -> v, of "LayeredEmbedding"'),
      }
    : { "graph-layout": layout, [ROOT_VERTEX]: root };
};

/** `TreeGraph`'s `GraphLayout`: a tree is drawn layered, so what is read is its root. */
const treeLayout = (value: Json): Record<string, string> => {
  const { "graph-layout": layout, ...read } = graphLayout(value);
  return layout === undefined || layout === "layered"
    ? read
    : unread("GraphLayout", value, 'a tree is drawn as "LayeredEmbedding"');
};

/**
 * `EdgeStyle`, `VertexStyle`, `VertexSize` or `EdgeLabels`: what its value reads as, for the
 * drawer, where any of it is read; what is not is an issue.
 */
const graphStyle =
  (option: GraphStyleOption) =>
  (value: Json): Record<string, string> => {
    const { read, notes } = readGraphStyle(option, plainJson(value as never) as Json);
    return {
      ...(read !== undefined && { [GRAPH_STYLE_SETTINGS[option]]: JSON.stringify(read) }),
      ...(notes.length > 0 && unread(option, value, notes.join("; "))),
    };
  };

/** How a graph's vertices and edges look, for every head that draws one. */
const GRAPH_STYLE_OPTIONS = {
  EdgeStyle: graphStyle("EdgeStyle"),
  VertexStyle: graphStyle("VertexStyle"),
  VertexSize: graphStyle("VertexSize"),
  EdgeLabels: graphStyle("EdgeLabels"),
  // Read against the graph's edges, once they are (`withEdgeWeights`).
  EdgeWeight: (): Record<string, string> => ({}),
} satisfies VisualSymbol["options"];

/** The styling rules that name no vertex or edge of `graph`, said: such a rule styles nothing. */
const strayRules = (settings: Readonly<Record<string, string>>, graph: Named | undefined): string[] =>
  graph === undefined ? [] : unmatchedRules(graphStylingOf(settings), graph);

/**
 * A graph plot's lowered options with what the graph's own text says of its look (its wrappers and
 * `Graph`'s options) under them, and what of that text is not read.
 */
function withOwnStyling(
  lowered: Readonly<Record<string, string>>,
  options: Readonly<Record<string, Json>>,
  written: GraphReading["written"],
): { settings: Record<string, string>; said: readonly string[] } {
  if (written === undefined) return { settings: { ...lowered }, said: [] };
  const own = readWritten(written);
  const styling = stylingUnder(graphStylingOf(lowered), (option) => options[option] !== undefined, own);
  const settings: Record<string, string> = { ...lowered };
  for (const [option, member] of Object.entries(GRAPH_STYLE_MEMBERS) as [GraphStyleOption, keyof typeof styling][]) {
    if (styling[member] === undefined) delete settings[GRAPH_STYLE_SETTINGS[option]];
    else settings[GRAPH_STYLE_SETTINGS[option]] = JSON.stringify(styling[member]);
  }
  if (options["VertexLabels"] === undefined && own.vertexLabels) settings[VERTEX_LABELS] = "true";
  return { settings, said: own.notes };
}

/**
 * The weights of `graph`'s edges put among `settings` where `EdgeLabels -> "EdgeWeight"` labels with
 * them: the plot's `EdgeWeight` over the `Graph`'s, an edge taking the first that gives it one. A
 * plot's that sets none stands in place of the `Graph`'s, as its other options do. Said are a value
 * that is not read, a rule that names no edge, and such labels left with no weights to show.
 */
function withEdgeWeights(
  settings: Record<string, string>,
  options: Readonly<Record<string, Json>>,
  written: GraphReading["written"],
  graph: Named | undefined,
): string[] {
  if (graph === undefined) return [];
  const said: string[] = [];
  const read = (value: Json | undefined, whose: string): EdgeWeights | undefined => {
    if (value === undefined) return undefined;
    const weights = readEdgeWeights(plainJson(value as never) as Json, graph.edges.length);
    if (weights.notes.length > 0) said.push(`${whose}EdgeWeight -> ${epsil(value)}: ${weights.notes.join("; ")}`);
    if (weights.read && "rules" in weights.read) said.push(...unmatchedEdges("EdgeWeight", weights.read.rules, graph));
    return weights.read;
  };
  const plot = read(options["EdgeWeight"], "");
  const own = read(written?.edgeWeight, "Graph's ");
  const given = options["EdgeWeight"] !== undefined;
  const sources = [plot, given && plot === undefined ? undefined : own].filter((source) => source !== undefined);
  if (!labelsByWeight(graphStylingOf(settings).edgeLabels)) return said;
  if (sources.length === 0)
    return [
      ...said,
      `EdgeLabels -> "EdgeWeight": the ${given ? "plot's EdgeWeight gives no weights" : "graph gives no EdgeWeight"}, so its edges have no labels`,
    ];
  settings[EDGE_WEIGHTS] = JSON.stringify(edgeWeightsOf(sources, graph.edges));
  return said;
}

/**
 * A tree's `"Index"` and `"EdgeWeight"` labels as a rule for each of `edges`: the nested tree does
 * not keep the order its edges are written in, which they label by.
 */
function spellLabels(settings: Record<string, string>, edges: readonly EdgeKey[] | undefined): void {
  const { edgeLabels, edgeWeights } = graphStylingOf(settings);
  const labels = edges && orderSpelled(edgeLabels, edges, edgeWeights);
  if (labels) settings[GRAPH_STYLE_SETTINGS.EdgeLabels] = JSON.stringify(labels);
  delete settings[EDGE_WEIGHTS];
}

/** `GraphPlot` and `LayeredGraphPlot`: graphs, which take only the options they declare. */
const GRAPH_HEADS: readonly string[] = ["GraphPlot", "LayeredGraphPlot"];
const graphPlot = (head: string, layout: string, options: VisualSymbol["options"]): VisualSymbol => ({
  ...declaredOnly(graph(head, layout)),
  options: {
    PlotLabel: "label",
    Caption: "caption",
    VertexLabels: vertexLabels,
    ...GRAPH_STYLE_OPTIONS,
    ...options,
  },
});

/** Whether an option value says no: `False`, or the text `"false"` a story writes. */
const isOff = (value: Json): boolean => symOf(value) === "False" || strOf(value)?.toLowerCase() === "false";

/** `ColorFunction -> "set1"`: the discrete scheme whose first colors mark a figure's categories. */
const discreteScheme = (value: Json): Record<string, string> => {
  const name = strOf(value) ?? symOf(value);
  return name === undefined ? {} : { discrete: name.toLowerCase() };
};

/**
 * `ChartStyle -> "Dark2"`: the discrete scheme whose colors the chart's elements take in turn, one of our own
 * (`DISCRETE_SCHEMES`, any case). A color or a list of them is not read.
 */
const chartStyle = (value: Json): Record<string, string> => {
  if (symOf(value) === "Automatic") return {};
  const name = strOf(value)?.toLowerCase();
  return DISCRETE_SCHEMES.some((s) => s.name === name)
    ? { discrete: name! }
    : unread(
        "ChartStyle",
        value,
        `read are Automatic and a scheme's name: ${DISCRETE_SCHEMES.map((s) => s.name).join(", ")}`,
      );
};

/** `name` -> `_name` throughout, so a Manipulate body reads its parameters as slots. */
export function slotted(node: Json, names: ReadonlySet<string>): Json {
  const sym = symOf(node);
  if (sym !== undefined && names.has(sym)) {
    return typeof node === "string" ? `_${sym}` : ({ ...(node as object), sym: `_${sym}` } as Json);
  }
  if (Array.isArray(node)) return node.map((n) => slotted(n as Json, names)) as unknown as Json;
  const fn = (node as { fn?: unknown[] })?.fn;
  if (Array.isArray(fn)) {
    return { ...(node as object), fn: fn.map((n) => slotted(n as Json, names)) } as Json;
  }
  return node;
}

/** `(a, 0, 5)` / `(a, 0, 5, 0.5)` / `((a, 2), 0, 5)` as one `params` tuple, `{a, 0, 5}`. */
function controlOf(node: Json): string | undefined {
  const parts = tupleOf(node)?.map((p) => {
    const inner = tupleOf(p);
    return inner === undefined ? epsil(p) : `{${inner.map(epsil).join(", ")}}`;
  });
  return parts !== undefined && parts.length >= 2 ? `{${parts.join(", ")}}` : undefined;
}

/**
 * A Manipulate's controls: each tuple operand as written, a bare symbol (`a`) inferred, and --
 * with no operands at all -- one inferred for every free symbol of the body. Inference here
 * has no engine, so it knows only the symbol: a real slider, unless the tuple says more.
 * `inferred` marks those guesses, for the component to refine once it has an engine.
 */
function manipulateControls(ops: readonly Json[]): { name: string; params: string; inferred?: true }[] {
  const body = ops[0];
  if (body === undefined) return [];
  const inferred = (names?: string[]): { name: string; params: string; inferred: true }[] =>
    inferControls(body, { names }).flatMap((spec) => {
      const params = paramsOf(spec);
      return params === undefined ? [] : [{ name: spec.name, params, inferred: true as const }];
    });
  if (ops.length === 1) return inferred();
  return ops.slice(1).flatMap((op) => {
    const params = controlOf(op);
    const name = controlName(op);
    if (params !== undefined && name !== undefined) return [{ name, params }];
    const bare = symOf(op);
    return bare === undefined ? [] : inferred([bare]);
  });
}

/** The axis letters a bare Manipulate body is plotted over; every other free symbol is a control. */
const AXIS_NAMES: readonly string[] = ["x", "y", "z"];
/** Half-width of the range a Manipulate's inferred plot covers. */
const PLOT_BOUND = 5;
/** The integers a Manipulate's inferred discrete plot covers: `0..DISCRETE_BOUND`. */
const DISCRETE_BOUND = 20;

type ManipulateControl = ReturnType<typeof manipulateControls>[number];

/** `choice` as the plot call it names, over `PLOT_BOUND` (a portrait takes its own extent). */
function plotCall(body: Json, choice: PlotChoice): Json | undefined {
  const [x, y] = choice.variables;
  const axis = (v: string): Json => ["Tuple", v, -PLOT_BOUND, PLOT_BOUND] as unknown as Json;
  switch (choice.head) {
    case "Plot":
      return ["Plot", body, axis(x!)] as unknown as Json;
    case "Plot3D":
    case "ContourPlot":
    case "DensityPlot":
      return [choice.head, body, axis(x!), axis(y!)] as unknown as Json;
    case "ComplexPlot":
      return ["ComplexPlot", body, x] as unknown as Json;
    case "DiscretePlot":
      // `DiscretePlot` draws only a literal list, so the samples are `Plot`'s, at the integers
      // and as points: the same dots a `ListPlot` of a `Table` would give, with the slots live.
      return withOptions("Plot", [body, ["Tuple", x, 0, DISCRETE_BOUND] as unknown as Json], {
        PlotPoints: DISCRETE_BOUND + 1,
        Mode: { str: "points" },
      } as unknown as Record<string, Json>);
    default:
      return undefined;
  }
}

/**
 * A Manipulate's body and controls. A bare expression (one that would only read out as a
 * value) with no controls written, whose plot variable is unambiguous, is drawn as
 * `inferPlot`'s choice: the axis letters (`x`, `y`, `z`) are the axes and every other
 * symbol is a control, if any is. Else the body and controls are as written -- in
 * particular with controls written, as Wolfram reads them.
 */
function manipulateParts(ops: readonly Json[]): {
  body: Json | undefined;
  controls: ManipulateControl[];
  /** Set when `body` is an inferred plot: what it was drawn from, for choosing again with an engine. */
  inferred?: { readonly body: Json; readonly axes: readonly string[] };
} {
  const body = ops[0];
  const controls = manipulateControls(ops);
  if (body === undefined || render(body, true)?.tag !== "dynamic-box") return { body, controls };
  // Written controls keep Wolfram's reading: the body reads out as a value.
  if (ops.length > 1) return { body, controls };
  const free = freeSymbols(body);
  const axes = AXIS_NAMES.filter((a) => free.includes(a));
  const rest = free.filter((n) => !axes.includes(n));
  if (rest.length === 0) return { body, controls };
  const named = inferControls(body, { names: rest }).flatMap((spec) => {
    const params = paramsOf(spec);
    return params === undefined ? [] : [{ name: spec.name, params, inferred: true as const }];
  });
  const choice = inferPlot(body, { names: axes, letterConventions: true });
  const plot = choice === undefined ? undefined : plotCall(body, choice);
  return plot === undefined ? { body, controls } : { body: plot, controls: named, inferred: { body, axes } };
}

/**
 * The plot a Manipulate's body is drawn as once an engine says what its axes are, when that is
 * not the plot the lowering chose without one (an `x` declared complex is a portrait, an integer
 * is discrete); undefined when it is the same. `source` is the body as Epsil, `axes` the symbols
 * it is drawn over and `controls` the names its other symbols were given.
 */
export function replotWithEngine(
  source: string,
  axes: readonly string[],
  controls: ReadonlySet<string>,
  engine: InferContext["engine"],
): Rendering | undefined {
  const { json, errors } = parseExpression(source);
  if (errors.length > 0) return undefined;
  const body = plainJson(json as never) as Json;
  const first = inferPlot(body, { names: axes, letterConventions: true });
  const typed = inferPlot(body, { names: axes, letterConventions: true, engine });
  if (typed === undefined || typed.head === first?.head) return undefined;
  const plot = plotCall(body, typed);
  return plot === undefined ? undefined : renderingOf(slotted(plot, controls), true);
}

/** The parameter a control tuple binds. */
function controlName(node: Json): string | undefined {
  const first = tupleOf(node)?.[0];
  const inner = tupleOf(first);
  return symOf(inner === undefined ? first : inner[0]);
}

/** One of our gradients by its name (any case), from a string; Wolfram's other schemes have no counterpart here. */
const gradientNamed = (node: Json): string | undefined => {
  const wanted = strOf(node)?.toLowerCase();
  return GRADIENTS.find((g) => g.name === wanted)?.name;
};

/** A gradient `ColorFunction` chose, and what is placed on it (`ColorData(spec, over)`; none for the head's own argument). */
interface ColorChoice {
  readonly gradient: string;
  readonly reverse: boolean;
  readonly over?: Json;
}

/**
 * `ColorFunction -> "Viridis"` and `ColorData("Viridis")`: the gradient the color of a continuous value is
 * drawn from, as the component's `gradient`. The spec may be a list with `"Reverse"`, Wolfram's spelling of
 * the gradient run backwards (`ColorData(["Viridis", "Reverse"])`), and `ColorData(spec, t)` places the number
 * `t` on it. Only a name that is one of our own gradients (`GRADIENTS`, any case) lowers; a string is a
 * gradient's name and nothing else. Undefined for anything that is not one.
 */
const colorChoiceOf = (value: Json): ColorChoice | undefined => {
  if (headOf(value) !== "ColorData") {
    const gradient = gradientNamed(value);
    return gradient === undefined ? undefined : { gradient, reverse: false };
  }
  const [spec, over] = opsOf(value);
  const parts = headOf(spec) === "List" ? opsOf(spec) : [spec];
  const gradient = gradientNamed(parts[0]);
  if (gradient === undefined || parts.slice(1).some((p) => strOf(p) !== "Reverse")) return undefined;
  return { gradient, reverse: parts.length > 1, ...(over !== undefined && { over }) };
};

/** The attributes a gradient choice is: its name, and `reverse` when it runs backwards. */
const gradientAttributes = ({ gradient, reverse }: ColorChoice): Record<string, string> => ({
  gradient,
  ...(reverse && { reverse: "true" }),
});

/** The option an unread value leaves: nothing in the settings, and a sentence for `optionIssuesOf`. */
const unread = (name: string, value: Json, why: string): Record<string, string> => ({
  [OPTION_ISSUES]: `${name} -> ${epsil(value)}: ${why}`,
});

/** A gradient name this value is not: `ColorFunction -> "Rainbow"` is said, not drawn as another gradient. */
const noGradient = (value: Json, option = "ColorFunction"): Record<string, string> =>
  unread(option, value, `no gradient of that name; the names are ${GRADIENTS.map((g) => g.name).join(", ")}`);

/** What a head with no function-valued `ColorFunction` reads: a gradient's name, `Automatic` or `None`. */
const colorFunction = (value: Json): Record<string, string> => {
  const choice = colorChoiceOf(value);
  if (choice !== undefined && choice.over === undefined) return gradientAttributes(choice);
  if (typeof strOf(value) === "string") return noGradient(value);
  const word = symOf(value);
  return word === "Automatic" || word === "None"
    ? {}
    : unread("ColorFunction", value, 'read are a gradient\'s name, ColorData(name) and ColorData([name, "Reverse"])');
};

/**
 * `Plot`'s `ColorFunction`: `x` / `y` colors the curve by that coordinate (`color-by`), a gradient name
 * colors it by x -- Wolfram's own default -- along that gradient, and `ColorData(spec, y)` places a
 * coordinate on the gradient `spec` names.
 */
const plotColorFunction = (value: Json): Record<string, string> => {
  const axis = symOf(value);
  if (axis === "x" || axis === "y") return { "color-by": axis };
  const choice = colorChoiceOf(value);
  const over = choice?.over === undefined ? "x" : symOf(choice.over);
  if (choice !== undefined && (over === "x" || over === "y"))
    return { "color-by": over, ...gradientAttributes(choice) };
  return typeof strOf(value) === "string"
    ? noGradient(value)
    : unread("ColorFunction", value, "read are x, y, a gradient's name and ColorData(name, x or y)");
};

/**
 * `FrameLabel -> (x, y)`: the captions of a framed plot's bottom and left sides, or one label for the bottom;
 * `None` leaves a side uncaptioned. A label per side of four (`((left, right), (bottom, top))`) is said, not read.
 * `name` is the option the reader stands for (`AxesLabel` reads the same forms).
 */
const sideLabels =
  (name: string) =>
  (value: Json): Record<string, string> => {
    if (headOf(value) === "Set") return {};
    const sides = entriesOf(value) ?? [value];
    if (sides.length > 2 || sides.some((side) => entriesOf(side) !== undefined))
      return unread(name, value, "read are one label for x, or (x, y), None for an axis with no label");
    const text = (node: Json | undefined): string | undefined =>
      node === undefined || symOf(node) === "None" ? undefined : (strOf(node) ?? epsil(node));
    const [xl, yl] = [text(sides[0]), text(sides[1])];
    return { ...(xl !== undefined && { "x-label": xl }), ...(yl !== undefined && { "y-label": yl }) };
  };

const frameLabel = sideLabels("FrameLabel");

/** A `RegionFunction` no margin is read from: said, not drawn. */
const unreadRegion = (value: Json): Record<string, string> =>
  unread(
    "RegionFunction",
    value,
    "read are comparisons joined by And, Or and Not, or a Function of one, its parameters after its body: Function(y > 0, x, y)",
  );

/**
 * `RegionFunction -> pred`: the plot is drawn only where the predicate holds. It lowers to the
 * predicate's margin (`field-margin.ts`), and for a `Function` the parameters that stand for the
 * plot's variables; a predicate with no margin declines the plot.
 */
const regionFunction = (value: Json, head = "ContourPlot"): Record<string, string> => {
  const region = regionMarginOf(head, plainJson(value as never));
  // A third parameter is the field's value, which a region is not sampled over.
  if (region === undefined || region.params.length > 2) return { ...unreadRegion(value), declined: "RegionFunction" };
  return {
    "region-function": epsil(region.margin as Json),
    ...(region.params.length > 0 && { "region-function-vars": region.params.join(",") }),
  };
};

/**
 * A portrait's `RegionFunction -> pred`: drawn only where the predicate of the point and the value holds
 * (`complex-region.ts`). An expression over the plot's variable and `f`, or a `Function` of the two; a
 * predicate with no margin is reported, and the portrait drawn whole. `ComplexPlot3D`'s is the same two.
 */
const complexRegionFunction = (value: Json): Record<string, string> => {
  const region = regionMarginOf("ComplexPlot", plainJson(value as never));
  if (region === undefined) return unreadRegion(value);
  return {
    "region-function": epsil(region.margin as Json),
    ...(region.params.length > 0 && { "region-function-vars": region.params.join(",") }),
  };
};

/** `ComplexContourPlot`'s: the portrait's predicate, and as `ContourPlot`'s, one with no margin declines the plot. */
const complexContourRegionFunction = (value: Json): Record<string, string> => {
  const read = complexRegionFunction(value);
  return "region-function" in read ? read : { ...read, declined: "RegionFunction" };
};

/** `AxesLabel -> [x, y]`, or one label for the x axis: read as `FrameLabel` is. */
const axesLabel = sideLabels("AxesLabel");

/**
 * A field plot's chrome, Wolfram's two switches: `Frame` (on unless `False` or `None`) is the box with the range at
 * its corners, and `Axes` (off unless `True`) the two lines through the origin, drawn where the frame is not.
 * A string is no switch here: `Axes -> "false"` is said, and names `Frame -> False`.
 */
const FIELD_NAMES = {
  Frame: (value: Json): Record<string, string> => {
    const word = symOf(value);
    if (word === "True" || word === "Automatic") return {};
    return word === "False" || word === "None"
      ? { frame: "false" }
      : unread("Frame", value, "read are True and False, one for all four sides");
  },
  Axes: (value: Json): Record<string, string> => {
    if (strOf(value) !== undefined)
      return unread("Axes", value, "a string is not read; Frame -> False leaves the frame out");
    const word = symOf(value);
    if (word === "True") return { axes: "true" };
    return word === "False" || word === "None"
      ? {}
      : unread("Axes", value, "read are True and False, one for both axes");
  },
} satisfies VisualSymbol["options"];

/** The 2-D field heads, which read `FIELD_NAMES`. */
const FIELD_HEADS: readonly string[] = [
  "ContourPlot",
  "DensityPlot",
  "RegionPlot",
  "ComplexContourPlot",
  "ListContourPlot",
  "ListDensityPlot",
  "VectorPlot",
  "StreamPlot",
  "ListVectorPlot",
  "ListStreamPlot",
];

/**
 * A field plot's settings with what its two switches leave unread taken out and said: the captions `FrameLabel`
 * gives where `Frame -> False` leaves no frame to caption, and `Axes -> True` where the frame is drawn.
 */
function withFrameIssues(
  settings: Record<string, string>,
  options: Readonly<Record<string, Json>>,
): Record<string, string> {
  const { "x-label": xLabel, "y-label": yLabel, axes, ...rest } = settings;
  const framed = settings["frame"] !== "false";
  const said: string[] = [];
  const captioned = xLabel !== undefined || yLabel !== undefined;
  if (!framed && captioned && options["FrameLabel"] !== undefined)
    said.push(unread("FrameLabel", options["FrameLabel"], "Frame -> False leaves no frame to caption")[OPTION_ISSUES]!);
  if (framed && axes === "true" && options["Axes"] !== undefined)
    said.push(
      unread("Axes", options["Axes"], "axes are drawn where Frame -> False leaves the frame out")[OPTION_ISSUES]!,
    );
  if (said.length === 0) return settings;
  return {
    ...rest,
    ...(framed && xLabel !== undefined && { "x-label": xLabel }),
    ...(framed && yLabel !== undefined && { "y-label": yLabel }),
    ...(!framed && axes !== undefined && { axes }),
    [OPTION_ISSUES]: [rest[OPTION_ISSUES], ...said].filter(Boolean).join("\n"),
  };
}

/** The 2-D vector plots' options: the axis captions, and the gradient their values are drawn from. */
const VECTOR_OPTIONS = {
  ...FIELD_NAMES,
  FrameLabel: frameLabel,
  PlotLabel: "label",
  ColorFunction: colorFunction,
};

/** Whether a `PlotLegends` value asks for no legend: `None`, as Wolfram writes it, or `False`. */
const noLegend = (value: Json): boolean => isOff(value) || (strOf(value) ?? symOf(value)) === "None";

/** `PlotLegends` as the on-or-off `attribute`: `None` and `False` say `false`, any other value `true`. */
const legendSwitch =
  (attribute: string) =>
  (value: Json): Record<string, string> => ({ [attribute]: noLegend(value) ? "false" : "true" });

/** `PlotLegends -> Automatic` (or `True`) on a plot colored by value: a color bar beside it. */
const BAR_LEGEND = { PlotLegends: legendSwitch("legend") };

/** A count of grid points an option gives: a whole number from 2. */
const gridCount = (node: Json | undefined): string | undefined => {
  const n = node === undefined ? undefined : realOf(node);
  return n !== undefined && Number.isInteger(n) && n >= 2 ? String(n) : undefined;
};

const usesBareNorm = (node: Json): boolean => symOf(node) === "Norm" || opsOf(node).some(usesBareNorm);

/**
 * `VectorColorFunction` and `StreamColorFunction`: `None` draws a field in one color; `Automatic` is the default
 * (magnitude on the gradient); otherwise a gradient's name, or a function of `(x, y, vx, vy, norm)`.
 */
const fieldColorFunction =
  (option: string) =>
  (value: Json): Record<string, string> => {
    const word = symOf(value);
    if (word === "None") return { "vector-color": "false" };
    if (word === "Automatic") return {};
    if (usesBareNorm(value))
      return unread(option, value, "norm reads as Norm; take the length as a Function's fifth argument");
    return surfaceColorFunction(value, "VectorPlot", option);
  };

/** What `VectorPlot` and `ListVectorPlot` read besides: how their arrows are scaled and how many there are. */
const ARROW_OPTIONS = {
  ...VECTOR_OPTIONS,
  ...BAR_LEGEND,
  VectorColorFunction: fieldColorFunction("VectorColorFunction"),
  VectorColorFunctionScaling: (value: Json): Record<string, string> => colorScalingOption(value),
  // `None` (the default) is one length for every arrow; `Automatic` scales with magnitude up to a cap.
  VectorScaling: (value: Json): Record<string, string> => {
    const word = strOf(value) ?? symOf(value);
    if (word === "None") return {};
    if (word === "Automatic") return { scaling: "auto" };
    if (word === "Linear") return { scaling: "linear" };
    return unread("VectorScaling", value, 'not None, Automatic or "Linear"');
  },
  VectorPoints: (value: Json): Record<string, string> => {
    const one = gridCount(value);
    if (one !== undefined) return { n: one };
    const pair = entriesOf(value)?.map(gridCount);
    return pair?.length === 2 && pair.every((c) => c !== undefined)
      ? { points: pair.join(",") }
      : unread("VectorPoints", value, "not a count from 2, or a pair of them");
  },
} satisfies VisualSymbol["options"];

/** What `StreamPlot` and `ListStreamPlot` read besides: how their lines are colored and how many seeds there are. */
const STREAMLINE_OPTIONS = {
  ...VECTOR_OPTIONS,
  ...BAR_LEGEND,
  // `Steps` is ours: it caps a line's steps each way from its seed.
  Steps: "steps",
  StreamColorFunction: fieldColorFunction("StreamColorFunction"),
  StreamColorFunctionScaling: (value: Json): Record<string, string> => colorScalingOption(value),
  StreamPoints: (value: Json): Record<string, string> => {
    const n = gridCount(value);
    return n !== undefined ? { n } : unread("StreamPoints", value, "not a count from 2");
  },
} satisfies VisualSymbol["options"];

/** The 2-D field plots' options. `PlotPoints` is a plot of an expression's alone: a grid of data is its own samples. */
const FIELD_OPTIONS = { ...VECTOR_OPTIONS, RegionFunction: regionFunction };

/**
 * What a plot of an expression colors by: `ColorFunction` a function of the value (`Hue(z)`, scaled to 0..1 over the
 * plot's values; `Function(Hue(c), c)` by position), or a gradient's name. The list heads read the name alone.
 */
const VALUE_COLOR = {
  ColorFunction: (value: Json, head?: string): Record<string, string> => surfaceColorFunction(value, head),
  ColorFunctionScaling: (value: Json): Record<string, string> => colorScalingOption(value),
};

/** An expression as MathJSON text, heads and all, for a lowering that reads its structure. */
const mathJson = (node: Json): string => JSON.stringify(plainJson(node as never));

/** A style option's value as written, for the lowering to read (`PlotStyle -> Opacity(0.5, Teal)`); a brace set is no list of styles. */
const written =
  (attribute: string) =>
  (value: Json): Record<string, string> =>
    headOf(value) === "Set" ? {} : { [attribute]: mathJson(value) };

/** `ContourStyle`: one style for every level, or a list or tuple of them, one each in order. */
const contourStyle = (value: Json): Record<string, string> => {
  const each = tupleOf(value);
  return written("contour-style")(each === undefined ? value : (["List", ...each] as Json));
};

/**
 * `ContourStyle` on a contour plot: `Automatic` is the plot's own, `None` and a list with `None` in it reach the
 * lowering, and a value with an entry that is no style is said, `reads` naming what is read.
 */
const contourStyleOption =
  (reads: string) =>
  (value: Json): Record<string, string> => {
    if (symOf(value) === "Automatic") return {};
    const read = contourStyle(value);
    return symOf(value) === "None" || lineLooksOf(read["contour-style"]) !== undefined
      ? read
      : unread("ContourStyle", value, `read are ${reads}, a list of such or None, None and Automatic`);
  };

/**
 * `ContourPlot`'s options: the field options, a color bar for its levels, its lines' styles (`ContourStyle`;
 * `None` draws no lines, as `ContourLines -> False` does, and `None` in a list hides the lines it falls to), and
 * `ContourShading`, whose `False` or `None` leaves the bands between the levels unfilled.
 */
const CONTOUR_OPTIONS = {
  ...FIELD_OPTIONS,
  ...BAR_LEGEND,
  // A count of levels, or a list of them.
  Contours: "contours",
  ContourStyle: contourStyleOption("a color, Opacity, Thickness, Dashing, a Directive of them"),
  ContourLines: (value: Json): Record<string, string> => {
    if (isOff(value)) return { "contour-lines": "false" };
    const word = strOf(value) ?? symOf(value);
    return word === "True" || word === "Automatic" || word?.toLowerCase() === "true"
      ? {}
      : unread("ContourLines", value, "read are True and False");
  },
  // The bands are filled unless this says not, so `False` and `None` say `false`.
  ContourShading: (value: Json): Record<string, string> => {
    const word = (strOf(value) ?? symOf(value))?.toLowerCase();
    if (word === "false" || word === "none") return { "contour-shading": "false" };
    return word === "true" || word === "automatic"
      ? {}
      : unread("ContourShading", value, "read are True, False, None and Automatic");
  },
};

/**
 * `RegionPlot`'s options: the field options, Wolfram's `PlotStyle` and `BoundaryStyle` for the fill and its edge, and
 * `ColorMixing` for how overlapping fills combine.
 */
const REGION_OPTIONS = {
  ...FIELD_OPTIONS,
  PlotStyle: written("plot-style"),
  BoundaryStyle: written("boundary-style"),
  ColorMixing: "color-mixing",
};

/**
 * A field plot's attributes: its two iterators, and in `expr` what its first argument asks to be
 * sampled (`fieldSourcesOf`): the function itself, or a list of margins (`field: regions`) or of
 * implicit curves' functions (`field: curves`). A predicate with no margin declines the plot.
 */
function fieldVariables(head: string, ops: readonly Json[]): Record<string, string> {
  const out = twoVariables(ops, { value: "expr", x: "xvar", y: "yvar", xrange: "xrange", yrange: "yrange" });
  if (ops[0] === undefined) return out;
  const field = fieldSourcesOf(head, plainJson(ops[0] as never));
  if (field === undefined) {
    delete out["expr"];
    return { ...out, declined: head };
  }
  if (field.kind === "value") return out;
  return { ...out, expr: epsil(["List", ...field.sources] as Json), field: field.kind };
}

/** What each 2-D field head draws of its first argument, as its issue says it. */
const FIELD_DRAWS: Readonly<Record<string, string>> = {
  ContourPlot: "a function's levels or an equation's curve",
  ComplexContourPlot: "a function's levels or an equation's curve",
  DensityPlot: "a function's values",
  RegionPlot: "where a predicate holds",
  VectorPlot: "a field's two components",
  StreamPlot: "a field's two components",
  ListContourPlot: "a grid of values",
  ListDensityPlot: "a grid of values",
  ListVectorPlot: "vectors at points or a grid of vectors",
  ListStreamPlot: "vectors at points or a grid of vectors",
};

/**
 * Why a 2-D field head draws nothing of its first argument, as a head-prefixed issue; undefined for a form it
 * draws. A `RegionPlot` says a predicate with no margin. The others say a predicate, whole or as an item of a list
 * or of a field's pair: an equation's curve is `ContourPlot`'s (one equation of two sides, or a list of them alone),
 * and where an inequality holds is `RegionPlot`'s.
 */
function fieldInputIssue(head: string, first: Json | undefined): string | undefined {
  if (first === undefined) return undefined;
  const body = plainJson(first as never) as Json;
  const items = headOf(body) === "List" || headOf(body) === "Tuple" ? opsOf(body) : [body];
  if (head === "RegionPlot") {
    if (fieldSourcesOf(head, body) !== undefined) return undefined;
    const flat = items.find((item) => solidOf(item) === "False");
    if (flat !== undefined)
      return `${head}: ${epsil(flat)} holds on no area: an equation holds on a curve at most, which ContourPlot draws`;
    const unread = items.find((item) => marginOf(item) === undefined) ?? body;
    return `${head}: no region is read from ${epsil(unread)}: read are comparisons joined by And, Or and Not`;
  }
  const curves = head === "ContourPlot" || head === "ComplexContourPlot";
  if (curves && fieldSourcesOf("ContourPlot", body)?.kind === "curves") return undefined;
  const predicate = items.find((item) => predicateKindOf(item) !== undefined);
  if (predicate === undefined) return undefined;
  const kind = predicateKindOf(predicate)!;
  if (kind !== "equation")
    return `${head}: ${epsil(predicate)} is ${kind === "inequality" ? "an inequality" : "a condition"}, and ${head} draws ${FIELD_DRAWS[head]}: RegionPlot draws where it holds`;
  return curves
    ? `${head}: ${epsil(predicate)} is an equation, whose curve is drawn of an equation of two sides or of a list of them alone`
    : `${head}: ${epsil(predicate)} is an equation, and ${head} draws ${FIELD_DRAWS[head]}: ContourPlot draws an equation's curve`;
}

/** The settings a field head's first argument is read to: none is left of one the head declines. */
const FIELD_INPUT_KEYS: readonly string[] = ["expr", "field", "value", "u", "v", "data"];

/** `settings` of a field head that draws nothing of its first argument: declined by the head, with `issue` first. */
function withDeclinedInput(head: string, settings: Record<string, string>, issue: string): Record<string, string> {
  const kept = Object.fromEntries(Object.entries(settings).filter(([key]) => !FIELD_INPUT_KEYS.includes(key)));
  return { ...kept, declined: head, [OPTION_ISSUES]: [issue, settings[OPTION_ISSUES]].filter(Boolean).join("\n") };
}

/**
 * `DensityPlot`'s options: the field options, Wolfram's `PlotLegends` for the color bar and its
 * `PlotRange -> (zmin, zmax)` for the scale the colors span.
 */
const DENSITY_OPTIONS = {
  ...FIELD_OPTIONS,
  ...BAR_LEGEND,
  PlotRange: (value: Json): Record<string, string> => {
    const ends = rangeEnds(value);
    return ends ? { zrange: ends.join(",") } : {};
  },
};

/**
 * A Wolfram scaling-function name (`"Log"`, `"Log10"`, `"Log2"`, `"Sqrt"`, `"Linear"`,
 * `"None"`) as our own lowercase `ScaleName` -- `scales.ts`'s vocabulary is already just
 * the lowercased Wolfram spelling, `None` aside (Wolfram's way of saying no scaling).
 */
function scalingFunctionName(value: Json): ScaleName | undefined {
  const name = (strOf(value) ?? symOf(value))?.toLowerCase();
  if (name === "none") return "linear";
  return name === "linear" || name === "log" || name === "log10" || name === "log2" || name === "sqrt"
    ? name
    : undefined;
}

/**
 * `ScalingFunctions -> "Log"` (one function, the y axis -- how `LogPlot` is really just
 * `Plot` with this option, Wolfram's own idiom) or `-> ("Log", "Log")` (a pair, x then y).
 */
function scalingFunctionsOption(value: Json): Record<string, string> {
  // A brace set is unordered and is reported by `lowerOptions`; no second word on it here.
  if (headOf(value) === "Set") return {};
  const pair = tupleOf(value);
  const out: Record<string, string> = {};
  if (pair !== undefined) {
    const x = scalingFunctionName(pair[0]);
    const y = scalingFunctionName(pair[1]);
    if (x) out["x-scale"] = x;
    if (y) out["y-scale"] = y;
    if (!x || !y)
      return { ...out, ...unread("ScalingFunctions", value, "a scale is one of Linear, Log, Log10, Log2, Sqrt") };
    return out;
  }
  const y = scalingFunctionName(value);
  if (y) out["y-scale"] = y;
  else return unread("ScalingFunctions", value, "a scale is one of Linear, Log, Log10, Log2, Sqrt");
  return out;
}

/**
 * The 2-D plots that lower to `<graphics-box>`: the element reads the expression it holds (`value`,
 * as `Show` does) and takes these rows' attributes from it, so each option keeps the name its
 * sampling code was written in. They are settings, not tags: the tag is `graphics-box`.
 */
/** `Axes -> False` takes the axes away, and `Axes -> True` puts them on a head that has none by default. */
const axesOption = (value: Json): Record<string, string> => {
  const word = (strOf(value) ?? symOf(value))?.toLowerCase();
  return word === "true" || word === "false" ? { axes: word } : {};
};

/**
 * The two ends of a range: `(lo, hi)` as written, or a brace set read as its min and max (a set has
 * no order). Each end goes through `realOf`, so `-Pi` and `Sqrt(2)` are numbers; an end that is not
 * a finite real (a symbol, `{1, 1}` collapsed) gives no range.
 */
function rangeEnds(node: Json | undefined): string[] | undefined {
  const isSet = headOf(node) === "Set";
  const ends = isSet ? opsOf(node) : tupleOf(node);
  if (ends?.length !== 2) return undefined;
  const values = ends.map(realOf);
  if (values.some((v) => v === undefined)) return undefined;
  return (isSet ? (values as number[]).toSorted((a, b) => a - b) : (values as number[])).map(numeral);
}

/** Whether a `PlotRange` entry leaves its window to the plot. */
const leavesWindow = (node: Json | undefined): boolean => {
  const word = symOf(node);
  return word === "Automatic" || word === "All";
};

/**
 * `PlotRange -> (y0, y1)` is the y window; `((x0, x1), (y0, y1))` both. A brace pair is a range
 * (`{y0, y1}`), but braces around the two windows are unordered, so they are not read.
 * `All` and `Automatic`, for the whole or for either pair, leave that window to the plot.
 */
const plotRange = (value: Json): Record<string, string> => {
  // A brace set is sorted by the engine, so its elements' order is not the source's: an outer
  // `{{x0, x1}, {y0, y1}}` can't say which window is which, and is left unread (reported by `lowerOptions`).
  const parts = headOf(value) === "Set" ? undefined : tupleOf(value);
  const pair = (node: Json | undefined): string | undefined => rangeEnds(node)?.join(",");
  // `All` keeps every sample, poles included; `Automatic` is the plot's own window, which drops outliers.
  if (parts === undefined) {
    const y = pair(value);
    return y === undefined ? (symOf(value) === "All" ? { "plot-range-all": "true" } : {}) : { "plot-range": y };
  }
  const both = parts.length === 2 && parts.some((part) => pair(part) !== undefined || leavesWindow(part));
  const [x, y] = both ? [pair(parts[0]), pair(parts[1])] : [undefined, pair(value)];
  return {
    ...(x !== undefined && { "plot-x-range": x }),
    ...(y !== undefined && { "plot-range": y }),
    ...(both && symOf(parts[1]) === "All" && { "plot-range-all": "true" }),
  };
};

/** `AspectRatio -> r`: the plot area's height over its width. `Automatic` is the head's own. */
const aspectRatio = (value: Json): Record<string, string> => {
  if (symOf(value) === "Automatic") return { aspect: "auto" };
  const text = symOf(value) === undefined ? clean(value) : undefined;
  return text !== undefined && Number(text) > 0 ? { aspect: text } : {};
};

/** A list's or a tuple's entries, or undefined for anything else. */
const entriesOf = (value: Json): readonly Json[] | undefined =>
  tupleOf(value) ?? (headOf(value) === "List" ? opsOf(value) : undefined);

/**
 * `GridLines -> True | Automatic` rules both directions at nice positions, and `[xs, ys]` each its
 * own: a list of positions, `Automatic`, or `None`. `None` or `False` for the whole draws none.
 */
const gridLines = (value: Json): Record<string, string> => {
  const word = strOf(value) ?? symOf(value);
  if (word === "True" || word === "Automatic" || word === "true") return { grid: "true" };
  if (word === "None" || word === "False" || word === "false") return { grid: "false" };
  const pair = entriesOf(value);
  if (pair?.length !== 2) return {};
  const spec = (node: Json): string => {
    const positions = entriesOf(node);
    return positions ? positions.map(positionOf).join(",") : symOf(node) === "Automatic" ? "auto" : "";
  };
  return { "grid-x": spec(pair[0]!), "grid-y": spec(pair[1]!) };
};

/**
 * One axis' `Ticks` as setting text: `auto`, `none`, or a JSON list of `[position]` and `[position, label]`
 * (a position is a number, a label a string or an expression as written). Undefined for a form that is none of these.
 */
const axisTicksOf = (node: Json): string | undefined => {
  const word = symOf(node);
  if (word === "Automatic" || word === "True" || word === "All") return "auto";
  if (word === "None" || word === "False") return "none";
  const list = entriesOf(node);
  if (list === undefined) return undefined;
  const ticks: (readonly [number] | readonly [number, string])[] = [];
  for (const entry of list) {
    const at = realOf(entry);
    if (at !== undefined) {
      ticks.push([at]);
      continue;
    }
    const [position, text] = entriesOf(entry) ?? [];
    const where = position === undefined ? undefined : realOf(position);
    if (where === undefined) return undefined;
    ticks.push(text === undefined ? [where] : [where, strOf(text) ?? epsil(text)]);
  }
  return JSON.stringify(ticks);
};

/**
 * `Ticks -> None` leaves the axes without numbers; `Ticks -> {xticks, yticks}` says each axis' own: `Automatic`,
 * `None`, or a list of positions and `{position, label}` pairs.
 */
const ticksOption = (value: Json): Record<string, string> => {
  const word = symOf(value);
  if (word === "None" || word === "False") return { ticks: "false" };
  if (word === "Automatic" || word === "True" || word === "All") return {};
  const pair = entriesOf(value);
  const [x, y] = pair?.length === 2 ? pair.map(axisTicksOf) : [];
  if (x === undefined || y === undefined)
    return unread("Ticks", value, "not Automatic, None or {xticks, yticks} of Automatic, None or lists of ticks");
  return { ...(x !== "auto" && { "ticks-x": x }), ...(y !== "auto" && { "ticks-y": y }) };
};

/** A position as attribute text: a real constant as its number (`-Pi`), else as written. */
const positionOf = (node: Json): string => {
  const value = realOf(node);
  return value === undefined ? clean(node) : numeral(value);
};

/** `AxesOrigin -> (x, y)`: where the axes cross. */
const axesOrigin = (value: Json): Record<string, string> => {
  const at = entriesOf(value);
  return at?.length === 2 ? { "axes-origin": at.map(positionOf).join(",") } : {};
};

/** `PlotRangePadding -> None`, or the share of the range left clear around it. */
const rangePadding = (value: Json): Record<string, string> => {
  if (symOf(value) === "None") return { "range-padding": "0" };
  const text = symOf(value) === undefined ? clean(value) : undefined;
  return text !== undefined && Number(text) >= 0 ? { "range-padding": text } : {};
};

/** The x an exclusion names: a number, or `x == a` (either way round) for a symbol `x`. */
const excludedAt = (node: Json): number | undefined => {
  if (headOf(node) !== "Equal") return realOf(node);
  const [lhs, rhs] = opsOf(node);
  if (lhs === undefined || rhs === undefined) return undefined;
  return symOf(lhs) !== undefined ? realOf(rhs) : symOf(rhs) !== undefined ? realOf(lhs) : undefined;
};

/**
 * `Exclusions -> Automatic | None | places`: where a curve is cut. `Automatic` is the jumps the
 * samples show, `None` and `{}` join everything, and a place is `a` or `x == a`, alone or in a list.
 * An exclusion that is not a place of x (`Sin(x) == 0`) is said, not cut at.
 */
const exclusionsOption = (value: Json): Record<string, string> => {
  const word = symOf(value);
  if (word === "Automatic") return {};
  if (word === "None") return { exclusions: "none" };
  const listed = headOf(value) === "Set" ? opsOf(value) : entriesOf(value);
  const places = listed ?? [value];
  const at = places?.map(excludedAt);
  if (at === undefined || at.some((c) => c === undefined))
    return unread("Exclusions", value, "not Automatic, None, or places: a number or x == a");
  return at.length === 0 ? { exclusions: "none" } : { exclusions: JSON.stringify(at) };
};

/** `MaxRecursion -> n`: how many times a step of the samples may be halved where the curve bends. */
const maxRecursion = (value: Json): Record<string, string> => {
  if (symOf(value) === "Automatic") return {};
  const n = realOf(value);
  return n !== undefined && Number.isInteger(n) && n >= 0
    ? { "max-recursion": String(n) }
    : unread("MaxRecursion", value, "not Automatic or a non-negative integer");
};

/** One curve's fill target as setting text: `axis`, `bottom`, `top`, a height, `#k` for curve `k`, or `none`. */
const fillTarget = (node: Json): string | undefined => {
  const word = symOf(node);
  if (word === "True") return "true";
  if (word === "Axis") return "axis";
  if (word === "Bottom") return "bottom";
  if (word === "Top") return "top";
  if (word === "None" || word === "False") return "none";
  const other = entriesOf(node);
  if (other?.length === 1) {
    const k = realOf(other[0]);
    return k !== undefined && Number.isInteger(k) && k >= 1 ? `#${k}` : undefined;
  }
  const height = other === undefined ? realOf(node) : undefined;
  return height === undefined ? undefined : numeral(height);
};

/**
 * `Filling -> Axis | Bottom | Top | v`: every curve filled to the zero axis, the window's edge or
 * the height `v`. `Filling -> [1 -> Axis, 2 -> [3]]` fills curve by curve, `[k]` naming the curve
 * to fill to. A form that does not read is said, not drawn as another.
 */
const filling = (value: Json): Record<string, string> => {
  const rules = headOf(value) === "Rule" ? [value] : entriesOf(value)?.filter((e) => headOf(e) === "Rule");
  if (rules === undefined || rules.length === 0 || rules.length !== (entriesOf(value)?.length ?? 1)) {
    const all = fillTarget(value);
    if (all === undefined) return unread("Filling", value, "not Axis, Bottom, Top, a height or rules by curve");
    return { fill: all === "none" ? "false" : all };
  }
  const parts: string[] = [];
  for (const rule of rules) {
    const [key, to] = opsOf(rule);
    const k = realOf(key);
    const target = to === undefined ? undefined : fillTarget(to);
    if (k === undefined || !Number.isInteger(k) || k < 1 || target === undefined)
      return unread("Filling", value, "a rule is curve -> Axis, Bottom, Top, a height or [curve]");
    if (target !== "none") parts.push(`${k}:${target === "true" ? "axis" : target}`);
  }
  return { fill: parts.length > 0 ? parts.join(",") : "false" };
};

/** The texts a legend or the curves' labels are given: strings as they are, anything else as written. */
const labelTexts = (list: readonly Json[]): string => JSON.stringify(list.map((e) => strOf(e) ?? epsil(e)));

/** Where `Placed(…, at)` puts a legend: a side outside the plot, or a point of it in scaled coordinates. */
const placement = (at: Json | undefined): string | undefined => {
  const side = at === undefined ? undefined : symOf(at);
  if (side === "Right" || side === "After") return "right";
  if (side === "Below" || side === "Bottom") return "below";
  const point = at === undefined ? undefined : entriesOf(at)?.map(realOf);
  return point?.length === 2 && point.every((v) => v !== undefined && v >= 0 && v <= 1) ? point.join(",") : undefined;
};

/**
 * A curve plot's `PlotLegends` (`attribute` `legend`) or `PlotLabels` (`plot-labels`): `True`,
 * `Automatic` and `"Expressions"` name each curve by its expression, a list gives the names, and
 * `Placed(names, at)` puts a legend at a side or a scaled point.
 */
const curveNames =
  (option: "PlotLegends" | "PlotLabels", attribute: "legend" | "plot-labels") =>
  (value: Json): Record<string, string> => {
    const placed = headOf(value) === "Placed";
    const [inner, at] = placed ? opsOf(value) : [value];
    const where = placed ? placement(at) : undefined;
    if (placed && (where === undefined || attribute !== "legend"))
      return unread(option, value, "a placement is Right, Below or a scaled point (x, y), on PlotLegends");
    const word = inner === undefined ? undefined : (strOf(inner) ?? symOf(inner));
    const names = inner === undefined || word !== undefined ? undefined : entriesOf(inner);
    const placedAt = where === undefined ? {} : { [`${attribute}-at`]: where };
    if (word === "None" || word === "False" || word?.toLowerCase() === "false") return { [attribute]: "false" };
    if (word === "True" || word === "Automatic" || word === "Expressions") return { [attribute]: "true", ...placedAt };
    if (names === undefined)
      return unread(option, value, 'not True, Automatic, "Expressions", None or a list of names');
    return { [attribute]: "true", [`${attribute}-names`]: labelTexts(names), ...placedAt };
  };

/** `ListPolarPlot`'s `PlotMarkers`: `Automatic` marks each point, `None` leaves them unmarked; a marker shape is not drawn. */
const polarMarkers = (value: Json): Record<string, string> => {
  const word = strOf(value) ?? symOf(value);
  if (word === "Automatic") return { markers: "true" };
  return word === "None" ? { markers: "false" } : unread("PlotMarkers", value, "not Automatic or None");
};

/** `PolarAxes -> True` draws the polar grid and the outer ring's radius; `False` (the default) leaves them out. */
const polarAxes = (value: Json): Record<string, string> => {
  const word = (strOf(value) ?? symOf(value))?.toLowerCase();
  return word === "true" || word === "false" ? { "polar-axes": word } : unread("PolarAxes", value, "not True or False");
};

/**
 * `PolarGridLines -> {angles, radii}`: the spokes' angles and the rings' radii, each `Automatic`, `None` or a
 * list; `Automatic` (or `True`) alone is both, `None` (the default) neither. A bare list is no grid, as
 * Wolfram says (`PolarAxes::polargrid`), and is reported.
 */
const polarGridLines = (value: Json): Record<string, string> => {
  const word = strOf(value) ?? symOf(value);
  if (word === "Automatic" || word === "True") return { "polar-grid-angles": "auto", "polar-grid-radii": "auto" };
  if (word === "None" || word === "False") return {};
  const pair = entriesOf(value);
  const list = (node: Json, positive: boolean): string | undefined => {
    const w = symOf(node);
    if (w === "Automatic") return "auto";
    if (w === "None") return "";
    const places = headOf(node) === "Set" ? undefined : entriesOf(node)?.map(realOf);
    if (places === undefined || places.some((p) => p === undefined || (positive && !(p > 0)))) return undefined;
    return places.join(",");
  };
  const [angles, radii] = pair?.length === 2 ? [list(pair[0]!, false), list(pair[1]!, true)] : [];
  if (angles === undefined || radii === undefined)
    return unread(
      "PolarGridLines",
      value,
      "not Automatic, None or {angles, radii}, each Automatic, None or a list (a radius is positive)",
    );
  return { ...(angles && { "polar-grid-angles": angles }), ...(radii && { "polar-grid-radii": radii }) };
};

/** `Joined -> True` joins a list's points by a line; `False` (the default) leaves plain dots. */
const joined = (value: Json): Record<string, string> => {
  const word = (strOf(value) ?? symOf(value))?.toLowerCase();
  return word === "true" || word === "false" ? { joined: word } : unread("Joined", value, "not True or False");
};

/** What a polar plot reads of the polar grid. */
const POLAR_GRID_OPTIONS = { PolarAxes: polarAxes, PolarGridLines: polarGridLines } satisfies VisualSymbol["options"];

/** The frame's options every 2-D plot and `Graphics` read alike. */
const FRAME_OPTIONS = {
  Axes: axesOption,
  AxesOrigin: axesOrigin,
  Frame: "frame",
  Ticks: ticksOption,
  PlotLabel: "label",
  GridLines: gridLines,
  PlotRange: plotRange,
  PlotRangePadding: rangePadding,
  AspectRatio: aspectRatio,
} satisfies VisualSymbol["options"];

/** A curve plot's `PlotStyle`, as written, for the lowering to read as directives. */
const CURVE_OPTIONS = { ...FRAME_OPTIONS, PlotStyle: written("plot-style") } satisfies VisualSymbol["options"];

/**
 * What a curve plot of the plane reads besides: `Epilog` and `Prolog`, as written, for the lowering to read as the
 * marks over and under the curves, and our own `Discrete`, the indexed scheme its series are colored from.
 */
const PLANE_CURVE_OPTIONS = {
  ...CURVE_OPTIONS,
  Epilog: "epilog",
  Prolog: "prolog",
  Discrete: "discrete",
} satisfies VisualSymbol["options"];

/** `Mode`, ours: `"points"` draws a sampled curve's samples as dots, with no line through them. */
const SAMPLED_NAMES = { Mode: "mode" } satisfies VisualSymbol["options"];

/** What the curve heads that fill and name their curves read besides: `Filling` in full, a legend and labels. */
const NAMED_CURVE_OPTIONS = {
  Filling: filling,
  FillingStyle: written("filling-style"),
  PlotLegends: curveNames("PlotLegends", "legend"),
  PlotLabels: curveNames("PlotLabels", "plot-labels"),
} satisfies VisualSymbol["options"];

/** What a plot of a list reads besides the curve options: its captions, its fill to the axis and its scales. */
const LIST_OPTIONS = {
  ...PLANE_CURVE_OPTIONS,
  AxesLabel: axesLabel,
  ...NAMED_CURVE_OPTIONS,
  ScalingFunctions: scalingFunctionsOption,
} satisfies VisualSymbol["options"];

const PLAIN_PLOT_SETTINGS: readonly VisualSymbol[] = [
  {
    // `Graphics(primitives, options)`: the primitives as written, read with their directives by the lowering.
    head: "Graphics",
    tag: "graphics-box",
    attributes: (ops) => ({ ...(ops[0] !== undefined && { primitives: mathJson(ops[0]) }) }),
    options: { ...FRAME_OPTIONS, AxesLabel: axesLabel, FrameLabel: frameLabel },
  },
  {
    head: "Plot",
    tag: "graphics-box",
    attributes: (ops) => oneVariable(ops, { value: "value", variable: "var", range: "domain" }),
    options: {
      ...PLANE_CURVE_OPTIONS,
      ...SAMPLED_NAMES,
      ...NAMED_CURVE_OPTIONS,
      // `ColorFunction -> "y"`: a genuine Wolfram `Plot` option with no kebab-cased match on the
      // component's own attribute name (`color-by`).
      ColorFunction: plotColorFunction,
      // `PlotPoints -> 240`: Wolfram's name for the initial sample count before adaptive
      // refinement -- the component calls the same thing `samples`.
      PlotPoints: "samples",
      Exclusions: exclusionsOption,
      MaxRecursion: maxRecursion,
      AxesLabel: axesLabel,
      ScalingFunctions: scalingFunctionsOption,
    },
    closed: true,
  },
  ...(["ReImPlot", "AbsArgPlot"] as const).map((head): VisualSymbol => ({
    // A complex-valued function of a real variable, by its parts: the real and imaginary part as
    // two curves, or the modulus colored by the argument.
    head,
    tag: "graphics-box",
    fixed: { parts: COMPLEX_PART_HEADS[head]!, ...(head === "ReImPlot" && { legend: "true" }) },
    attributes: (ops) => oneVariable(ops, { value: "value", variable: "var", range: "domain" }),
    options: {
      ...PLANE_CURVE_OPTIONS,
      PlotLegends: curveNames("PlotLegends", "legend"),
      PlotPoints: "samples",
      AxesLabel: axesLabel,
    },
    closed: true,
  })),
  {
    // `ComplexContourPlot(f, (z, a + b i, c + d i))` over the rectangle its iterator's corners span: a real
    // function's levels, its bands filled, or the level curves of the real and of the imaginary part of `f`; a
    // list's functions by the level curves of each, and an equation by its curve. The contour options are
    // `ContourPlot`'s own.
    head: "ComplexContourPlot",
    tag: "graphics-box",
    fixed: { parts: COMPLEX_PART_HEADS["ComplexContourPlot"]! },
    attributes: (ops) => {
      const { variable, rect } = complexIterator(ops[1]);
      return {
        ...(ops[0] !== undefined && { value: epsil(ops[0]) }),
        ...(variable && { var: variable }),
        ...(rect && { xrange: `${rect[0]},${rect[1]}`, yrange: `${rect[2]},${rect[3]}` }),
      };
    },
    options: {
      ...FIELD_NAMES,
      PlotLabel: "label",
      FrameLabel: frameLabel,
      Contours: CONTOUR_OPTIONS.Contours,
      PlotPoints: "plot-points",
      // A real function's bands and lines are colored as `ContourPlot`'s are: a gradient's name, or a `Function` of the value.
      ...VALUE_COLOR,
      ContourShading: CONTOUR_OPTIONS.ContourShading,
      ContourStyle: CONTOUR_OPTIONS.ContourStyle,
      ContourLines: CONTOUR_OPTIONS.ContourLines,
      PlotLegends: CONTOUR_OPTIONS.PlotLegends,
      // A real function's bands and lines are drawn per pixel as `ContourPlot`'s are: `False` keeps them on the box.
      Gpu: (value: Json): Record<string, string> => gpuOption(value),
      RegionFunction: complexContourRegionFunction,
    },
    closed: true,
  },
  {
    // `ParametricPlot({fx, fy}, (t, tmin, tmax))`: Wolfram's own separate head for a
    // parametric curve -- reuses `Plot`'s tag with `parametric` fixed on.
    head: "ParametricPlot",
    tag: "graphics-box",
    fixed: { parametric: "true" },
    attributes: (ops) => oneVariable(ops, { value: "value", variable: "var", range: "domain" }),
    options: { ...PLANE_CURVE_OPTIONS, ...SAMPLED_NAMES, PlotPoints: "samples", AxesLabel: axesLabel },
    closed: true,
  },
  {
    head: "PolarPlot",
    tag: "graphics-box",
    attributes: (ops) => oneVariable(ops, { value: "expr", variable: "tvar", range: "trange" }),
    options: { ...CURVE_OPTIONS, ...POLAR_GRID_OPTIONS, Filled: "filled", MaxRecursion: maxRecursion, PlotPoints: "n" },
    closed: true,
  },
  {
    // `ListPolarPlot(points)`: explicit `(theta, r)` pairs, or bare radii spread evenly --
    // see `ListContourPlot`. `Closed` is ours: Wolfram has no option that joins the last point to the first.
    head: "ListPolarPlot",
    tag: "graphics-box",
    attributes: dataOnly,
    options: { ...CURVE_OPTIONS, ...POLAR_GRID_OPTIONS, Closed: "closed", Joined: joined, PlotMarkers: polarMarkers },
    closed: true,
  },
  declaredOnly(chart("ListPlot", "list", LIST_OPTIONS)),
  declaredOnly(chart("ListLinePlot", "listline", LIST_OPTIONS)),
  {
    head: "VectorPlot",
    tag: "graphics-box",
    attributes: (ops) => vectorField(ops),
    options: ARROW_OPTIONS,
    closed: true,
  },
  {
    // `StreamPlot` reuses `VectorPlot`'s field and options, with streamlines for arrows.
    head: "StreamPlot",
    tag: "graphics-box",
    fixed: { type: "stream" },
    attributes: (ops) => vectorField(ops),
    options: STREAMLINE_OPTIONS,
    closed: true,
  },
  {
    // `ListVectorPlot(data)`: vectors at points, or a grid of vectors; the field between them is drawn as `VectorPlot`'s.
    head: "ListVectorPlot",
    tag: "graphics-box",
    attributes: dataOnly,
    options: ARROW_OPTIONS,
    closed: true,
  },
  {
    head: "ListStreamPlot",
    tag: "graphics-box",
    fixed: { type: "stream" },
    attributes: dataOnly,
    options: STREAMLINE_OPTIONS,
    closed: true,
  },
  ...["ContourPlot", "DensityPlot", "RegionPlot"].map((head): VisualSymbol => ({
    head,
    tag: "graphics-box",
    attributes: (ops) => fieldVariables(head, ops),
    options: {
      ...(head === "DensityPlot"
        ? { ...DENSITY_OPTIONS, ...VALUE_COLOR }
        : head === "RegionPlot"
          ? REGION_OPTIONS
          : { ...CONTOUR_OPTIONS, ...VALUE_COLOR }),
      Exclusions: surfaceExclusions,
      PlotPoints: "plot-points",
      // The page draws these per pixel on the GPU where it can: `False` keeps them on the box.
      Gpu: (value: Json): Record<string, string> => gpuOption(value),
    },
    closed: true,
  })),
  {
    // `ListContourPlot(grid)`: a pre-sampled grid contoured directly, no expression or
    // iterators -- the same `data` a `ListPlot3D` takes. `ListDensityPlot` shades it likewise.
    head: "ListContourPlot",
    tag: "graphics-box",
    attributes: dataOnly,
    options: CONTOUR_OPTIONS,
    closed: true,
  },
  { head: "ListDensityPlot", tag: "graphics-box", attributes: dataOnly, options: DENSITY_OPTIONS, closed: true },
  graphPlot("GraphPlot", "graph", {
    Directed: directedOption("Directed"),
    DirectedEdges: directedOption("DirectedEdges"),
    GraphLayout: graphLayout,
  }),
  {
    ...graph("TreeGraph", "tree"),
    options: { PlotLabel: "label", GraphLayout: treeLayout, VertexLabels: vertexLabels, ...GRAPH_STYLE_OPTIONS },
  },
  graphPlot("LayeredGraphPlot", "layered", {}),
  {
    ...graph("Dendrogram", "dendrogram"),
    options: {
      PlotLabel: "label",
      ClusterDissimilarityFunction: clusterDissimilarity,
      DistanceFunction: distanceFunction,
    },
  },
  {
    // `TorusSquare(p, q)`: the glued square with the knot T(p, q) on it as a straight line. `Phase`
    // pins the travelling point; otherwise it follows the page's clock (`Clock -> False` stops it).
    head: "TorusSquare",
    tag: "graphics-box",
    fixed: { layout: "torus" },
    attributes: (ops) => ({
      ...(ops[0] !== undefined && { p: epsil(ops[0]) }),
      ...(ops[1] !== undefined && { q: epsil(ops[1]) }),
    }),
    options: {
      PlotLabel: "label",
      ColorFunction: discreteScheme,
      // A `False` option lowers to no attribute, and these default to on: they say `false`.
      Dials: (value) => ({ dials: isOff(value) ? "false" : "true" }),
      Clock: (value) => ({ clock: isOff(value) ? "false" : "true" }),
    },
  },
  declaredOnly(
    chart("BarChart", "bar", {
      ChartLabels: "labels",
      ChartStyle: chartStyle,
      ColorFunction: colorFunction,
      GridLines: gridLines,
      PlotLabel: "label",
    }),
  ),
  // `Bins` is the bin count until `Histogram(data, bins)` draws: that form computes compute-engine's counts.
  declaredOnly(chart("Histogram", "histogram", { Bins: "bins", PlotLabel: "label" })),
  declaredOnly(chart("PieChart", "pie", { ...CHART_NAMES, ChartStyle: chartStyle })),
  {
    ...declaredOnly(chart("BoxWhiskerChart", "box", { ...CHART_NAMES, ChartStyle: chartStyle })),
    attributes: (ops) => ({ ...dataOnly(ops), ...(hasOutliers(ops[1]) && { outliers: "true" }) }),
  },
  chart("ArrayPlot", "array", { ColorFunction: colorFunction }),
  {
    head: "DiscretePlot",
    tag: "graphics-box",
    attributes: discreteAttributes,
    options: LIST_OPTIONS,
    closed: true,
  },
  {
    // The family head: no `type`, so the chart is chosen from the data -- unless a second
    // argument names the member (`Chart(data, "pie")`).
    head: "Chart",
    tag: "graphics-box",
    attributes: (ops) => {
      const out = dataOnly(ops);
      const type = strOf(ops[1]) ?? symOf(ops[1]);
      if (type) out.type = type;
      return out;
    },
    options: { ColorFunction: colorFunction, ...CHART_NAMES, ChartStyle: chartStyle },
    closed: true,
  },
];

/**
 * The thin log heads: the plain head with its axes logged, every option of the plain head passing
 * through (a `ScalingFunctions` written on one stands over its scales).
 */
const LOG_HEADS = {
  LogPlot: { plain: "Plot", scales: { "y-scale": "log" } },
  LogLinearPlot: { plain: "Plot", scales: { "x-scale": "log" } },
  LogLogPlot: { plain: "Plot", scales: { "x-scale": "log", "y-scale": "log" } },
  ListLogPlot: { plain: "ListPlot", scales: { "y-scale": "log" } },
  ListLogLogPlot: { plain: "ListPlot", scales: { "x-scale": "log", "y-scale": "log" } },
} as const;

export const PLOT_SETTINGS: readonly VisualSymbol[] = [
  ...PLAIN_PLOT_SETTINGS,
  ...Object.entries(LOG_HEADS).map(([head, { plain, scales }]): VisualSymbol => {
    const symbol = PLAIN_PLOT_SETTINGS.find((s) => s.head === plain)!;
    return { ...symbol, head, fixed: { ...symbol.fixed, ...scales } };
  }),
];

/** `ScalingFunctions -> ("Log", "Linear", "Log")`: the x, y and z axes, in that order (one function is the z axis, the height). */
function scalingFunctions3(value: Json): Record<string, string> {
  const names = tupleOf(value) ?? [value];
  const keys = names.length === 1 ? ["z-scale"] : ["x-scale", "y-scale", "z-scale"];
  const out: Record<string, string> = {};
  names.forEach((n, k) => {
    const name = scalingFunctionName(n);
    if (name && keys[k]) out[keys[k]!] = name;
  });
  return out;
}

/** The directions `ViewPoint` names, as the camera's `(x, y, z)`: only the direction matters while the camera is orthographic. */
const NAMED_VIEW_POINTS: Readonly<Record<string, readonly [number, number, number]>> = {
  Front: [0, -2, 0],
  Back: [0, 2, 0],
  Left: [-2, 0, 0],
  Right: [2, 0, 0],
  Above: [0, 0, 2],
  Top: [0, 0, 2],
  Below: [0, 0, -2],
  Bottom: [0, 0, -2],
};

/**
 * `ViewPoint -> (x, y, z)` or a named direction (`Top`, `Front`): where the viewer stands, as the turn about the
 * vertical (`azimuth`, from +y toward +x) and the climb above the floor (`elevation`) of the camera. The distance is
 * ignored: the camera is orthographic.
 */
const viewPointOption = (value: Json): Record<string, string> => {
  const named = NAMED_VIEW_POINTS[strOf(value) ?? symOf(value) ?? ""];
  const point = named ?? numbersOf(value);
  const length = point?.length === 3 ? Math.hypot(...point) : 0;
  if (point?.length !== 3 || !(length > 0))
    return unread("ViewPoint", value, "read are three numbers and Top, Bottom, Front, Back, Left, Right, Above, Below");
  const degrees = (radians: number): number => Number(((radians * 180) / Math.PI).toFixed(6));
  return {
    azimuth: String(degrees(Math.atan2(point[0]!, point[1]!))),
    elevation: String(degrees(Math.asin(point[2]! / length))),
  };
};

/** The two options `ViewPoint` replaced: said where written, and read as nothing (`ComplexPlot3D` still reads them). */
const RETIRED_VIEW_OPTIONS = ["Azimuth", "Elevation"];

/** `Boxed -> False`: the floor's outline is not drawn. */
const boxedOption = (value: Json): Record<string, string> => (isOff(value) ? { boxed: "false" } : {});

/** `AxesLabel -> ("x", "y", "z")`, or one label for the x axis: the axes' captions. */
const axesLabel3 = (value: Json): Record<string, string> => {
  const parts = entriesOf(value) ?? [value];
  const texts = parts.slice(0, 3).map((part) => strOf(part) ?? (symOf(part) === "None" ? "" : epsil(part)));
  return texts.some((t) => t !== "") ? { "axes-label": JSON.stringify(texts) } : {};
};

/** An entry of a 3-D `PlotRange`: a pair of numbers, or `All`/`Automatic`. */
const rangeEntry = (node: Json | undefined): [number, number] | "Automatic" | "All" | undefined => {
  const word = symOf(node);
  if (word === "Automatic" || word === "All") return word;
  const ends = rangeEnds(node);
  return ends === undefined ? undefined : [Number(ends[0]), Number(ends[1])];
};

/**
 * A surface's `PlotRange`: `(zmin, zmax)` for the height, `((x0, x1), (y0, y1), (z0, z1))` for the box, an
 * axis' entry `Automatic` (the height drops outliers) or `All` (leaves the data's own); a surface is cut at
 * what it names. The setting is JSON: `{"x": [lo, hi], "y": [lo, hi], "z": [lo, hi] | "Automatic"}`.
 */
const surfaceRange = (value: Json): Record<string, string> => {
  const parts = headOf(value) === "Set" ? undefined : tupleOf(value);
  const entries = parts?.length === 3 ? parts.map(rangeEntry) : undefined;
  const [x, y, z] = entries ?? [undefined, undefined, rangeEntry(value)];
  if (entries?.some((e) => e === undefined) || z === undefined)
    return unread("PlotRange", value, "read are All, Automatic, (zmin, zmax) and three such entries for x, y and z");
  const named = Object.fromEntries(
    Object.entries({ x, y, z }).filter(
      ([axis, e]) => e !== undefined && e !== "All" && (axis === "z" || e !== "Automatic"),
    ),
  );
  return Object.keys(named).length > 0 ? { "plot-range": JSON.stringify(named) } : {};
};

/** `Lighting -> Automatic | "Neutral" | None`: the named scheme the faces are lit by; `None` is flat color. */
const lightingOption = (value: Json): Record<string, string> => {
  const name = strOf(value) ?? symOf(value);
  if (name === "Automatic") return {};
  if (name === "Neutral" || name === "None") return { lighting: name };
  return unread("Lighting", value, 'read are Automatic, "Neutral" and None; a list of light sources is not');
};

/** What a figure in space reads as options: its view, its chrome and its color. */
const GRAPHICS_3D_OPTIONS = {
  Lighting: lightingOption,
  PlotLabel: "label",
  ViewPoint: viewPointOption,
  Boxed: boxedOption,
  AxesLabel: axesLabel3,
  ColorFunction: colorFunction,
  ScalingFunctions: scalingFunctions3,
  // `False` lowers to no attribute, and these default to on: they say `false`.
  Axes: (value: Json): Record<string, string> => (isOff(value) ? { axes: "false" } : {}),
  PlotLegends: legendSwitch("color-legend"),
};

/** A list of labels as the JSON list a labels setting holds; `None` and `Automatic` are no labels. */
const labelList = (value: Json): string | undefined | null => {
  const word = symOf(value);
  if (word === "None" || word === "Automatic") return null;
  const entries = headOf(value) === "List" ? opsOf(value) : tupleOf(value);
  if (entries === undefined || entries.some((e) => headOf(e) === "List" || tupleOf(e) !== undefined)) return undefined;
  return JSON.stringify(entries.map((e) => strOf(e) ?? epsil(e)));
};

/**
 * `BarChart3D`'s `ChartLabels`: a list labels the columns, the bars within each row, as a `BarChart`'s labels
 * its bars; `[rows, columns]` labels both sides, either of them `None`.
 */
const barLabels3 = (value: Json): Record<string, string> => {
  const flat = labelList(value);
  if (flat !== undefined) return flat === null ? {} : { "col-labels": flat };
  const sides = headOf(value) === "List" ? opsOf(value) : tupleOf(value);
  const [rows, columns] = sides?.length === 2 ? sides.map(labelList) : [];
  if (rows === undefined || columns === undefined)
    return unread("ChartLabels", value, "read are a list of column labels, and [rows, columns], each a list or None");
  return { ...(rows !== null && { "row-labels": rows }), ...(columns !== null && { "col-labels": columns }) };
};

/**
 * `BarSpacing -> s`: the space between neighboring bars as a fraction of a bar's width, as Wolfram counts it;
 * `None` is 0. The setting is the same space as a fraction of a cell, `s / (1 + s)`.
 */
const barSpacing = (value: Json): Record<string, string> => {
  const word = symOf(value);
  if (word === "Automatic") return {};
  const s = word === "None" ? 0 : realOf(value);
  return s !== undefined && s >= 0
    ? { gap: String(s / (1 + s)) }
    : unread("BarSpacing", value, "read are Automatic, None and a fraction of a bar's width, 0 or more");
};

/**
 * `BarChart3D`'s `PlotLegends`: `True` and `Automatic` draw the key of the heights the bars' colors stand for,
 * `None` and `False` none. Names and a placement are not read: the bars are colored by height, not by series.
 */
const barLegend3 = (value: Json): Record<string, string> => {
  if (noLegend(value)) return { "color-legend": "false" };
  return isWord(value, "True", "Automatic")
    ? { "color-legend": "true" }
    : unread("PlotLegends", value, "read are True, Automatic, None and False; the key is of the bars' heights");
};

/** `BarChart3D`'s `PlotRange`: `(zmin, zmax)`, the heights the box spans; the bars' places are not cut. */
const barRange3 = (value: Json): Record<string, string> => {
  const parts = headOf(value) === "Set" ? undefined : tupleOf(value);
  const entries = parts?.length === 3 ? parts.map(rangeEntry) : undefined;
  const sides = entries?.slice(0, 2).every((e) => e === "All" || e === "Automatic") ?? true;
  const z = entries ? entries[2] : rangeEntry(value);
  if (!sides || z === undefined || (Array.isArray(z) && !(z[0] < z[1])))
    return unread("PlotRange", value, "read are All, Automatic, (zmin, zmax) and (All, All, (zmin, zmax))");
  return Array.isArray(z) ? { "z-range": z.join(",") } : {};
};

/** The names a node uses as symbols. */
function symbolsIn(node: Json, found: Set<string> = new Set()): Set<string> {
  const name = symOf(node);
  if (name !== undefined) found.add(name);
  for (const op of opsOf(node)) symbolsIn(op, found);
  return found;
}

const numbersOf = (value: Json): number[] | undefined => {
  const parts = tupleOf(value) ?? (headOf(value) === "List" ? opsOf(value) : undefined);
  const numbers = parts?.map((p) => realOf(p));
  return numbers?.every((n): n is number => n !== undefined) ? numbers : undefined;
};

/**
 * `Mesh -> Automatic`, `None`, `All`, a count of lines each way or `(nu, nv)` a count each: the lines of
 * constant parameter a surface draws. `Full`, every grid line of a list's data, is read on the list heads only.
 */
const meshOption =
  (full: boolean) =>
  (value: Json): Record<string, string> => {
    const name = strOf(value) ?? symOf(value);
    if (name === "Automatic" || name === "None" || name === "All" || (full && name === "Full")) return { mesh: name };
    const counts = numbersOf(value) ?? [realOf(value)];
    const read =
      counts.length >= 1 && counts.length <= 2 && counts.every((n) => n !== undefined && n >= 0 && Number.isInteger(n));
    return read
      ? { mesh: counts.join(",") }
      : unread(
          "Mesh",
          value,
          `read are Automatic, None, All${full ? ", Full" : ""}, a count of lines each way and a pair of counts`,
        );
  };

/** `BoxRatios -> Automatic` (a head's own framing: true scale on the parametric heads) or `(a, b, c)`, the box's three sides. */
const boxRatiosOption = (value: Json): Record<string, string> => {
  if ((strOf(value) ?? symOf(value)) === "Automatic") return {};
  const ratios = numbersOf(value);
  return ratios?.length === 3 && ratios.every((r) => r > 0)
    ? { "box-ratios": ratios.join(",") }
    : unread("BoxRatios", value, "read are Automatic and three positive numbers");
};

/** `PlotPoints -> n` or `(nu, nv)`: the samples along each parameter. */
const plotPoints3Option = (value: Json): Record<string, string> => {
  const n = realOf(value);
  if (n !== undefined && n >= 3) return { "plot-points": String(Math.round(n)) };
  const pair = numbersOf(value);
  return pair?.length === 2 && pair.every((c) => c >= 3)
    ? { "plot-points": pair.map(Math.round).join(",") }
    : unread("PlotPoints", value, "read are a count of at least 3, or a pair of them");
};

/** The color heads a `ColorFunction` may return, with how many arguments each takes (`Hue(h)` .. `Hue(h, s, b)`). */
const COLOR_KINDS: Readonly<Record<string, { kind: string; arity: readonly number[] }>> = {
  Hue: { kind: "hue", arity: [1, 2, 3] },
  RGBColor: { kind: "rgb", arity: [3] },
  GrayLevel: { kind: "gray", arity: [1] },
};

/**
 * A color head alone (`ColorFunction -> Hue`) is the head applied to the function's arguments, as Wolfram applies
 * it: `Function(Hue(x, y, z), x, y, z)` where there are three, `Function(Hue(z), z)` where the value is the one.
 * Undefined where the head does not take that many (`GrayLevel` of a point); any other value is itself.
 */
const colorHeadApplied = (value: Json, head: string, option: string): Json | undefined => {
  const color = symOf(value);
  const kind = COLOR_KINDS[color ?? ""];
  if (kind === undefined) return value;
  const args = functionNamesOf(head, option)?.args ?? [];
  return kind.arity.includes(args.length) ? (["Function", [color, ...args], ...args] as Json) : undefined;
};

/**
 * A surface's `ColorFunction` (the wiki's Speculative-Plotting, §10.8): a gradient's name colors the
 * height; otherwise a function of the point, an expression over the head's names or a `Function` of its
 * arguments by position, or a color head alone, applied to them. Its value is a color (`Hue`, `RGBColor`, `GrayLevel`), a number placed on the
 * head's gradient, or `ColorData(spec, t)`, a number placed on the gradient `spec` names. A string
 * is a gradient's name and nothing else, and `Automatic` and `None` are the head's own coloring.
 */
const surfaceColorFunction = (
  value: Json,
  head = "ParametricPlot3D",
  option = "ColorFunction",
): Record<string, string> => {
  const choice = colorChoiceOf(value);
  if (choice !== undefined && choice.over === undefined) return gradientAttributes(choice);
  if (typeof strOf(value) === "string") return noGradient(value, option);
  if (symOf(value) === "Automatic" || symOf(value) === "None") return {};
  const applied = colorHeadApplied(value, head, option);
  if (applied === undefined)
    return unread(
      option,
      value,
      `${symOf(value)} does not take the arguments this function gets; write it applied, as Function(${symOf(value)}(c), c)`,
    );
  const read = functionOptionOf(head, plainJson(applied as never), option);
  if (read === undefined) return unread(option, value, `a Function takes at most the head's arguments, as names`);
  const body = read.body as Json;
  const bodyChoice = headOf(body) === "ColorData" ? colorChoiceOf(body) : undefined;
  const color = COLOR_KINDS[headOf(body) ?? ""];
  let [kind, parts, placed]: [string, readonly Json[], Record<string, string>] = ["number", [body], {}];
  if (bodyChoice?.over !== undefined) [parts, placed] = [[bodyChoice.over], gradientAttributes(bodyChoice)];
  else if (headOf(body) === "ColorData") return unread(option, value, "no gradient of that name");
  else if (color !== undefined) {
    if (!color.arity.includes(opsOf(body).length))
      return unread(option, value, `${headOf(body)} takes ${color.arity.join(" to ")} arguments`);
    [kind, parts] = [color.kind, opsOf(body)];
  }
  return {
    ...placed,
    "color-function": epsil(["List", ...parts.map((p) => plainJson(p as never) as Json)] as Json),
    "color-function-kind": kind,
    ...(read.params.length > 0 && { "color-function-vars": read.params.join(",") }),
  };
};

/**
 * A surface's `RegionFunction -> pred`: the faces are kept where the predicate holds, cut where its margin
 * crosses zero (`field-margin.ts`). An expression over the head's names, or a `Function` of its arguments; a
 * predicate with no margin is reported, not guessed. It gets the point's coordinates as they are.
 */
const surfaceRegionFunction = (value: Json, head = "ParametricPlot3D"): Record<string, string> => {
  const region = regionMarginOf(head, plainJson(value as never));
  if (region === undefined) return unreadRegion(value);
  return {
    "region-function": epsil(region.margin as Json),
    ...(region.params.length > 0 && { "region-function-vars": region.params.join(",") }),
  };
};

/**
 * A surface's `MeshFunctions -> [f, g, …]`: the mesh lines are level sets of each function of the point, an
 * expression over the head's names or a `Function` of its arguments by position (one `Function` per entry, each with
 * its own parameters). `Mesh` counts the levels, and a function is given the point as it is.
 */
const surfaceMeshFunctions = (value: Json, head = "ParametricPlot3D"): Record<string, string> => {
  const entries = headOf(value) === "List" ? opsOf(value) : (tupleOf(value) ?? [value]);
  const reads = entries.map((entry) => functionOptionOf(head, plainJson(entry as never)));
  if (entries.length === 0 || reads.some((read) => read === undefined))
    return unread(
      "MeshFunctions",
      value,
      "read are a function, or a list of them, of the head's names or a Function of its arguments",
    );
  const bodies = reads.map((read) => plainJson(read!.body as never) as Json);
  return {
    "mesh-functions": epsil(["List", ...bodies] as Json),
    ...(reads.some((read) => read!.params.length > 0) && {
      "mesh-functions-vars": JSON.stringify(reads.map((read) => read!.params)),
    }),
  };
};

/**
 * A surface's or a 2-D field's `Exclusions -> None | Automatic | [a == b, …]`: the faces (cells) an excluded curve
 * crosses are left out, so a pole or a branch cut is a gap and not a wall. Each equation is the function `a - b`, over the head's names, and its zero
 * set the curve. `Automatic`, alone or among the equations, asks the interval compile to find the cells the surface is
 * unbounded or undefined over (`surface-exclusions.ts`).
 */
function surfaceExclusions(value: Json): Record<string, string> {
  if (symOf(value) === "None") return {};
  const listed = headOf(value) === "List" ? opsOf(value) : (tupleOf(value) ?? [value]);
  const automatic = listed.some((e) => symOf(e) === "Automatic");
  const equations = listed.filter((e) => symOf(e) !== "Automatic").map((e) => levelOf(plainJson(e as never)));
  if (listed.length === 0 || equations.some((l) => l === undefined))
    return unread("Exclusions", value, "read are None, Automatic and equations, a == b, alone or in a list");
  return {
    ...(equations.length > 0 && { exclusions: epsil(["List", ...equations] as Json) }),
    ...(automatic && { "exclusions-automatic": "true" }),
  };
}

/** A height field's `Filling -> Bottom | Top | Axis | z`: walls from the surface's boundary down to that height. */
const surfaceFilling = (value: Json): Record<string, string> => {
  const word = symOf(value);
  if (word === "None" || word === "False") return {};
  if (word === "Bottom" || word === "Top" || word === "Axis") return { filling: word };
  const height = realOf(value);
  return height === undefined
    ? unread("Filling", value, "read are None, Bottom, Top, Axis and a height")
    : { filling: String(height) };
};

/** `ColorFunctionScaling -> False`: a `ColorFunction` gets the point's own coordinates, not scaled to 0..1. */
const colorScalingOption = (value: Json): Record<string, string> => (isOff(value) ? { "color-scaling": "false" } : {});

/**
 * `Gpu`: `False` is `gpu="false"` (the CPU, where a head samples on the GPU by default), `True` is `gpu="true"`
 * (the GPU, the CPU where there is none), a positive number is the GPU's grid side, and `Automatic` leaves the
 * head's own choice.
 */
const gpuOption = (value: Json): Record<string, string> => {
  if (isOff(value)) return { gpu: "false" };
  const word = strOf(value) ?? symOf(value);
  if (word === "Automatic") return {};
  if (word === "True" || word?.toLowerCase() === "true") return { gpu: "true" };
  const side = realOf(value);
  return side !== undefined && side > 0
    ? { gpu: String(side) }
    : unread("Gpu", value, "read are True, False, Automatic and a grid side");
};

/**
 * Ours, on a figure in space, each read as written under its own attribute: `Zoom`, the scale the view starts at,
 * `Spin -> True`, the view turning on its own, and `Caption`, the line under the figure.
 */
const SPACE_VIEW_NAMES = { Zoom: "zoom", Spin: "spin", Caption: "caption" } satisfies VisualSymbol["options"];

/** What a parametric surface or curve reads as options. */
const PARAMETRIC_3D_OPTIONS = {
  ...SPACE_VIEW_NAMES,
  Gpu: gpuOption,
  PlotLabel: "label",
  Lighting: lightingOption,
  Axes: GRAPHICS_3D_OPTIONS.Axes,
  ViewPoint: viewPointOption,
  Boxed: boxedOption,
  AxesLabel: axesLabel3,
  ColorFunction: surfaceColorFunction,
  ColorFunctionScaling: colorScalingOption,
  RegionFunction: surfaceRegionFunction,
  PlotStyle: written("plot-style"),
  PlotPoints: plotPoints3Option,
  PlotRange: surfaceRange,
  Mesh: meshOption(false),
  MeshFunctions: surfaceMeshFunctions,
  MeshShading: written("mesh-shading"),
  MeshStyle: written("mesh-style"),
  Exclusions: surfaceExclusions,
  ClippingStyle: written("clipping-style"),
  BoxRatios: boxRatiosOption,
};

/** What a height field (`Plot3D`, `ListPlot3D`) reads beyond the chrome: its grid, its lines, its style, its box. */
const HEIGHT_FIELD_OPTIONS = {
  ...GRAPHICS_3D_OPTIONS,
  PlotStyle: written("plot-style"),
  PlotRange: surfaceRange,
  MeshShading: written("mesh-shading"),
  MeshStyle: written("mesh-style"),
  ClippingStyle: written("clipping-style"),
  Filling: surfaceFilling,
  FillingStyle: written("filling-style"),
  BoxRatios: boxRatiosOption,
};

/** The options a figure of points or lines reads: the chrome and a style, with no height legend to key. */
const POINTS_3D_OPTIONS = {
  ...Object.fromEntries(Object.entries(GRAPHICS_3D_OPTIONS).filter(([name]) => name !== "PlotLegends")),
  ...SPACE_VIEW_NAMES,
  PlotStyle: written("plot-style"),
};

/**
 * `DiscretePlot3D(f, (i, a, b), (j, c, d))`, an iterator also `(i, b)` (from 1) or `(i, a, b, di)`: `f` at the
 * values each variable steps through. The ranges are written as numbers; a symbolic end reads as no range, which
 * the plan says.
 */
function discrete3Attributes(ops: readonly Json[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) out["value"] = epsil(ops[0]);
  (
    [
      ["x", ops[1]],
      ["y", ops[2]],
    ] as const
  ).forEach(([axis, node]) => {
    const parts = tupleOf(node) ?? (headOf(node) === "Set" ? opsOf(node) : undefined);
    const variable = symOf(parts?.[0]);
    if (variable) out[`${axis}var`] = variable;
    if (parts === undefined || parts.length < 2 || parts.length > 4) return;
    const [lo, hi, step] =
      parts.length === 2 ? [1, realOf(parts[1])] : [realOf(parts[1]), realOf(parts[2]), parts[3] && realOf(parts[3])];
    if (lo === undefined || hi === undefined) return;
    out[`${axis}-domain`] = `${lo},${hi}`;
    if (typeof step === "number") out[`${axis}-step`] = String(step);
  });
  return out;
}

/** `ExtentSize -> Full` draws bars where the default is stems; the partial widths are said, not drawn. */
const extentSize = (value: Json): Record<string, string> => {
  const name = strOf(value) ?? symOf(value);
  if (name === "Full") return { "extent-size": "full" };
  return name === "None" ? {} : unread("ExtentSize", value, "read are Full and None");
};

/** `Histogram3D(pairs, bins, scale)`: bins is a count or a count for each variable; scale is Count, Probability or PDF. */
function histogram3Attributes(ops: readonly Json[]): Record<string, string> {
  const out: Record<string, string> = ops[0] === undefined ? {} : { data: json(ops[0]) };
  const bins = ops[1] === undefined ? undefined : (numbersOf(ops[1]) ?? [realOf(ops[1])]);
  if (bins !== undefined && bins.length <= 2 && bins.every((n) => n !== undefined && n >= 1 && Number.isInteger(n)))
    out["bins"] = bins.join(",");
  else if (ops[1] !== undefined && (strOf(ops[1]) ?? symOf(ops[1])) !== "Automatic")
    return { ...out, ...unread("bins", ops[1], "read are a count and a pair of counts") };
  const scale = ops[2] === undefined ? undefined : (strOf(ops[2]) ?? symOf(ops[2]));
  if (scale === "Count" || scale === "Probability" || scale === "PDF") out["histogram-scale"] = scale;
  else if (ops[2] !== undefined) return { ...out, ...unread("height", ops[2], "read are Count, Probability and PDF") };
  return out;
}

/** A name as a symbol node: a bare string in plain MathJSON would print as a string literal where it is not ASCII. */
const symbolNode = (name: string): Json => ({ sym: name }) as unknown as Json;

/** The full turn, as a domain's end. */
const TURN = String(2 * Math.PI);

/** A parameter written as an iterator `(t, a, b)`, or as a bare name that takes `fallback`'s range. */
function parameter(node: Json | undefined, fallback: string): { variable?: string; range: string } {
  const { variable, range } = iterator(node);
  return { variable: variable ?? symOf(node), range: range ?? fallback };
}

/** `ParametricPlot3D((x, y, z), (u, a, b), (v, c, d))`: a surface; with one iterator, a space curve. */
const parametricAttributes = (ops: readonly Json[]): Record<string, string> => {
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) out["value"] = epsil(ops[0]);
  const [u, v] = [iterator(ops[1]), iterator(ops[2])];
  if (u.variable) out["uvar"] = u.variable;
  if (u.range) out["u-domain"] = u.range;
  if (v.variable) out["vvar"] = v.variable;
  if (v.range) out["v-domain"] = v.range;
  return out;
};

/**
 * `RevolutionPlot3D(f, (t, a, b))` is `(t Cos(θ), t Sin(θ), f)` over `θ` from 0 to 2π, the pair form
 * `((fx, fz), (t, a, b))` is `(fx Cos(θ), fx Sin(θ), fz)`, and a third argument gives the range of `θ`.
 */
const revolutionAttributes = (ops: readonly Json[]): Record<string, string> => {
  const [body, t, around] = ops;
  if (body === undefined) return {};
  const profile = tupleOf(body);
  const pair = profile?.length === 2 ? profile : undefined;
  const { variable, range } = parameter(t, "0,1");
  const name = variable ?? "t";
  const turn = parameter(around, `0,${TURN}`);
  const taken = symbolsIn(body);
  taken.add(name);
  // ASCII, so the source reads the same however a host prints and parses names.
  const angle = turn.variable ?? ["theta", "theta1", "theta2", "theta3"].find((n) => !taken.has(n)) ?? "theta";
  const radius = (pair?.[0] ?? symbolNode(name)) as Json;
  const height = (pair?.[1] ?? body) as Json;
  const around3 = symbolNode(angle);
  const surface = ["Tuple", ["Multiply", radius, ["Cos", around3]], ["Multiply", radius, ["Sin", around3]], height];
  return {
    value: epsil(surface as unknown as Json),
    uvar: name,
    "u-domain": range,
    vvar: angle,
    "v-domain": turn.range,
  };
};

/**
 * `SphericalPlot3D(r, (θ, a, b), (φ, c, d))` is `r (Sin(θ) Cos(φ), Sin(θ) Sin(φ), Cos(θ))`, `θ` from the pole and
 * `φ` the azimuth; `SphericalPlot3D(r, θ, φ)` takes the whole sphere.
 */
const sphericalAttributes = (ops: readonly Json[]): Record<string, string> => {
  const [r, polar, azimuth] = ops;
  if (r === undefined) return {};
  const theta = parameter(polar, `0,${Math.PI}`);
  const phi = parameter(azimuth, `0,${TURN}`);
  const [t, p] = [theta.variable ?? "theta", phi.variable ?? "phi"];
  const [tn, pn] = [symbolNode(t), symbolNode(p)];
  const surface = [
    "Tuple",
    ["Multiply", r, ["Sin", tn], ["Cos", pn]],
    ["Multiply", r, ["Sin", tn], ["Sin", pn]],
    ["Multiply", r, ["Cos", tn]],
  ];
  return { value: epsil(surface as unknown as Json), uvar: t, "u-domain": theta.range, vvar: p, "v-domain": phi.range };
};

/**
 * `ContourPlot3D(f, (x, a, b), (y, c, d), (z, e, g))`: `value` is the function whose levels are drawn. An equation
 * `f == g` is the level 0 of `f - g`; a list is a surface each.
 */
const contour3Attributes = (ops: readonly Json[]): Record<string, string> => {
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) {
    const body = plainJson(ops[0] as never) as Json;
    const listed = headOf(body) === "List" ? opsOf(body) : undefined;
    const functions = (listed ?? [body]).map((item) => (levelOf(item) ?? item) as Json);
    out["value"] = epsil(listed === undefined ? functions[0]! : (["List", ...functions] as Json));
  }
  (["x", "y", "z"] as const).forEach((axis, k) => {
    const { variable, range } = iterator(ops[k + 1]);
    if (variable) out[`${axis}var`] = variable;
    if (range) out[`${axis}-domain`] = range;
  });
  return out;
};

/** `Contours -> n`, that many levels evenly spaced over the function's values, or `(c1, c2, …)`, those levels. */
const contours3Option = (value: Json): Record<string, string> => {
  const count = realOf(value);
  if (count !== undefined && Number.isInteger(count) && count >= 1) return { contours: String(count) };
  const levels = numbersOf(value);
  return levels !== undefined && levels.length > 0
    ? { contours: JSON.stringify(levels) }
    : unread("Contours", value, "read are a count of levels and a list of them");
};

/** `PlotPoints -> n` or `(nx, ny, nz)`: the samples along each variable of a `ContourPlot3D`. */
const plotPointsBoxOption = (value: Json): Record<string, string> => {
  const n = realOf(value);
  if (n !== undefined && n >= 2) return { "plot-points": String(Math.round(n)) };
  const sides = numbersOf(value);
  return sides?.length === 3 && sides.every((c) => c >= 2)
    ? { "plot-points": sides.map(Math.round).join(",") }
    : unread("PlotPoints", value, "read are a count of at least 2, or three of them");
};

/**
 * `PlotRange` of a figure meshed over a box: `(x, y, z)`, each `(lo, hi)`, `Full` (the iterator's range), or
 * `Automatic` or `All` (what the surface spans); one of those words alone is all three. A fourth entry is the
 * function's values, which the levels already choose: only a word is read there. The setting is JSON,
 * `{"x": [lo, hi] | "Automatic", …}`, an axis left out being `Full`.
 */
const boxRange = (value: Json): Record<string, string> => {
  const entry = (node: Json | undefined): [number, number] | "Automatic" | "Full" | undefined => {
    const word = symOf(node);
    if (word === "Full") return word;
    const read = rangeEntry(node);
    if (read === "All") return "Automatic";
    return read === undefined || read === "Automatic" || read[0] < read[1] ? read : undefined;
  };
  const whole = symOf(value) === undefined ? undefined : entry(value);
  const parts = headOf(value) === "Set" ? undefined : entriesOf(value);
  const three = parts?.length === 3 || (parts?.length === 4 && typeof entry(parts[3]) === "string");
  const entries = whole !== undefined ? [whole, whole, whole] : three ? parts!.slice(0, 3).map(entry) : undefined;
  if (entries === undefined || entries.some((e) => e === undefined))
    return unread(
      "PlotRange",
      value,
      "read are Full, Automatic, All and three such entries or (lo, hi) for x, y and z",
    );
  const [x, y, z] = entries;
  const named = Object.fromEntries(Object.entries({ x, y, z }).filter(([, e]) => e !== "Full"));
  return Object.keys(named).length > 0 ? { "plot-range": JSON.stringify(named) } : {};
};

/** What a figure meshed from a grid over a box reads: the chrome, the grid, its box and its color. */
const BOX_GRID_3D_OPTIONS = {
  ...SPACE_VIEW_NAMES,
  ColorFunction: surfaceColorFunction,
  ColorFunctionScaling: colorScalingOption,
  PlotRange: boxRange,
  PlotLabel: "label",
  Lighting: lightingOption,
  Axes: GRAPHICS_3D_OPTIONS.Axes,
  ViewPoint: viewPointOption,
  Boxed: boxedOption,
  AxesLabel: axesLabel3,
  BoxRatios: boxRatiosOption,
  PlotPoints: plotPointsBoxOption,
  // The grid is uniform: it is refined by `PlotPoints` alone.
  MaxRecursion: (value: Json): Record<string, string> =>
    unread("MaxRecursion", value, "the grid is not refined where the surface bends; PlotPoints sets it"),
  Mesh: (value: Json): Record<string, string> =>
    (strOf(value) ?? symOf(value)) === "None"
      ? {}
      : unread("Mesh", value, "a surface meshed from a grid draws no mesh lines; read is None"),
};

/**
 * What `ContourPlot3D` reads: a box figure's options, its levels and their styles (`ContourStyle`; `None` draws no
 * surface, and `None` in a list hides the levels it falls to), and where it is trimmed.
 */
const CONTOUR_3D_OPTIONS = {
  ...BOX_GRID_3D_OPTIONS,
  Contours: contours3Option,
  RegionFunction: surfaceRegionFunction,
  ContourStyle: contourStyleOption("a color, Opacity, a Directive of them"),
};

/**
 * `RegionPlot3D(pred, (x, a, b), (y, c, d), (z, e, g))`: `value` is the predicate's margin, positive inside the
 * region (`field-margin.ts`), and `region` the predicate as written. Where the margin bends, joined from several
 * comparisons or from the pieces of one (`Abs`, `Max`, `Min`), `gaps` is the list of its smooth gaps and `joined`
 * the tree of `Min`, `Max` and `Negate` over their places in it, so the mesher knows where the margin creases. A
 * predicate that holds on no volume (an equation, or one joined by `And`) or that has no margin leaves `no-region`,
 * the sentence that says so.
 */
const region3Attributes = (ops: readonly Json[]): Record<string, string> => {
  const out: Record<string, string> = {};
  if (ops[0] !== undefined) {
    const predicate = plainJson(ops[0] as never) as Json;
    const solid = solidOf(predicate) as Json;
    const margin = marginOf(solid) as Json | undefined;
    out["region"] = epsil(predicate);
    if (solid === "False")
      out["no-region"] =
        `${epsil(predicate)} holds on no volume: an equation holds on a surface at most, which ContourPlot3D draws`;
    else if (margin === undefined)
      out["no-region"] = `no region is read from ${epsil(predicate)}: read are comparisons joined by And, Or and Not`;
    out["value"] = epsil(margin ?? -1);
    const joined = marginPartsOf(solid);
    const parts = joined === undefined ? undefined : piecewisePartsOf(joined);
    if (parts !== undefined && parts.gaps.length > 1) {
      out["gaps"] = epsil(["List", ...parts.gaps] as Json);
      out["joined"] = JSON.stringify(parts.tree);
    }
  }
  (["x", "y", "z"] as const).forEach((axis, k) => {
    const { variable, range } = iterator(ops[k + 1]);
    if (variable) out[`${axis}var`] = variable;
    if (range) out[`${axis}-domain`] = range;
  });
  return out;
};

/** What `RegionPlot3D` reads: a box figure's options, and one color and opacity for the region's surface. */
const REGION_3D_OPTIONS = { ...BOX_GRID_3D_OPTIONS, PlotStyle: written("plot-style") };

/**
 * The figures in space that lower to `<graphics-3d-box>`: the element reads the expression it holds
 * (`value`, as a 2-D plot does) and takes these rows' attributes from it, so each option keeps the
 * name its sampling code was written in.
 */
export const GRAPHICS_3D_SETTINGS: readonly VisualSymbol[] = [
  {
    head: "Plot3D",
    tag: "graphics-3d-box",
    attributes: (ops) =>
      twoVariables(ops, { value: "value", x: "xvar", y: "yvar", xrange: "x-domain", yrange: "y-domain" }),
    options: {
      ...HEIGHT_FIELD_OPTIONS,
      ...SPACE_VIEW_NAMES,
      ColorFunction: surfaceColorFunction,
      ColorFunctionScaling: colorScalingOption,
      RegionFunction: surfaceRegionFunction,
      Gpu: gpuOption,
      PlotPoints: plotPoints3Option,
      Mesh: meshOption(false),
      MeshFunctions: surfaceMeshFunctions,
      Exclusions: surfaceExclusions,
    },
    closed: true,
  },
  {
    head: "ParametricPlot3D",
    tag: "graphics-3d-box",
    attributes: parametricAttributes,
    options: PARAMETRIC_3D_OPTIONS,
    closed: true,
  },
  {
    head: "RevolutionPlot3D",
    tag: "graphics-3d-box",
    attributes: revolutionAttributes,
    options: PARAMETRIC_3D_OPTIONS,
    closed: true,
  },
  {
    head: "SphericalPlot3D",
    tag: "graphics-3d-box",
    attributes: sphericalAttributes,
    options: PARAMETRIC_3D_OPTIONS,
    closed: true,
  },
  {
    head: "ContourPlot3D",
    tag: "graphics-3d-box",
    attributes: contour3Attributes,
    options: CONTOUR_3D_OPTIONS,
    closed: true,
  },
  {
    head: "RegionPlot3D",
    tag: "graphics-3d-box",
    attributes: region3Attributes,
    options: REGION_3D_OPTIONS,
    closed: true,
  },
  {
    // `ComplexPlot3D(f, (z, a + b i, c + d i))`: the iterator's corners are complex, and the page takes the rectangle
    // they span as `re0,re1,im0,im1`. Heights are |f|, faces are colored by arg f, so no height key.
    head: "ComplexPlot3D",
    tag: "graphics-3d-box",
    attributes: (ops) => {
      const out: Record<string, string> = {};
      if (ops[0] !== undefined) out["value"] = epsil(ops[0]);
      const { variable, rect } = complexIterator(ops[1]);
      if (variable) out["var"] = variable;
      if (rect) out["domain"] = rect.join(",");
      return out;
    },
    options: {
      ...SPACE_VIEW_NAMES,
      // Ours: the grid on each side, the height a pole is cut at, and the view as the camera's two angles.
      Samples: "samples",
      MaxHeight: "max-height",
      Azimuth: "azimuth",
      Elevation: "elevation",
      PlotLabel: GRAPHICS_3D_OPTIONS.PlotLabel,
      Axes: GRAPHICS_3D_OPTIONS.Axes,
      ColorFunction: surfaceColorFunction,
      ColorFunctionScaling: colorScalingOption,
      Filling: surfaceFilling,
      Gpu: gpuOption,
      FillingStyle: written("filling-style"),
      RegionFunction: complexRegionFunction,
    },
    closed: true,
  },
  {
    head: "ListPlot3D",
    tag: "graphics-3d-box",
    attributes: dataOnly,
    options: {
      ...HEIGHT_FIELD_OPTIONS,
      ...SPACE_VIEW_NAMES,
      // Ours: the surface as its outlines only.
      Wireframe: "wireframe",
      ColorFunction: surfaceColorFunction,
      ColorFunctionScaling: colorScalingOption,
      Mesh: meshOption(true),
      MeshFunctions: surfaceMeshFunctions,
    },
    closed: true,
  },
  {
    // Points have no surface to key a height legend to.
    head: "ListPointPlot3D",
    tag: "graphics-3d-box",
    attributes: dataOnly,
    options: {
      ...Object.fromEntries(Object.entries(GRAPHICS_3D_OPTIONS).filter(([name]) => name !== "PlotLegends")),
      ...SPACE_VIEW_NAMES,
      PlotStyle: written("plot-style"),
      // Ours: a point's size, and how much a far point shrinks and fades (0 is not at all).
      Size: "size",
      DepthCue: "depth-cue",
    },
    closed: true,
  },
  { head: "ListLinePlot3D", tag: "graphics-3d-box", attributes: dataOnly, options: POINTS_3D_OPTIONS, closed: true },
  {
    head: "DiscretePlot3D",
    tag: "graphics-3d-box",
    attributes: discrete3Attributes,
    options: { ...POINTS_3D_OPTIONS, ExtentSize: extentSize },
    closed: true,
  },
  {
    head: "BarChart3D",
    tag: "graphics-3d-box",
    attributes: dataOnly,
    options: {
      ...GRAPHICS_3D_OPTIONS,
      ...SPACE_VIEW_NAMES,
      BarSpacing: barSpacing,
      ChartLabels: barLabels3,
      PlotLegends: barLegend3,
      PlotRange: barRange3,
    },
    closed: true,
  },
  {
    head: "Histogram3D",
    tag: "graphics-3d-box",
    attributes: histogram3Attributes,
    options: { ...GRAPHICS_3D_OPTIONS, ...SPACE_VIEW_NAMES },
    closed: true,
  },
  {
    // `Graphics3D(Line(points), …)`: a curve in space, its points the value of an expression the page
    // evaluates. The rest of Wolfram's `Graphics3D` has no drawer yet.
    head: "Graphics3D",
    tag: "graphics-3d-box",
    attributes: (ops): Record<string, string> => {
      // A lone `Line(points)` is a curve whose points the page evaluates; anything else is read as written.
      const line = headOf(ops[0]) === "Line" && opsOf(ops[0]).length === 1 ? opsOf(ops[0])[0] : undefined;
      if (line !== undefined) return { value: epsil(line) };
      return ops[0] === undefined ? {} : { primitives: mathJson(ops[0]) };
    },
    options: {
      ...GRAPHICS_3D_OPTIONS,
      ...SPACE_VIEW_NAMES,
      // Ours: where along the curve the clock's marker is pinned, from 0 to 1.
      Phase: "phase",
      // `Torus -> (2, 1)`: the tube the curve lies on, faintly behind it.
      Torus: (value: Json): Record<string, string> => {
        const parts = tupleOf(value);
        return parts?.length === 2 ? { torus: parts.map(epsil).join(",") } : {};
      },
      Closed: (value: Json): Record<string, string> => ({ closed: isOff(value) ? "false" : "true" }),
      Clock: (value: Json): Record<string, string> => ({ clock: isOff(value) ? "false" : "true" }),
    },
    closed: true,
  },
];

const SETTINGS_BY_HEAD = new Map([...PLOT_SETTINGS, ...GRAPHICS_3D_SETTINGS].map((p) => [p.head, p]));

/** `Chart`'s member for settings that name none (or `auto`): the data's shape picks it. */
function chosenType(settings: Record<string, string>): Record<string, string> {
  if (settings["type"] && settings["type"] !== "auto") return settings;
  let data: unknown;
  try {
    data = JSON.parse(settings["data"] ?? "null");
  } catch {
    data = undefined;
  }
  return { ...settings, type: chooseChartType(data, { labels: settings["labels"] !== undefined }) };
}

/** A `Chart` with its member chosen. An array plot's cells are values on the gradient, so a `ChartStyle` scheme is said there. */
function chartSettings(
  settings: Record<string, string>,
  options: Readonly<Record<string, Json>>,
): Record<string, string> {
  const chosen = chosenType(settings);
  const style = options["ChartStyle"];
  const { discrete, ...rest } = chosen;
  if (discrete === undefined || style === undefined || chosen["type"] !== "array") return chosen;
  const said = unread("ChartStyle", style, "an array plot's cells take the gradient, which ColorFunction names");
  return { ...rest, [OPTION_ISSUES]: [rest[OPTION_ISSUES], said[OPTION_ISSUES]].filter(Boolean).join("\n") };
}

/**
 * A plot or chart head's settings: the attributes its sampling or its data reads, from the
 * expression as written. A `Chart` names its member (`type`), chosen from the data if the
 * expression does not.
 */
export function plotSettingsOf(expr: Json): Record<string, string> | undefined {
  const head = headOf(expr);
  const symbol = head === undefined ? undefined : SETTINGS_BY_HEAD.get(head);
  if (symbol === undefined) return undefined;
  if (GRAPH_HEADS.includes(symbol.head)) return graphSettingsOf(symbol, expr);
  if (symbol.head === "TreeGraph" && !isDictionary(opsOf(expr)[0])) return treeSettingsOf(symbol, expr);
  if (symbol.head === "Dendrogram" && !isDictionary(opsOf(expr)[0])) return clusterSettingsOf(symbol, expr);
  const { ops, options } = optionsOf(expr);
  const lowered = { ...symbol.fixed, ...symbol.attributes(ops), ...settingsOf(lowerSettings(symbol, options, ops)) };
  const settings = FIELD_HEADS.includes(symbol.head) ? withFrameIssues(lowered, options) : lowered;
  const undrawn = Object.hasOwn(FIELD_DRAWS, symbol.head) ? fieldInputIssue(symbol.head, ops[0]) : undefined;
  if (undrawn !== undefined) return withDeclinedInput(symbol.head, settings, undrawn);
  if (head === "Dendrogram") {
    const { [LINKAGE]: linkage, [DISTANCE]: distance, ...rest } = settings;
    const oriented = orientationOf(ops.slice(1));
    const said = [
      ...(linkage === undefined
        ? []
        : [`ClusterDissimilarityFunction -> "${linkage}" is read for data; a merge tree has its heights`]),
      ...(distance === undefined
        ? []
        : [`DistanceFunction -> ${distance} is read for data; a merge tree has its heights`]),
      ...oriented.said,
    ];
    const issues = [rest[OPTION_ISSUES], ...said.map((s) => `Dendrogram: ${s}`)].filter(Boolean);
    return { ...rest, ...oriented.settings, ...(issues.length > 0 && { [OPTION_ISSUES]: issues.join("\n") }) };
  }
  if (head === "ArrayPlot") return withTileIssues(settings, options);
  if (head === "TreeGraph") {
    const { [ROOT_VERTEX]: root, ...rest } = settings;
    const tree = treeNodeOf(toJsonData(ops[0]!));
    const named = tree && namedTree(tree);
    // A dictionary gives no weights and no list of edges: the plot's go by the order its children are written in.
    const weighed = withEdgeWeights(rest, options, undefined, named ?? { vertices: [], edges: [] });
    if (rest[EDGE_WEIGHTS] !== undefined)
      spellLabels(
        rest,
        named?.edges.map(([a, b]): EdgeKey => [a, b]),
      );
    const said = [
      ...(root === undefined
        ? []
        : [`RootVertex -> ${root} is read for a tree written as edges; a dictionary's root is its top`]),
      ...strayRules(rest, named),
      ...weighed,
    ].map((s) => `${symbol.head}: ${s}`);
    return said.length === 0
      ? rest
      : { ...rest, [OPTION_ISSUES]: [rest[OPTION_ISSUES], ...said].filter(Boolean).join("\n") };
  }
  if (head === "ContourPlot" && settings["field"] === "curves") return withCurveIssues(settings, options);
  return head === "Chart" ? chartSettings(settings, options) : settings;
}

/**
 * A graph plot's settings. Its first argument is always the graph, though a list of rules would
 * read as options.
 */
function graphSettingsOf(symbol: VisualSymbol, expr: Json): Record<string, string> {
  const [first, ...trailing] = opsOf(expr);
  const { ops, options } = optionsOf([symbol.head, ...trailing] as unknown as Json);
  const { [ROOT_VERTEX]: root, ...plain } = settingsOf(lowerSettings(symbol, options));
  // A layered plot is directed; `GraphPlot` reads bare rules as undirected, as Wolfram does.
  const read = readGraph(first, symbol.head === "LayeredGraphPlot" || plain["directed"] !== undefined, toJsonData);
  const { settings: lowered, said: own } = withOwnStyling(plain, options, read.written);
  const rooted = rootIn(root, read.data);
  const drawn = graphOf(read.data);
  // A layered plot's edges are arrows unless written undirected; a graph plot's are where `directed` says.
  const directed = symbol.head === "LayeredGraphPlot" ? undefined : lowered["directed"] !== undefined;
  const named = drawn && namedGraph(drawn, directed);
  const weighed = withEdgeWeights(lowered, options, read.written, named);
  const said = [...read.notes, ...own, ...weighed, ...(read.problem ? [read.problem] : []), ...rooted.said];
  if (ops.length > 0) said.push(`${ops.map((op) => epsil(op)).join(", ")}: not read`);
  if (lowered["directed"] !== undefined && headOf(first) === "Graph")
    said.push("DirectedEdges reads the rules of a list; a Graph's edges already have their direction");
  said.push(...strayRules(lowered, named));
  const issues = [lowered[OPTION_ISSUES], ...said.map((s) => `${symbol.head}: ${s}`)].filter(Boolean);
  return {
    ...symbol.fixed,
    ...(read.data !== undefined && { data: JSON.stringify(read.data) }),
    ...lowered,
    ...(rooted.root !== undefined && { [ROOT_VERTEX]: rooted.root }),
    ...(read.problem !== undefined && { "graph-problem": read.problem }),
    ...(issues.length > 0 && { [OPTION_ISSUES]: issues.join("\n") }),
  };
}

/** A `"RootVertex"` kept where it names a vertex of the graph read; one that names none is said. */
function rootIn(root: string | undefined, data: GraphReading["data"]): { root?: string; said: string[] } {
  const graph = graphOf(data);
  if (root === undefined || graph === undefined) return { said: [] };
  return collectNodes(graph).includes(root) ? { root, said: [] } : { said: [`RootVertex -> ${root} is not a vertex`] };
}

const isDictionary = (node: Json | undefined): boolean =>
  node !== undefined && (headOf(node) === "Dictionary" || (node as { dict?: unknown }).dict !== undefined);

/** The tree a first argument that is no dictionary spells, or why there is none. */
function treeReadingOf(first: Json | undefined): GraphReading {
  if (first === undefined) return { problem: "there is no tree to draw", notes: [] };
  if (headOf(first) !== "List" && headOf(first) !== "Graph")
    return { problem: `${epsil(first)} is not a tree; give a list of edges, Graph(…) or {label, children}`, notes: [] };
  return readGraph(first, true, toJsonData);
}

/** An element a `Dendrogram` clusters as a point: a number, or a vector of numbers. */
function pointOf(element: Json): { point: number[]; vector: boolean } | undefined {
  const n = realOf(element);
  if (n !== undefined) return { point: [n], vector: false };
  if (headOf(element) !== "List" && headOf(element) !== "Tuple") return undefined;
  const point = opsOf(element).map(realOf);
  return point.length > 0 && point.every((v) => v !== undefined)
    ? { point: point as number[], vector: true }
    : undefined;
}

/**
 * The points a `Dendrogram`'s data gives and the label each leaf takes, or why it gives none. Data
 * is a list of elements, each a number or each a vector of one length; `element -> label` in the
 * list, or `elements -> labels` around it, names a leaf, which is else its element as written.
 */
function clusterDataOf(first: Json | undefined): { points: number[][]; labels: string[] } | { problem: string } {
  if (first === undefined) return { problem: "there is no data to cluster" };
  const [data, names] = isRule(first) ? opsOf(first) : [first, undefined];
  if (data === undefined || headOf(data) !== "List")
    return {
      problem: `${epsil(first)} is not data; give a list of numbers or of vectors, or {label, height, children}`,
    };
  const paired = opsOf(data).map((op): [Json, Json | undefined] => {
    const [element, label] = names === undefined && isRule(op) ? opsOf(op) : [op, undefined];
    return [element ?? op, label];
  });
  if (names !== undefined) {
    if (headOf(names) !== "List" || opsOf(names).length !== paired.length)
      return { problem: `${epsil(names)} is not a label for each of the ${paired.length} elements` };
    for (const [i, label] of opsOf(names).entries()) paired[i]![1] = label;
  }
  if (paired.length === 0) return { problem: "there is no data to cluster" };
  if (paired.length > CLUSTER_LIMIT)
    return { problem: `${paired.length} elements are more than the ${CLUSTER_LIMIT} clustered` };
  const points: number[][] = [];
  let vector: boolean | undefined;
  for (const [element] of paired) {
    const read = pointOf(element);
    if (read === undefined) return { problem: `${epsil(element)} is not a number or a vector of numbers` };
    if ((vector ?? read.vector) !== read.vector || (points[0] ?? read.point).length !== read.point.length)
      return { problem: "the elements are not all numbers, or all vectors of one length" };
    vector = read.vector;
    points.push(read.point);
  }
  return { points, labels: paired.map(([element, label]) => vertexOf(label ?? element)) };
}

/**
 * The settings of a `Dendrogram` of data, as Wolfram's takes it: the merge tree of its hierarchical
 * clustering. Data that does not cluster is said in place of the figure.
 */
function clusterSettingsOf(symbol: VisualSymbol, expr: Json): Record<string, string> {
  const [first, ...trailing] = opsOf(expr);
  const { ops, options } = optionsOf([symbol.head, ...trailing] as unknown as Json);
  const { [LINKAGE]: linkage, [DISTANCE]: distance, ...lowered } = settingsOf(lowerSettings(symbol, options));
  const read = clusterDataOf(first);
  const problem = "problem" in read ? read.problem : undefined;
  const tree =
    "problem" in read
      ? undefined
      : clusterTree(read.points, read.labels, linkage as Linkage | undefined, distance as Distance | undefined);
  const oriented = orientationOf(ops);
  const said = [...(problem === undefined ? [] : [problem]), ...oriented.said];
  const issues = [lowered[OPTION_ISSUES], ...said.map((s) => `${symbol.head}: ${s}`)].filter(Boolean);
  return {
    ...symbol.fixed,
    ...(tree && { data: JSON.stringify(tree) }),
    ...lowered,
    ...oriented.settings,
    ...(problem !== undefined && { "graph-problem": problem }),
    ...(issues.length > 0 && { [OPTION_ISSUES]: issues.join("\n") }),
  };
}

/**
 * The settings of a tree written as its edges, as Wolfram's `TreeGraph` takes it: the nested tree
 * hung from its root. What is no tree is said in place of the figure.
 */
function treeSettingsOf(symbol: VisualSymbol, expr: Json): Record<string, string> {
  const [first, ...trailing] = opsOf(expr);
  const { ops, options } = optionsOf([symbol.head, ...trailing] as unknown as Json);
  const { [ROOT_VERTEX]: root, ...plain } = settingsOf(lowerSettings(symbol, options));
  const read = treeReadingOf(first);
  const { settings: lowered, said: own } = withOwnStyling(plain, options, read.written);
  const written = graphOf(read.data);
  const weighed = withEdgeWeights(lowered, options, read.written, written && namedGraph(written));
  spellLabels(lowered, written?.edges);
  const rooted = rootIn(root, read.data);
  const tree = read.data && treeOfGraph(read.data, rooted.root);
  const problem = read.problem ?? (tree ? undefined : "the edges do not make a tree: connected, with no cycle");
  const said = [...read.notes, ...own, ...weighed, ...(problem ? [problem] : []), ...rooted.said];
  if (ops.length > 0) said.push(`${ops.map((op) => epsil(op)).join(", ")}: not read`);
  said.push(...strayRules(lowered, tree && namedTree(tree)));
  const issues = [lowered[OPTION_ISSUES], ...said.map((s) => `${symbol.head}: ${s}`)].filter(Boolean);
  return {
    ...symbol.fixed,
    ...(tree && { data: JSON.stringify(tree) }),
    ...lowered,
    ...(problem !== undefined && { "graph-problem": problem }),
    ...(issues.length > 0 && { [OPTION_ISSUES]: issues.join("\n") }),
  };
}

/** The options of an `ArrayPlot` that rule, mix and bound the tiles of a table, which a matrix of numbers has none of. */
const TILE_OPTIONS = ["ColorRules", "ColorMixing", "BoundaryStyle"] as const;

/**
 * `settings` with an issue for each tile option an `ArrayPlot` of a literal matrix was given: the
 * matrix is drawn by its values and `ColorFunction`, so they are said, not drawn.
 */
function withTileIssues(
  settings: Record<string, string>,
  options: Readonly<Record<string, Json>>,
): Record<string, string> {
  let data: unknown;
  try {
    data = JSON.parse(settings["data"] ?? "null");
  } catch {
    return settings;
  }
  if (!Array.isArray(data) || !data.every(Array.isArray)) return settings;
  const said = TILE_OPTIONS.filter((name) => options[name] !== undefined).map((name) =>
    unread(name, options[name]!, "a matrix of numbers has no tiles to rule, mix or bound; it takes ColorFunction"),
  );
  if (said.length === 0) return settings;
  const issues = [settings[OPTION_ISSUES], ...said.map((s) => s[OPTION_ISSUES])].filter(Boolean);
  return { ...settings, [OPTION_ISSUES]: issues.join("\n") };
}

const NO_VALUES = "an equation's curve has no values to color; ContourStyle sets its color";
const isWord = (value: Json | undefined, ...words: string[]): boolean =>
  value !== undefined && words.includes(symOf(value) ?? "");

/**
 * What a `ContourPlot` of an equation leaves unread, its curve being the one level 0 in a color of its own: the
 * option, the settings it writes, and whether a value asks for nothing the curve lacks (`quiet`, of the value as
 * written and as the first setting).
 */
const CURVES_UNREAD: readonly {
  option: string;
  keys: readonly string[];
  quiet?: (value: Json | undefined, setting: string | undefined) => boolean;
  why: string;
}[] = [
  {
    option: "Contours",
    keys: ["contours"],
    quiet: (value) => isWord(value, "Automatic"),
    why: "an equation is drawn as the one curve where it holds",
  },
  {
    option: "PlotLegends",
    keys: ["legend"],
    quiet: (_value, setting) => setting === "false",
    why: "an equation's curve has no values for a color bar to key",
  },
  {
    option: "ColorFunction",
    keys: ["gradient", "reverse", "color-function", "color-function-kind", "color-function-vars"],
    quiet: (value) => isWord(value, "Automatic", "None"),
    why: NO_VALUES,
  },
  { option: "ColorFunctionScaling", keys: ["color-scaling"], why: NO_VALUES },
];

/**
 * `settings` of a `ContourPlot` of an equation without what its curves leave unread (`CURVES_UNREAD`), and an issue
 * for each such option that asked for something.
 */
function withCurveIssues(
  settings: Record<string, string>,
  options: Readonly<Record<string, Json>>,
): Record<string, string> {
  const read = { ...settings };
  const said: string[] = [];
  for (const { option, keys, quiet, why } of CURVES_UNREAD) {
    const written = keys.filter((key) => read[key] !== undefined);
    if (written.length === 0) continue;
    const value = options[option];
    if (!quiet?.(value, read[keys[0]!]))
      said.push(value === undefined ? `${option}: ${why}` : unread(option, value, why)[OPTION_ISSUES]!);
    for (const key of written) delete read[key];
  }
  if (said.length === 0) return read;
  return { ...read, [OPTION_ISSUES]: [read[OPTION_ISSUES], ...said].filter(Boolean).join("\n") };
}

/** An `Epilog` or `Prolog` as written (Epsil), read to the primitives it draws; undefined when it does not read. */
export function marksOfText(written: string): readonly Primitive[] | undefined {
  const { json, errors } = parseExpression(written);
  return errors.length > 0 ? undefined : primitivesOf(plainJson(json as never) as never);
}

export type { PlaneLayer };

/** What a plot's (or a `Show`'s) options said that the lowering could not read, one message each. */
export function optionIssuesOf(expr: Json): string[] {
  const show = planeShowOf(expr);
  const all = show
    ? [...show.layers.map((layer) => layer.settings), show.frame]
    : [plotSettingsOf(expr) ?? graphics3dSettingsOf(expr) ?? complexPlotSettingsOf(expr)];
  return all.flatMap((settings) => settings?.[OPTION_ISSUES]?.split("\n") ?? []);
}

/**
 * A `Show` of plots and graphics: its layers in order, and the frame's settings its own options give
 * (they stand over the first layer's, as in Wolfram). Undefined when a layer is not of the plane.
 */
export function planeShowOf(expr: Json): PlaneShow | undefined {
  if (headOf(expr) !== "Show") return undefined;
  const { ops, options } = optionsOf(flattenShow(expr) as Json);
  const layers: PlaneLayer[] = [];
  for (const op of ops) {
    const head = headOf(op);
    const settings = head !== undefined && PLANE_LAYER_HEADS.includes(head) ? plotSettingsOf(op) : undefined;
    if (head === undefined || settings === undefined) return undefined;
    layers.push({ head, settings });
  }
  if (layers.length === 0) return undefined;
  const rules = { options: { ...FRAME_OPTIONS, AxesLabel: axesLabel, FrameLabel: frameLabel } };
  return { layers, frame: settingsOf(lowerOptions(rules, options)) };
}

/** Why a figure's text does not read, a line for each diagnostic; empty when it parses. */
export function syntaxIssuesOf(text: string): string[] {
  return parseExpression(text).diagnostics.map(describeDiagnostic);
}

/**
 * What a plot element (`<graphics-box value>`) makes of its text: the expression as plain MathJSON
 * and its settings, or undefined when the text does not parse or is no plot head of the plane.
 */
export function plotOfText(text: string): { json: Json; settings: Record<string, string> } | undefined {
  const { json, errors } = parseExpression(text);
  if (errors.length > 0) return undefined;
  const plain = plainJson(json as never) as Json;
  // A figure in space has settings too, and they are `<graphics-3d-box>`'s to draw.
  if (GRAPHICS_3D_HEADS.includes(headOf(plain) ?? "")) return undefined;
  // A `Show` of plots and graphics has no settings of its own: its layers carry theirs (`planeShowOf`).
  const settings = plotSettingsOf(plain) ?? (planeShowOf(plain) && {});
  return settings && { json: plain, settings };
}

/** Where a figure is drawn: the plane (`<graphics-box>`) or space (`<graphics-3d-box>`). */
export type FigureKind = "plane" | "space";

const FIGURES: Readonly<Record<FigureKind, { readonly noun: string; readonly heads: readonly string[] }>> = {
  plane: { noun: "a plot", heads: [...PLOT_SETTINGS.map((symbol) => symbol.head), "Show"] },
  space: { noun: "a figure in space", heads: GRAPHICS_3D_HEADS },
};

const WRITTEN_LIMIT = 24;

/** `text` as a reader's line names it: a call by its head as typed (`Plott(…)`), anything else clipped. */
function writtenOf(text: string, json: Json): string {
  const typed = /^\s*([A-Za-z_$][\w$]*)\s*\(/.exec(text)?.[1];
  // `Sin(x) + 1` opens with a call and is none: its head is `Add`.
  if (typed !== undefined && typed.toLowerCase() === headOf(json)?.toLowerCase()) return `${typed}(…)`;
  const trimmed = text.trim();
  return trimmed.length > WRITTEN_LIMIT ? `${trimmed.slice(0, WRITTEN_LIMIT)}…` : trimmed;
}

/**
 * Why a figure's element of `kind` draws nothing from `text`: each diagnostic when it does not parse, else that
 * it is no figure of that kind, then the heads that are. Empty when the element draws it.
 */
export function figureIssuesOf(text: string, kind: FigureKind): string[] {
  const syntax = syntaxIssuesOf(text);
  if (syntax.length > 0) return syntax;
  if ((kind === "plane" ? plotOfText : graphics3dOfText)(text) !== undefined) return [];
  const { noun, heads } = FIGURES[kind];
  const plain = plainJson(parseExpression(text).json as never) as Json;
  // A `Show` is of the plane only when each of its layers is.
  const layer =
    kind === "plane" && headOf(plain) === "Show"
      ? optionsOf(plain).ops.find((op) => !PLANE_LAYER_HEADS.includes(headOf(op) ?? ""))
      : undefined;
  return layer === undefined
    ? [`${writtenOf(text, plain)} is not ${noun}`, `${noun} is one of ${heads.join(", ")}`]
    : [
        `${writtenOf(epsil(layer), layer)} is not a layer of a Show`,
        `a layer is one of ${PLANE_LAYER_HEADS.join(", ")}`,
      ];
}

/** Why a parametric head draws no legend: its key is of heights, drawn where a gradient colors the surface by height. */
const NO_PARAMETRIC_LEGEND =
  "a parametric surface has a key of its heights only where ColorFunction names a gradient and no PlotStyle is set; a curve has none";

/** The heads that draw no legend and read other options by name, with why: `PlotLegends` is no option of theirs. */
const NO_LEGEND: Readonly<Record<string, string>> = {
  RegionPlot: "a region is one fill, with no values for a legend to key",
  ComplexPlot3D: "the surface is colored by the argument, with no height for a legend to key",
  ListPointPlot3D: "points have no surface for a height legend to key",
  ParametricPlot3D: NO_PARAMETRIC_LEGEND,
  RevolutionPlot3D: NO_PARAMETRIC_LEGEND,
  SphericalPlot3D: NO_PARAMETRIC_LEGEND,
};

/** Whether a parametric head's settings are a surface (two parameters) a gradient colors by height. */
const coloredByHeight = (settings: Readonly<Record<string, string>>): boolean =>
  (settings["vvar"] !== undefined || settings["v-domain"] !== undefined) &&
  settings["gradient"] !== undefined &&
  settings["color-function"] === undefined &&
  settings["plot-style"] === undefined;

/**
 * A head's options lowered, the two `ViewPoint` replaced said where a figure in space is given them, and a
 * `PlotLegends` that asks for a legend said where the head draws none (`NO_LEGEND`); one that asks for none is read.
 * A parametric surface colored by height (`ops` say it is a surface) draws the height key for `True` and `Automatic`.
 */
function lowerSettings(
  symbol: VisualSymbol,
  options: Readonly<Record<string, Json>>,
  ops: readonly Json[] = [],
): ReturnType<typeof lowerOptions> {
  const retired =
    GRAPHICS_3D_HEADS.includes(symbol.head) && symbol.head !== "ComplexPlot3D"
      ? RETIRED_VIEW_OPTIONS.filter((name) => name in options)
      : [];
  const noLegendWhy = "PlotLegends" in options ? NO_LEGEND[symbol.head] : undefined;
  const skipped = noLegendWhy === undefined ? retired : [...retired, "PlotLegends"];
  const lowered = lowerOptions(
    symbol,
    Object.fromEntries(Object.entries(options).filter(([name]) => !skipped.includes(name))),
  );
  const said = retired.map(
    (name) => `${name} -> ${epsil(options[name]!)}: no option of that name; the view is ViewPoint`,
  );
  if (noLegendWhy !== undefined && !noLegend(options["PlotLegends"]!)) {
    const keyed =
      noLegendWhy === NO_PARAMETRIC_LEGEND &&
      isWord(options["PlotLegends"]!, "True", "Automatic") &&
      coloredByHeight({ ...symbol.attributes(ops), ...lowered.attributes });
    if (keyed) lowered.attributes["color-legend"] = "true";
    else said.push(unread("PlotLegends", options["PlotLegends"]!, noLegendWhy)[OPTION_ISSUES]!);
  }
  return { ...lowered, issues: [...lowered.issues, ...said] };
}

/**
 * A figure in space's settings: the attributes its sampling or its data reads, from the expression
 * as written, or undefined when the head is none. A curve's `value` is its points' expression.
 */
export function graphics3dSettingsOf(expr: Json): Record<string, string> | undefined {
  const head = headOf(expr);
  const symbol = head === undefined || !GRAPHICS_3D_HEADS.includes(head) ? undefined : SETTINGS_BY_HEAD.get(head);
  if (symbol === undefined) return undefined;
  const { ops, options } = optionsOf(expr);
  return { ...symbol.fixed, ...symbol.attributes(ops), ...settingsOf(lowerSettings(symbol, options, ops)) };
}

/** What `<graphics-3d-box value>` makes of its text: the expression as plain MathJSON and its settings, if it is a figure in space. */
export function graphics3dOfText(text: string): { json: Json; settings: Record<string, string> } | undefined {
  const { json, errors } = parseExpression(text);
  if (errors.length > 0) return undefined;
  const plain = plainJson(json as never) as Json;
  const settings = graphics3dSettingsOf(plain);
  return settings && { json: plain, settings };
}

/**
 * `ComplexPlot(f, z)`: a portrait, drawn on the web by `<notatio-complex-plot>`, the WebGL2 producer of
 * the raster it lowers to (`complexPlotSettingsOf` reads the same attributes for the CPU one).
 */
const COMPLEX_PLOT_SYMBOL: VisualSymbol = {
  head: "ComplexPlot",
  tag: "notatio-complex-plot",
  attributes: (ops) => {
    const out: Record<string, string> = {};
    if (ops[0] !== undefined) out.value = epsil(ops[0]);
    const { variable, rect } = complexIterator(ops[1]);
    if (variable) out.var = variable;
    // The view is centered on the rectangle and as tall as its longer side, so a square frame shows all of it.
    if (rect) {
      out.center = `${(rect[0] + rect[1]) / 2},${(rect[2] + rect[3]) / 2}`;
      out.extent = String(Math.max(rect[1] - rect[0], rect[3] - rect[2]));
    }
    return out;
  },
  options: { ColorFunction: colorFunction, Gpu: gpuOption, RegionFunction: complexRegionFunction },
  carriesIssues: true,
};

/** A portrait's settings: the attributes its element reads (`value`, `var`, `extent`, `center`, `mask`, `gradient`, `region-function`), or undefined for another head. */
export function complexPlotSettingsOf(expr: Json): Record<string, string> | undefined {
  if (headOf(expr) !== COMPLEX_PLOT_SYMBOL.head) return undefined;
  const { ops, options } = optionsOf(expr);
  return { ...COMPLEX_PLOT_SYMBOL.attributes(ops), ...settingsOf(lowerOptions(COMPLEX_PLOT_SYMBOL, options)) };
}

/** A plot head as a visual symbol: the whole expression, options and all, in the element's `value`. */
const plotSymbol = (head: string, tag = "graphics-box"): VisualSymbol => ({
  head,
  tag,
  holdsOptions: true,
  attributes: (ops) => ({ value: epsil([head, ...ops] as Json) }),
});

export const VISUAL_SYMBOLS: readonly VisualSymbol[] = [
  ...[...PLOT_HEADS, ...CHART_HEADS].map((head) => plotSymbol(head)),
  ...GRAPHICS_3D_HEADS.map((head) => plotSymbol(head, "graphics-3d-box")),
  {
    // `Show(layer, …, options)`: the layers stay one expression, which the element reads; its
    // options lower to attributes (`Caption` to `caption`) like any plot's.
    head: "Show",
    tag: "graphics-box",
    holdsOptions: true,
    // The height it will take, so the page lays out before the element is defined.
    attributes: (ops) => ({
      value: epsil(["Show", ...ops] as Json),
      // A `Show` of plots and graphics is as tall as a plot, which sizes itself.
      ...(!PLANE_LAYER_HEADS.includes(headOf(opsOf(flattenShow(["Show", ...ops]))[0]) ?? "") && {
        style: `display:block;min-height:${showHeight(ops)}px`,
      }),
    }),
  },
  // A polytope displays as its faces under a camera, as Wolfram's `Polyhedron` displays as
  // `Graphics3D`: `Permutahedron(4)` is `Show(PolytopeFaces(Permutahedron(4)))`.
  ...["Permutahedron", "Simplex", "CrossPolytope", "Hypercube", "Associahedron"].map((head): VisualSymbol => ({
    head,
    tag: "graphics-box",
    attributes: (ops) => ({
      value: epsil([
        "Show",
        ["PolytopeFaces", [head, ...ops]],
        ["Rule", "Selection", ["List"]],
        ["Rule", "SphericalRegion", "True"],
        ["Rule", "ImageSize", ["List", "Automatic", 320]],
      ] as Json),
      style: "display:block;min-height:320px",
    }),
  })),
  // A braid displays as its strand diagram, a level per generator: `Braid(3, [1, -2])` is
  // `Show(StrandDiagram(Braid(3, [1, -2])))`, its strands picked by a click.
  {
    head: "Braid",
    tag: "graphics-box",
    attributes: (ops) => {
      const generators = headOf(ops[1]) === "List" ? opsOf(ops[1]).length : 0;
      const height = Math.min(480, Math.max(160, 60 + 32 * generators));
      return {
        value: epsil([
          "Show",
          ["StrandDiagram", ["Braid", ...ops]],
          ["Rule", "Selection", ["List"]],
          ["Rule", "ImageSize", ["List", "Automatic", height]],
        ] as Json),
        style: `display:block;min-height:${height}px`,
      };
    },
  },
  // A combinatorial value draws as the `Show` of its frame layer, with the frame's default rules:
  // `Permutation([3, 1, 2])` is `Show(StrandDiagram(Permutation([3, 1, 2])))`.
  ...Object.entries(VALUE_FRAMES).map(([head, frame]): VisualSymbol => ({
    head,
    tag: "graphics-box",
    when: (ops) => typeof figureLayerOf(frame, plainJson([head, ...ops])) !== "string",
    attributes: (ops) => ({
      value: epsil([
        "Show",
        [frame, [head, ...ops]],
        ["Rule", "ImageSize", ["List", "Automatic", FRAME_HEIGHT[frame]]],
      ] as Json),
      style: `display:block;min-height:${FRAME_HEIGHT[frame]}px`,
    }),
  })),
  COMPLEX_PLOT_SYMBOL,
  {
    head: "CollectionTable",
    tag: "notatio-collection-table",
    // The collection as a reader will see and retype it: `NonNegativeIntegers`, not Epsil's lowercase spelling.
    attributes: (ops): Record<string, string> =>
      ops[0] === undefined ? {} : { expr: serializeExpression(ops[0], { libraryNames: "mathjson" }) },
  },
  {
    // `Manipulate(body, (a, 0, 5), …)`: the controls become `params`, and the body is a
    // child whose parameters are wildcards -- `_a` -- which is how the component binds
    // a slot (see `captureTemplates`).
    head: "Manipulate",
    tag: "notatio-manipulate",
    prose: true,
    attributes: (ops): Record<string, string> => {
      const { controls, inferred: plot } = manipulateParts(ops);
      if (controls.length === 0) return {};
      const inferred = controls.filter((c) => c.inferred).map((c) => c.name);
      return {
        params: controls.map((c) => c.params).join("; "),
        ...(inferred.length > 0 && { infer: inferred.join(",") }),
        // What the plot was inferred from: the element chooses again once it has an engine.
        ...(plot && { "plot-of": epsil(plot.body), "plot-axes": plot.axes.join(",") }),
      };
    },
    children: (ops) => {
      const { body, controls } = manipulateParts(ops);
      return body === undefined ? [] : [slotted(body, new Set(controls.map((c) => c.name)))];
    },
  },
  {
    // `TestResultObject(KeyValuePair("Outcome", …), …)` -- `VerificationTest`'s return
    // value (`@notatio/evaluation`). Every operand is a `KeyValuePair`, so
    // `optionsOf` (called generically in `render`, below) treats the whole thing as
    // OPTIONS, not positional operands -- this symbol has no `attributes(ops)` of its
    // own, only the option map. `Outcome`/`Input`/`TestID` need no override: their
    // default kebab-cased attribute (`outcome`, `input`, `test-id`) is already right,
    // and the default option text (a string bare, else Epsil) is already what the
    // component wants. `ExpectedOutput`/`ActualOutput` rename to `expected`/`actual`
    // and drop the `Missing` sentinel `declare.ts` fills the gap with; `time` is
    // Wolfram's `AbsoluteTiming`-style name for `AbsoluteTimeUsed`.
    head: "TestResultObject",
    tag: "notatio-test-result-object",
    attributes: () => ({}),
    options: {
      ExpectedOutput: (value): Record<string, string> => (symOf(value) === "Missing" ? {} : { expected: epsil(value) }),
      ActualOutput: (value): Record<string, string> => (symOf(value) === "Missing" ? {} : { actual: epsil(value) }),
      AbsoluteTimeUsed: (value): Record<string, string> => ({ time: epsil(value) }),
    },
  },
];

function vectorField(ops: readonly Json[]): Record<string, string> {
  const out: Record<string, string> = {};
  const field = ops[0];
  if (field !== undefined) {
    const parts = tupleOf(field) ?? [];
    if (parts.length === 2) {
      out.u = epsil(parts[0]);
      out.v = epsil(parts[1]);
    } else out.field = epsil(field);
  }
  const x = iterator(ops[1]);
  const y = iterator(ops[2]);
  if (x.variable) out.xvar = x.variable;
  if (x.range) out.xrange = x.range;
  if (y.variable) out.yvar = y.variable;
  if (y.range) out.yrange = y.range;
  return out;
}

// --- the controls -----------------------------------------------------------------
//
// A control's first argument names the variable it binds -- `Slider(k, (0, 5))` -- or
// carries its starting value too, `Slider((k, 2), (0, 5))`, the way a Manipulate
// parameter does. The rest are the control's own: a range tuple, a list of entries.

/** A control over a range: name, start, and `(min, max, step)`. */
const ranged = (head: string, tag: string, extra: Record<string, string> = {}): VisualSymbol => ({
  head,
  tag,
  fixed: extra,
  control: "ranged",
  attributes: rangedAttributes,
});

/** A control over a list of entries: name, start, and the entries. */
const listed = (head: string, tag: string, extra: Record<string, string> = {}): VisualSymbol => ({
  head,
  tag,
  fixed: extra,
  control: "listed",
  attributes: listedAttributes,
});

/** A control over a point: name, start `(x, y)`, and the corners `((x0, y0), (x1, y1))`. */
const planar = (head: string, tag: string): VisualSymbol => ({
  head,
  tag,
  control: "planar",
  attributes: planarAttributes,
});

/** A control that binds a value with no range to speak of: a checkbox, a color, a field. */
const simple = (head: string, tag: string): VisualSymbol => ({
  head,
  tag,
  control: "simple",
  attributes: simpleAttributes,
});

export const CONTROL_SYMBOLS: readonly VisualSymbol[] = [
  ranged("Slider", "slider-box"),
  ranged("VerticalSlider", "slider-box", { axis: "y" }),
  ranged("Animator", "animator-box"),
  ranged("Knob", "knob-box"),
  { ...ranged("IntervalSlider", "interval-slider-box"), control: "interval", attributes: intervalAttributes },
  planar("Slider2D", "slider-2d-box"),
  listed("SetterBar", "setter-bar-box"),
  listed("RadioButtonBar", "radio-button-bar-box"),
  listed("TogglerBar", "toggler-bar-box"),
  listed("Toggler", "toggler-box"),
  listed("PopupMenu", "popup-menu-box"),
  listed("ListPicker", "list-picker-box"),
  simple("Checkbox", "checkbox-box"),
  simple("ColorSlider", "color-setter-box"),
  simple("InputField", "input-field-box"),
  { ...planar("Locator", "locator-box"), control: "locator", attributes: locatorAttributes },
  {
    head: "Dynamic",
    tag: "dynamic-box",
    attributes: (ops): Record<string, string> => (ops[0] === undefined ? {} : { value: epsil(ops[0]) }),
  },
];

export const CONTROL_HEADS = new Set(CONTROL_SYMBOLS.filter((c) => c.head !== "Dynamic").map((c) => c.head));

// --- layout ---------------------------------------------------------------------------

/** A form's name as the cell's `in-form` / `out-form` take it: `TeXForm` is `tex`. */
const FORM_IDS: Readonly<Record<string, string>> = {
  StandardForm: "standard",
  TraditionalForm: "traditional",
  InputForm: "input",
  MatrixForm: "matrix",
  TreeForm: "tree",
  MathJSON: "full",
  TeXForm: "tex",
  AsciiMathForm: "asciimath",
  MathMLForm: "mathml",
  WolframFullForm: "wolfram",
  JavaScriptForm: "javascript",
};
const formId = (value: Json): string | undefined => {
  const name = strOf(value) ?? symOf(value);
  return name === undefined ? undefined : (FORM_IDS[name] ?? name);
};

// `DynamicModule(body)`'s children: a plain body renders as the module's one child; a
// `List` of `Cell`s -- the transcript configuration -- renders each cell as its own
// child, in document order, so `<dynamic-module-box>` sees the same light-DOM shape
// whether it was authored as markup or lowered from this expression.
const dynamicModuleChildren = (ops: readonly Json[]): Json[] =>
  ops[0] === undefined ? [] : (tupleOf(ops[0]) ?? [ops[0]]);

/**
 * `TrackedSymbols -> All | Automatic | True | {a, b}` -- Wolfram's option name for the
 * capability that makes a `DynamicModule` reactive (https://github.com/enumeratio/notatio/wiki/Rendering-Environments's
 * companion, `tracked-symbols.ts`): every cell that reads a changed tracked symbol
 * re-evaluates, transitively, instead of the module staying a plain top-to-bottom
 * transcript. Normalised to one attribute, `tracked-symbols`, so the element parses it
 * without walking Epsil again: `"all"` for `All`/`Automatic`/`True`, else a
 * comma-joined symbol list. `False` (or the option simply absent) leaves the attribute
 * unset -- the default, non-reactive configuration.
 */
const trackedSymbolsOption = (value: Json): Record<string, string> => {
  const sym = symOf(value);
  if (sym === "All" || sym === "Automatic" || sym === "True") return { "tracked-symbols": "all" };
  if (sym === "False") return {};
  const names = tupleOf(value)
    ?.map((v) => symOf(v))
    .filter((n): n is string => n !== undefined);
  return names && names.length > 0 ? { "tracked-symbols": names.join(",") } : {};
};

/**
 * `Evaluator -> "Local" | "Worker"` -- Wolfram's own option name, borrowed from
 * `Dynamic` (https://github.com/enumeratio/notatio/wiki/Computation): which kernel a `DynamicModule`'s cells evaluate
 * against. `"Local"` (the default, and anything not recognised as `"Worker"`) leaves
 * the attribute unset -- today's in-page evaluation; `"Worker"` sets it, routing
 * evaluation to the module's own `@notatio/evaluation/browser` session instead
 * (`dynamic-module-box.ts`'s `evaluateRemote`).
 */
const evaluatorOption = (value: Json): Record<string, string> => {
  const sym = symOf(value);
  return sym === "Worker" ? { evaluator: "worker" } : {};
};

export const LAYOUT_SYMBOLS: readonly VisualSymbol[] = [
  {
    // `DynamicModule(body)` -- an explicit scope over its subtree. The bindings live in
    // the controls inside it, so it takes no arguments of its own; `TrackedSymbols` and
    // `Evaluator` are its options.
    head: "DynamicModule",
    tag: "dynamic-module-box",
    prose: true,
    attributes: () => ({}),
    children: dynamicModuleChildren,
    options: { TrackedSymbols: trackedSymbolsOption, Evaluator: evaluatorOption },
  },
  {
    // `Notebook(cells)` -- Wolfram's name for the transcript configuration: a
    // `DynamicModule` whose body is a `List` of `Cell`s, evaluated in document order in
    // one shared scope. Same tag, same lowering (`TrackedSymbols`/`Evaluator`
    // included); the element tells the two apart by what is actually inside it
    // (`notatio-cell` children) and whether `tracked-symbols` is set, not by which
    // head named it.
    head: "Notebook",
    tag: "dynamic-module-box",
    prose: true,
    attributes: () => ({}),
    children: dynamicModuleChildren,
    options: { TrackedSymbols: trackedSymbolsOption, Evaluator: evaluatorOption },
  },
  {
    // `Cell(expr)`: an In/Out pair -- the held expression as the input, its value as the
    // output. The forms pick the editor and the rendering; `Expected` is the assertion.
    head: "Cell",
    tag: "notatio-cell",
    attributes: (ops): Record<string, string> => (ops[0] === undefined ? {} : { value: epsil(ops[0]) }),
    options: {
      InForm: (value): Record<string, string> => {
        const id = formId(value);
        return id === undefined ? {} : { "in-form": id };
      },
      OutForm: (value): Record<string, string> => {
        const id = formId(value);
        return id === undefined ? {} : { "out-form": id };
      },
      // The cell compares plain MathJSON (`2`, not `{"num":"2"}`); parser bookkeeping is not part of the value.
      Expected: (value) => ({
        expect: JSON.stringify(plainJson(value), (key, v: unknown) => (key === "sourceOffsets" ? undefined : v)),
      }),
    },
  },
];

/** An option's value as attribute text: a string bare, `True` as `true`, the rest Epsil. */
function optionText(value: Json): string | undefined {
  const sym = symOf(value);
  if (sym === "True") return "true";
  if (sym === "False") return undefined;
  return strOf(value) ?? epsil(value);
}

/**
 * Lower a head's options (`optionsOf`) into attributes -- and, for a value that is
 * itself something that draws, a slotted child, since an attribute whose value is a
 * node IS a named child. Graphics primitives (`Epilog -> Point((0, 0))`) stay text:
 * the component parses them in its own coordinates.
 *
 * A brace set is unordered -- the engine sorts its elements -- so a rule that reads a position
 * or a pair can't take one. A rule that reads nothing from a set leaves an `issues` entry that
 * names the option, for a host to show; a set a rule does read (`PlotRange -> {-1, 1}`) is not one.
 */
export function lowerOptions(
  symbol: (Pick<VisualSymbol, "options"> & Partial<Pick<VisualSymbol, "head" | "closed">>) | undefined,
  options: Readonly<Record<string, Json>>,
): { attributes: Record<string, string>; children: Rendering[]; issues: string[] } {
  const attributes: Record<string, string> = {};
  const children: Rendering[] = [];
  const issues: string[] = [];
  for (const [name, value] of Object.entries(options)) {
    // `Reverse` shares its name with a head; a reversed gradient is `ColorData([name, "Reverse"])`.
    if (name === "Reverse") {
      issues.push(
        unread(name, value, 'retired; write ColorFunction -> ColorData(["Name", "Reverse"])')[OPTION_ISSUES]!,
      );
      continue;
    }
    const rule = symbol?.options?.[name];
    if (typeof rule === "function") {
      const { [OPTION_ISSUES]: own, ...read } = rule(value, symbol?.head);
      if (own !== undefined) issues.push(own);
      Object.assign(attributes, read);
      if (headOf(value) === "Set" && Object.keys(read).length === 0) {
        issues.push(`${name} -> ${epsil(value)}: a set is unordered, so it is not read; write it as [...] or (...)`);
      }
      continue;
    }
    if (rule === undefined && symbol?.closed) {
      issues.push(`${name} -> ${epsil(value)}: ${symbol.head ?? "this head"} has no option of that name`);
      continue;
    }
    const attr = rule ?? optionAttribute(name);
    const drawn = renderingOf(value);
    if (drawn !== undefined && drawn.tag !== "dynamic-module-box") {
      children.push({ ...drawn, attributes: { ...drawn.attributes, slot: attr } });
      continue;
    }
    const text = optionText(value);
    if (text !== undefined) attributes[attr] = text;
  }
  return { attributes, children, issues };
}

/** The settings' key for what `lowerOptions` could not read; its entries are joined with a newline. */
export const OPTION_ISSUES = "option-issues";

/** Lowered options as settings: the attributes, and any issues under `OPTION_ISSUES`. */
const settingsOf = ({ attributes, issues }: ReturnType<typeof lowerOptions>): Record<string, string> => ({
  ...attributes,
  ...(issues.length > 0 && { [OPTION_ISSUES]: issues.join("\n") }),
});

/**
 * A symbol's options split by who reads them: the `lowerable` ones become attributes (through
 * the symbol's `options` rules), the `held` ones (`holdsOptions`, all but `Variables`) stay rules
 * in the operands its `attributes` writes into `value`. Both the rendering path and the
 * structural one call this, so a `Cell`'s `InForm` and a `Show`'s `Caption` land alike.
 */
export function splitHeldOptions(
  symbol: Pick<VisualSymbol, "holdsOptions">,
  options: Readonly<Record<string, Json>>,
): { lowerable: Record<string, Json>; held: MathJsonExpression[] } {
  if (!symbol.holdsOptions) return { lowerable: { ...options }, held: [] };
  const entries = Object.entries(options);
  return {
    lowerable: Object.fromEntries(entries.filter(([k]) => k === "Variables")),
    held: entries.filter(([k]) => k !== "Variables").map(([k, v]) => ["Rule", k, v] as MathJsonExpression),
  };
}

const ALL_SYMBOLS: readonly VisualSymbol[] = [...VISUAL_SYMBOLS, ...CONTROL_SYMBOLS, ...LAYOUT_SYMBOLS];

const BY_HEAD = new Map(ALL_SYMBOLS.map((s) => [s.head, s]));

/**
 * Heads that hold their contents as source: a `Cell`'s input is what it evaluates itself, and a
 * `Show`'s layers are read by its element as written (its `Locator(_b)` is a handle on `_b`,
 * not a control declaring it), so the page neither binds the controls inside them nor rewrites
 * or pins them.
 */
export const HELD_HEADS: ReadonlySet<string> = new Set(["Cell", "Show"]);

/** The variables the controls in an expression bind. */
export function controlNames(expr: Json, into = new Set<string>()): Set<string> {
  const head = headOf(expr);
  if (head !== undefined && HELD_HEADS.has(head)) return into;
  if (head !== undefined && CONTROL_HEADS.has(head)) {
    const { name } = variable(opsOf(expr)[0]);
    if (name) into.add(name);
  }
  for (const op of opsOf(expr)) controlNames(op, into);
  return into;
}

/**
 * `name` -> `_name` everywhere a control's variable is READ -- but not where a control
 * declares it, which is its first argument. That is what lets `Row([Slider(k, (0, 5)),
 * Dynamic(k^2)])` bind: the slider keeps `k`, the readout gets `_k`.
 */
export function slottedExceptDeclarations(node: Json, names: ReadonlySet<string>): Json {
  const head = headOf(node);
  if (head !== undefined && HELD_HEADS.has(head)) return node;
  if (head !== undefined && CONTROL_HEADS.has(head)) {
    const ops = opsOf(node);
    const rest = ops.slice(1).map((op) => slottedExceptDeclarations(op, names));
    const fn = [head, ...(ops[0] === undefined ? [] : [ops[0]]), ...rest];
    return Array.isArray(node) ? (fn as unknown as Json) : ({ ...(node as object), fn } as Json);
  }
  const sym = symOf(node);
  if (sym !== undefined && names.has(sym)) {
    return typeof node === "string" ? `_${sym}` : ({ ...(node as object), sym: `_${sym}` } as Json);
  }
  if (Array.isArray(node)) {
    return node.map((n) => slottedExceptDeclarations(n as Json, names)) as unknown as Json;
  }
  const fn = (node as { fn?: unknown[] })?.fn;
  if (Array.isArray(fn)) {
    return {
      ...(node as object),
      fn: fn.map((n) => slottedExceptDeclarations(n as Json, names)),
    } as Json;
  }
  return node;
}

/** The visual symbol behind a head, or undefined for a head that typesets. */
export const visualSymbol = (head: string): VisualSymbol | undefined => BY_HEAD.get(head);

/** Every head that draws: the pictures, the controls, the layout. */
export const DRAWING_SYMBOLS: readonly VisualSymbol[] = ALL_SYMBOLS;

/**
 * The rendering of an expression: its head's component with the arguments as attributes,
 * or `undefined` when the expression is mathematics to typeset rather than a picture.
 *
 * An `Image` is a picture too, drawn by `<img>`; and inside a `Manipulate` a body that is
 * not itself visual is a `<dynamic-box>` -- a readout of the expression over the
 * controls.
 */
export function renderingOf(expr: Json, inManipulate = false): Rendering | undefined {
  // An expression with controls in it is a SCOPE: the controls' variables are read as
  // wildcards everywhere else in it, and a dynamic module around the whole binds them.
  if (!inManipulate) {
    const names = controlNames(expr);
    if (names.size > 0) {
      const inner = render(slottedExceptDeclarations(expr, names), true);
      return inner === undefined ? undefined : { tag: "dynamic-module-box", attributes: {}, children: [inner] };
    }
  }
  return render(expr, inManipulate);
}

/**
 * An expression with controls in it as the `DynamicModule` that scopes them: the readouts read the
 * controls' variables as wildcards, so a structural tree built from it follows its controls as
 * `renderingOf`'s does. An expression with no controls is returned as it is.
 */
export function scopeOf(expr: Json): Json {
  const names = controlNames(expr);
  return names.size === 0 ? expr : (["DynamicModule", slottedExceptDeclarations(expr, names)] as unknown as Json);
}

/**
 * Heads that are boxes end to end -- `makeBoxes` writes them and the box renderer draws them: the
 * controls, `Dynamic` and `StringTemplate`. (`DynamicModule` can hold a transcript of cells, so its element still
 * comes from the symbol map; the box is what other environments read.)
 */
const BOXED_HEADS: ReadonlySet<string> = new Set([
  ...[...CONTROL_NOTATION_HEADS].filter((h) => h !== "DynamicModule"),
  ...PROSE_HEADS,
]);
const isBoxed = (head: string, expr: Json): boolean => BOXED_HEADS.has(head) && optionsOf(expr).ops.length > 0;

function render(expr: Json, inScope: boolean): Rendering | undefined {
  const head = headOf(expr);
  if (head === "Image") {
    const uri = strOf(opsOf(expr)[0]);
    return uri === undefined ? undefined : { tag: "img", attributes: { src: uri } };
  }
  // A string in a layout is a run of text, not a thing to typeset.
  const text = strOf(expr);
  if (text !== undefined && inScope) return { tag: "span", attributes: {}, text };
  if (head !== undefined && (LAYOUT_HEADS.has(head) || isBoxed(head, expr)))
    return layoutRendering(
      expr,
      (node) => render(node, true) ?? { tag: "dynamic-box", attributes: { value: epsil(node) } },
    );
  const found = head === undefined ? undefined : BY_HEAD.get(head);
  const symbol = found?.when?.(opsOf(expr)) === false ? undefined : found;
  if (symbol === undefined) {
    return inScope ? { tag: "dynamic-box", attributes: { value: epsil(expr) } } : undefined;
  }
  // The trailing rules are options, Wolfram's way; the rest are the positional operands.
  const { ops, options } = optionsOf(expr);
  const { lowerable, held } = splitHeldOptions(symbol, options);
  const lowered = lowerOptions(symbol, lowerable);
  const attributes = {
    ...symbol.fixed,
    ...symbol.attributes([...ops, ...held]),
    ...lowered.attributes,
    ...(symbol.carriesIssues && lowered.issues.length > 0 && { [OPTION_ISSUES]: lowered.issues.join("\n") }),
  };
  const children = [
    ...(symbol.children?.(ops).map(
      (c) =>
        render(c, true) ?? {
          tag: "dynamic-box",
          attributes: { value: epsil(c) },
        },
    ) ?? []),
    ...lowered.children,
  ];
  return children.length === 0 ? { tag: symbol.tag, attributes } : { tag: symbol.tag, attributes, children };
}

/**
 * `Row`, `Column`, `Grid`, `Panel` and `Labeled` are boxes, not elements: `makeBoxes` writes
 * them, and what an entry is (a control, a plot, a readout of an expression) is a hole the
 * boxes leave for the page to fill with that entry's own rendering (`fill`).
 */
export function layoutRendering(expr: Json, fill: (entry: Json) => Rendering): Rendering {
  const holes: Record<string, Rendering> = {};
  const box = makeBoxes(
    expr as never,
    {},
    {
      leaf: (node) => {
        const head = headOf(node);
        if (head !== undefined && (LAYOUT_HEADS.has(head) || isBoxed(head, node as Json))) return undefined;
        const name = String(Object.keys(holes).length);
        holes[name] = fill(node);
        return slot(name);
      },
    },
  );
  // An option the boxes don't take (`Variables`, which declares a scope) is the root's attribute, as for any head.
  // A control's own options are in its box.
  const head = headOf(expr);
  const rest = Object.fromEntries(
    Object.entries(optionsOf(expr).options).filter(
      ([name]) => !LAYOUT_OPTIONS.has(name) && !(head !== undefined && BOXED_HEADS.has(head)),
    ),
  );
  const drawn = renderBox(box, holes);
  if (Object.keys(rest).length === 0) return drawn;
  const lowered = lowerOptions(undefined, rest);
  return {
    ...drawn,
    attributes: { ...drawn.attributes, ...lowered.attributes },
    children: [...(drawn.children ?? []), ...lowered.children],
  };
}

/** The symbols no page binds: what a closed cell may name. */
const CONSTANTS: ReadonlySet<string> = new Set([
  "Pi",
  "ExponentialE",
  "ImaginaryUnit",
  "CatalanConstant",
  "EulerGamma",
  "GoldenRatio",
  "True",
  "False",
  "Nothing",
  "ComplexInfinity",
  "PositiveInfinity",
  "NegativeInfinity",
  "NaN",
]);

const NUMERAL = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Whether `node` names no symbol a page could bind: numbers, strings, constants, and heads over them. */
function isClosed(node: Json): boolean {
  if (typeof node === "object" && node !== null && !Array.isArray(node) && "dict" in node) return false;
  const sym = symOf(node);
  if (sym !== undefined) return strOf(node) !== undefined || CONSTANTS.has(sym) || NUMERAL.test(sym);
  return headOf(node) === undefined || opsOf(node).every(isClosed);
}

/**
 * A layout of mathematics alone as boxes, to draw its cells as typeset leaves rather than as
 * readouts the page evaluates (a `dynamic-box` follows the page's variables; a leaf does not). So
 * only when every cell is final: the Out has `evaluated` its value, and no cell names a symbol the
 * page could bind, draws, or is a control. `written` is the same expression's boxes where the
 * caller already has them (a kernel's, with its packages' notation); otherwise they are made
 * here. `undefined` for any other expression.
 */
export function staticLayoutBoxes(expr: Json, evaluated: boolean, written?: Box): Box | undefined {
  const head = headOf(expr);
  if (!evaluated || head === undefined || !LAYOUT_HEADS.has(head) || controlNames(expr).size > 0) return undefined;
  let live = false;
  const box = makeBoxes(
    expr as never,
    {},
    {
      leaf: (node) => {
        const h = headOf(node);
        if (h !== undefined && LAYOUT_HEADS.has(h)) return undefined;
        const draws = h !== undefined && (isBoxed(h, node as Json) || render(node as Json, false) !== undefined);
        if (draws || !isClosed(node as Json)) live = true;
        return undefined;
      },
    },
  );
  return live ? undefined : (written ?? box);
}

/** `ImageSize -> [w, h]`'s h among `Show`'s held options, else the element's default height. */
function showHeight(ops: readonly Json[]): number {
  const size = ops.find(
    (op) => (headOf(op) === "Rule" || headOf(op) === "KeyValuePair") && symOf(opsOf(op)[0]) === "ImageSize",
  );
  const h = numOf(tupleOf(opsOf(size)[1])?.[1]);
  return h !== undefined && h > 0 ? h : SHOW_HEIGHT;
}

/** `<graphics-box>`'s height when `ImageSize` doesn't give one. */
const SHOW_HEIGHT = 480;

export { markupOf } from "./box-leaf.ts";
