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

/** The most smooth pieces one gap is split into: past it the gap stays whole, each piece being sampled on its own. */
const PIECES_LIMIT = 8;

/** A gap as the least and greatest of expressions with no bend of their own. */
type Pieces = { readonly smooth: Json } | { readonly join: "Min" | "Max"; readonly parts: readonly Pieces[] };

const piecesCount = (pieces: Pieces): number =>
  "smooth" in pieces ? 1 : pieces.parts.reduce((sum, part) => sum + piecesCount(part), 0);

/** The pieces of what falls as `pieces` grows: the least of parts becomes the greatest of them. */
const falling = (pieces: Pieces): Pieces =>
  "smooth" in pieces ? pieces : { join: pieces.join === "Min" ? "Max" : "Min", parts: pieces.parts.map(falling) };

/** A number as it is written, or undefined for anything else. */
function constantOf(json: Json): number | undefined {
  if (typeof json === "number") return json;
  const args = argsOf(json).map(constantOf);
  if (args.includes(undefined)) return undefined;
  if (headOf(json) === "Negate" && args.length === 1) return -args[0]!;
  if (headOf(json) === "Rational" && args.length === 2) return args[0]! / args[1]!;
  return undefined;
}

/**
 * `head` of arguments in pieces, where it rises with each argument (or falls, for one `signs` has -1 for): the least
 * of an argument's parts gives the least of `head` over them, so the joins move outside it one argument at a time.
 */
function movedOut(head: string, args: readonly Pieces[], signs: readonly (1 | -1)[]): Pieces {
  const turned = args.map((arg, k) => (signs[k] === -1 ? falling(arg) : arg));
  const from = (chosen: readonly Pieces[]): Pieces => {
    const at = chosen.findIndex((arg) => "join" in arg);
    const joined = chosen[at];
    if (joined === undefined || !("join" in joined))
      return { smooth: [head, ...chosen.map((arg) => (arg as { smooth: Json }).smooth)] };
    return { join: joined.join, parts: joined.parts.map((part) => from(chosen.with(at, part))) };
  };
  return from(turned);
}

/**
 * A gap split where it bends: `Abs(a)` is the greater of `a` and `-a`, `Max` and `Min` are their arguments, and a
 * sum, a difference, a negation and a product or quotient by a number keep those apart. Anything else is one piece,
 * bends and all (`Sin(Abs(x))`). Undefined past `PIECES_LIMIT` pieces.
 */
function piecesOf(of: Json): Pieces | undefined {
  const head = headOf(of);
  const args = argsOf(of);
  let signs: (1 | -1)[] | undefined;
  if (head === "Abs" && args.length === 1) signs = [1];
  else if ((head === "Max" || head === "Min" || head === "Add") && args.length > 0) signs = args.map(() => 1);
  else if (head === "Negate" && args.length === 1) signs = [-1];
  else if (head === "Subtract" && args.length === 2) signs = [1, -1];
  else if (head === "Multiply" || (head === "Divide" && args.length === 2)) {
    // By numbers alone the direction is known: all but one factor, or the divisor.
    const numbers = args.map(constantOf);
    const varying = numbers.flatMap((number, k) => (number === undefined ? [k] : []));
    const scale = numbers.reduce<number>((product, number) => product * (number ?? 1), 1);
    if (varying.length === 1 && (head === "Multiply" || varying[0] === 0) && scale !== 0 && Number.isFinite(scale))
      signs = args.map((_, k) => (k === varying[0] && scale < 0 ? -1 : 1));
  }
  if (signs === undefined) return { smooth: of };
  const inner = args.map(piecesOf);
  if (inner.includes(undefined)) return undefined;
  const parts = inner as Pieces[];
  const joins = head === "Max" || head === "Min";
  if (!joins && parts.reduce((count, part) => count * piecesCount(part), 1) > PIECES_LIMIT) return undefined;
  const pieces: Pieces =
    head === "Abs"
      ? { join: "Max", parts: [parts[0]!, movedOut("Negate", parts, [-1])] }
      : joins
        ? { join: head, parts }
        : movedOut(head!, parts, signs);
  return piecesCount(pieces) > PIECES_LIMIT ? undefined : pieces;
}

