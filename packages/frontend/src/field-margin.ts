// A predicate over the plane as one real function, positive inside (the wiki's Speculative-Plotting,
// §3.1). Every route samples that function with the ordinary real compile, so the region a shader
// fills and the boundary marching squares traces are the same function, and no route depends on how a
// compile target treats booleans. Pure MathJSON in, MathJSON out; engine-free.

import { functionNamesOf } from "@notatio/formats/graphics-options";

// `unknown` already admits `undefined`, which `marginOf` and `levelOf` return for what they decline.
type Json = unknown;

const headOf = (json: Json): string | undefined =>
  Array.isArray(json) && typeof json[0] === "string" ? json[0] : undefined;
const argsOf = (json: Json): readonly Json[] => (Array.isArray(json) ? json.slice(1) : []);

/** `a < b` is `b - a`; the same for `<=`, since a boundary has no area. */
const ASCENDING: ReadonlySet<string> = new Set(["Less", "LessEqual"]);
const DESCENDING: ReadonlySet<string> = new Set(["Greater", "GreaterEqual"]);

/**
 * How a margin is joined from its gaps: a gap by its place in `MarginParts.gaps`, the least or the greatest of
 * parts, or a part negated.
 */
export type GapTree = number | readonly ["Min" | "Max", ...GapTree[]] | readonly ["Negate", GapTree];

/** A margin as the gaps of its comparisons, each once, and the tree that joins them. */
export interface MarginParts {
  readonly gaps: readonly Json[];
  readonly tree: GapTree;
}

/**
 * A predicate's margin in parts: each comparison's gap is a smooth function where its sides are, and the margin
 * creases only where the tree passes from one gap to another. `True` and `False` are the gaps 1 and -1. Undefined
 * where `marginOf` is.
 */
export function marginPartsOf(json: Json): MarginParts | undefined {
  const gaps: Json[] = [];
  const known = new Map<string, number>();
  const gap = (of: Json): number => {
    const key = JSON.stringify(of);
    if (!known.has(key)) known.set(key, gaps.push(of) - 1);
    return known.get(key)!;
  };
  const joined = (head: "Min" | "Max", parts: readonly GapTree[]): GapTree =>
    parts.length === 1 ? parts[0]! : [head, ...parts];
  const treeOf = (of: Json): GapTree | undefined => {
    const head = headOf(of);
    const args = argsOf(of);
    if (of === "True") return gap(1);
    if (of === "False") return gap(-1);
    if (head === undefined) return undefined;
    if (ASCENDING.has(head) || DESCENDING.has(head)) {
      if (args.length < 2) return undefined;
      return joined(
        "Min",
        args
          .slice(1)
          .map((right, k) => gap(ASCENDING.has(head) ? ["Subtract", right, args[k]] : ["Subtract", args[k], right])),
      );
    }
    if (head === "And" || head === "Or") {
      const parts = args.map(treeOf);
      if (parts.length === 0 || parts.some((p) => p === undefined)) return undefined;
      return joined(head === "And" ? "Min" : "Max", parts as GapTree[]);
    }
    if (head === "Not" && args.length === 1) {
      const inner = treeOf(args[0]);
      return inner === undefined ? undefined : ["Negate", inner];
    }
    return undefined;
  };
  const tree = treeOf(json);
  return tree === undefined ? undefined : { gaps, tree };
}

/**
 * The margin of a predicate: a real expression that is positive exactly where the predicate holds.
 * A comparison is the gap between its sides (a chain `a < b < c` the least of its gaps), `And` the
 * least of its parts, `Or` the greatest, `Not` the negation. Undefined for anything else
 * (`Element(x, Integers)`, an equation, a quantifier): such a region is declined, not guessed.
 */
export function marginOf(json: Json): Json {
  const parts = marginPartsOf(json);
  if (parts === undefined) return undefined;
  const written = (tree: GapTree): Json =>
    typeof tree === "number" ? parts.gaps[tree] : [tree[0], ...tree.slice(1).map((part) => written(part as GapTree))];
  return written(parts.tree);
}

/**
 * A margin tree's value where its gaps have the values `at` gives, and the gap that sets it: `sign` is -1 where the
 * margin falls as that gap grows.
 */
export function marginAt(
  tree: GapTree,
  at: (gap: number) => number,
): { readonly value: number; readonly gap: number; readonly sign: 1 | -1 } {
  if (typeof tree === "number") return { value: at(tree), gap: tree, sign: 1 };
  if (tree[0] === "Negate") {
    const inner = marginAt(tree[1], at);
    return { value: -inner.value, gap: inner.gap, sign: inner.sign === 1 ? -1 : 1 };
  }
  const parts = (tree.slice(1) as GapTree[]).map((part) => marginAt(part, at));
  // A part that is not a number has no margin, and neither has what joins it.
  const none = parts.find((part) => Number.isNaN(part.value));
  if (none !== undefined) return none;
  return parts.reduce((best, part) =>
    (tree[0] === "Min" ? part.value < best.value : part.value > best.value) ? part : best,
  );
}