/**
 * `parts` with each gap split into its smooth pieces, so the margin's tree knows the bends inside one comparison as
 * it knows those between two: `1 - (Abs(x) + Abs(y))` is the least of four planes. A gap of more pieces than
 * `PIECES_LIMIT`, or whose bends are under a head not read, stays whole.
 */
export function piecewisePartsOf(parts: MarginParts): MarginParts {
  const gaps: Json[] = [];
  const known = new Map<string, number>();
  const gap = (of: Json): number => {
    const key = JSON.stringify(of);
    if (!known.has(key)) known.set(key, gaps.push(of) - 1);
    return known.get(key)!;
  };
  const written = (pieces: Pieces): GapTree =>
    "smooth" in pieces ? gap(pieces.smooth) : [pieces.join, ...pieces.parts.map(written)];
  const split = parts.gaps.map((of) => piecesOf(of) ?? { smooth: of });
  const treeOf = (tree: GapTree): GapTree =>
    typeof tree === "number"
      ? written(split[tree]!)
      : tree[0] === "Negate"
        ? ["Negate", treeOf(tree[1])]
        : [tree[0], ...(tree.slice(1) as GapTree[]).map(treeOf)];
  return { gaps, tree: treeOf(parts.tree) };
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
 * A margin tree read where its gaps have given values: `read` leaves the margin in `value` and the gap that sets it
 * in `gap`, with `sign` -1 where the margin falls as that gap grows. Of parts that tie the first sets it, and a
 * part that is not a number is the margin of what joins it.
 */
export interface MarginReader {
  value: number;
  gap: number;
  sign: 1 | -1;
  /** Reads the margin where the gaps have `values`, each at its place. */
  read(values: ArrayLike<number>): void;
}

/** A reader of `tree`, which makes nothing as it reads: a mesher reads a tree at every step along every edge. */
export function marginReader(tree: GapTree): MarginReader {
  // The tree parts first: a gap's place, -1 to negate the part before, or a join as -2 (least) or -3 (greatest)
  // less four times the count of parts it joins.
  const steps: number[] = [];
  let depth = 0;
  const write = (of: GapTree, level: number): void => {
    depth = Math.max(depth, level + 1);
    if (typeof of === "number") return void steps.push(of);
    const parts = of.slice(1) as GapTree[];
    parts.forEach((part, k) => write(part, level + k));
    steps.push(of[0] === "Negate" ? -1 : (of[0] === "Min" ? -2 : -3) - 4 * parts.length);
  };
  write(tree, 0);
  const [value, gap, sign] = [new Float64Array(depth), new Int32Array(depth), new Int8Array(depth)];
  const reader: MarginReader = {
    value: Number.NaN,
    gap: 0,
    sign: 1,
    read(values) {
      let top = 0;
      for (let at = 0; at < steps.length; at++) {
        const step = steps[at]!;
        if (step >= 0) {
          value[top] = values[step]!;
          gap[top] = step;
          sign[top++] = 1;
        } else if (step === -1) {
          value[top - 1] = -value[top - 1]!;
          sign[top - 1] = -sign[top - 1]!;
        } else {
          const count = -step >> 2;
          const least = (-step & 3) === 2;
          const first = top - count;
          let best = first;
          for (let part = first; part < top; part++) {
            const here = value[part]!;
            // A part that is not a number has no margin, and neither has what joins it.
            if (Number.isNaN(here)) {
              best = part;
              break;
            }
            if (least ? here < value[best]! : here > value[best]!) best = part;
          }
          value[first] = value[best]!;
          gap[first] = gap[best]!;
          sign[first] = sign[best]!;
          top = first + 1;
        }
      }
      reader.value = value[0]!;
      reader.gap = gap[0]!;
      reader.sign = sign[0] === 1 ? 1 : -1;
    },
  };
  return reader;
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

/**
 * What a predicate is called by the plot that draws none: an equation, an inequality (`NotEqual` too), or a
 * condition joined by `And`, `Or` or `Not`. Undefined for anything else.
 */
export function predicateKindOf(json: Json): "equation" | "inequality" | "condition" | undefined {
  const head = headOf(json);
  if (head === undefined) return undefined;
  if (head === "Equal") return "equation";
  if (head === "NotEqual" || ASCENDING.has(head) || DESCENDING.has(head)) return "inequality";
  return head === "And" || head === "Or" || head === "Not" ? "condition" : undefined;
}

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