/**
 * A predicate as it holds on all but a set of no volume, for a region that is drawn by its volume: an equation
 * holds on a surface at most, so it is `False` and an inequation `True`, and `And`, `Or` and `Not` take those as
 * they take any constant. `False` is a predicate whose region has no volume because of its equations.
 */
export function solidOf(json: Json): Json {
  const head = headOf(json);
  const args = argsOf(json);
  if (head === "Equal" && args.length >= 2) return "False";
  if (head === "NotEqual" && args.length >= 2) return "True";
  if (head === "And" || head === "Or") {
    const [absorbing, neutral] = head === "And" ? ["False", "True"] : ["True", "False"];
    const parts = args.map(solidOf);
    if (parts.includes(absorbing)) return absorbing;
    const kept = parts.filter((part) => part !== neutral);
    return kept.length === 0 ? neutral : kept.length === 1 ? kept[0] : [head, ...kept];
  }
  if (head === "Not" && args.length === 1) {
    const inner = solidOf(args[0]);
    return inner === "True" ? "False" : inner === "False" ? "True" : ["Not", inner];
  }
  return json;
}

/** The function whose zero set an equation `a == b` is: `a - b`. Undefined for anything but an equation of two sides. */
export function levelOf(json: Json): Json {
  const args = argsOf(json);
  return headOf(json) === "Equal" && args.length === 2 ? ["Subtract", args[0], args[1]] : undefined;
}

const itemsOf = (json: Json): readonly Json[] => (headOf(json) === "List" ? argsOf(json) : [json]);

/** What a field plot samples: real functions of the plot's two variables, and how to read them. */
export interface FieldSources {
  /**
   * - `value`: one function, drawn by its values (`ContourPlot(f, …)`, `DensityPlot`).
   * - `curves`: a function per equation, each drawn where it is zero (`ContourPlot(f == g, …)`).
   * - `regions`: a margin per predicate, each filled where it is positive (`RegionPlot`).
   */
  readonly kind: "value" | "curves" | "regions";
  readonly sources: readonly Json[];
}

/**
 * The functions `head`'s first argument asks to be sampled. A `RegionPlot` takes a predicate or a
 * list of them; a `ContourPlot` of an equation (or a list of equations) is its implicit curves.
 * Undefined when a predicate has no margin.
 */
export function fieldSourcesOf(head: string, body: Json): FieldSources | undefined {
  if (head === "RegionPlot") {
    const margins = itemsOf(body).map(marginOf);
    return margins.length === 0 || margins.some((m) => m === undefined)
      ? undefined
      : { kind: "regions", sources: margins };
  }
  if (head === "ContourPlot") {
    const levels = itemsOf(body).map(levelOf);
    if (levels.length > 0 && levels.every((l) => l !== undefined)) return { kind: "curves", sources: levels };
  }
  return { kind: "value", sources: [body] };
}

/** A function-valued option's body, and the names it is written over: a `Function`'s parameters, in order; none for an expression. */
export interface FunctionOption {
  readonly body: Json;
  readonly params: readonly string[];
}

/**
 * The one reader of a function-valued option (`ColorFunction`, `MeshFunctions`, `RegionFunction`;
 * the wiki's Speculative-Plotting, §10.8) on `head`. The value is an expression over names, which
 * `params` leaves empty, or Wolfram's pure function, `Function(body, a, b, …)`, whose parameters bind
 * to `head`'s argument names by position (`option`'s, where it has its own). Undefined for a `Function` whose
 * parameters are not names, or that has more than `head` has arguments.
 */
export function functionOptionOf(head: string, value: Json, option?: string): FunctionOption | undefined {
  if (headOf(value) !== "Function") return { body: value, params: [] };
  const [body, ...params] = argsOf(value);
  const limit = functionNamesOf(head, option)?.args.length ?? 0;
  if (!params.every((p) => typeof p === "string") || params.length > limit) return undefined;
  return { body, params: params as string[] };
}

/**
 * A `RegionFunction`'s margin and the names it is written over. Its value is a predicate over the
 * plot's own variables, or a `Function` of them. Undefined when the predicate has no margin.
 */
export function regionMarginOf(head: string, value: Json): { margin: Json; params: readonly string[] } | undefined {
  const read = functionOptionOf(head, value);
  const margin = read === undefined ? undefined : marginOf(read.body);
  return read === undefined || margin === undefined ? undefined : { margin, params: read.params };
}
