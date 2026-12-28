// Controls from an expression: what a reader may move in it, and how. The free symbols of
// an expression each get a `ControlSpec` -- a `Domain` (variables.ts's vocabulary: kind,
// bounds, choices) with a starting value and the control that draws it -- from, in order
// of precedence: an author's hint (a Manipulate tuple), the engine's declared type or
// assumptions for the symbol, an optional letter convention (`n` is an integer), and
// last a real in [-10, 10]. Pure: no DOM, no engine required.

import type { ComputeEngine } from "@cortex-js/compute-engine";
import { boundByOption } from "@notatio/formats/graphics-options";
import type { ControlType } from "./manipulate.ts";
import type { Domain } from "./variables.ts";

type Json = unknown;

// --- ranges -------------------------------------------------------------------------

/** A 1-2-5 number at or above `x` — the granularity people choose by hand. */
function niceCeiling(x: number): number {
  if (!(x > 0)) return 1;
  const decade = 10 ** Math.floor(Math.log10(x));
  const norm = x / decade;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * decade;
}

/** The default half-width of a slider: knobs start at ±10 unless the value needs more. */
export const DEFAULT_BOUND = 10;

/**
 * The range a plain numeric binding gets, and the step to move it by.
 *
 * Symmetric about zero and ±10 by default, widening only far enough to contain a value
 * that does not fit. The point is that it be *predictable*: the previous rule scaled
 * with the value through powers of ten, so 2 got [0, 10] while 8 got [0, 100] and 0.5
 * got [0, 1] — neighbouring values landing on wildly different ranges, and a positive
 * value never able to reach a negative one. A knob whose sensitivity you cannot guess
 * is a knob that runs away the moment you touch it.
 *
 * This is a starting point, not a claim about the model: the endpoints are editable,
 * and `Auto` is still the eventual answer.
 */
export function inferRange(value: number, integer = false): { min: number; max: number; step: number } {
  const bound = Math.abs(value) <= DEFAULT_BOUND ? DEFAULT_BOUND : niceCeiling(Math.abs(value));
  // A whole-number axis steps by one; there is nothing between 3 and 4 to land on.
  if (integer) return { min: -Math.round(bound), max: Math.round(bound), step: 1 };
  // ~400 notches across the range, snapped to a 1-2-5 step so the readout stays clean.
  return { min: -bound, max: bound, step: niceCeiling((2 * bound) / 400) };
}

/** An author's override of a control's range; any part may be left to the default. */
export interface ControlRange {
  min?: number;
  max?: number;
  step?: number;
}

/** The inferred range with an author's overrides applied, and kept usable. */
export function resolveRange(
  value: number,
  range: ControlRange | undefined,
  integer = false,
): { min: number; max: number; step: number } {
  const base = inferRange(value, integer);
  const min = Number.isFinite(range?.min) ? (range?.min as number) : base.min;
  const max = Number.isFinite(range?.max) ? (range?.max as number) : base.max;
  // An inverted or empty range would leave a slider that cannot move.
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (!(hi > lo)) return base;
  if (integer) return { min: Math.round(lo), max: Math.round(hi), step: 1 };
  const step =
    Number.isFinite(range?.step) && (range?.step as number) > 0
      ? (range?.step as number)
      : niceCeiling((hi - lo) / 400);
  return { min: lo, max: hi, step };
}

// --- specs --------------------------------------------------------------------------

/** One inferred control: the symbol it moves, what it may be, where it starts, how it is drawn. */
export interface ControlSpec {
  readonly name: string;
  readonly domain: Domain;
  /** MathJSON: a number, `True`/`False`, a quoted string, a `Tuple` point. */
  readonly start: Json;
  readonly controlType?: ControlType;
}

/** What an author says about one symbol; each part overrides the inferred one. */
export interface ControlHint {
  /** A compute-engine type (`integer`, `positive_real`, `boolean`, …). */
  readonly type?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly start?: Json;
  /** A discrete list to choose from; wins over `type`. */
  readonly choices?: readonly Json[];
  readonly controlType?: ControlType;
}

export interface InferContext {
  /** Declared types and assumptions are read from here. */
  readonly engine?: Pick<ComputeEngine, "box"> & Partial<Pick<ComputeEngine, "verify">>;
  /** Types by name, where there is no engine to ask; the engine's, if both say. */
  readonly types?: Readonly<Record<string, string>>;
  /** Names the scope already binds: no control for these. */
  readonly bound?: ReadonlySet<string>;
  readonly hints?: Readonly<Record<string, ControlHint>>;
  /** Only these symbols (a bare name in a Manipulate); default every free symbol. */
  readonly names?: readonly string[];
  /** Guess from a symbol's letter when nothing else says: `n`, `m`, `k` integer, `z` complex. Off by default. */
  readonly letterConventions?: boolean;
}

// --- free symbols -------------------------------------------------------------------

/** Heads whose `(x, …)` tuples, or implicit `x`, bind a variable rather than read one. */
const PLOT_HEADS = new Set([
  "Plot",
  "Plot3D",
  "ContourPlot",
  "DensityPlot",
  "PolarPlot",
  "VectorPlot",
  "StreamPlot",
  "ParametricPlot",
  "ComplexPlot",
  "ComplexPlot3D",
]);
const ITERATOR_HEADS = new Set([
  ...PLOT_HEADS,
  "ParametricPlot3D",
  "SphericalPlot3D",
  "RevolutionPlot3D",
  "ContourPlot3D",
  "RegionPlot3D",
  "Sum",
  "Product",
  "Integrate",
  "Table",
  "Limit",
  "Manipulate",
]);
const FUNCTION_HEADS = new Set(["Function", "Lambda"]);
/** The variables a plot reads when its range does not name them. */
const PLOT_VARIABLES = ["x", "y", "t", "z"];
/** Lowercase names that are constants, not unknowns. */
const CONSTANTS = new Set(["i", "e"]);

const isUnknownName = (s: string): boolean => /^\p{Ll}/u.test(s) && !CONSTANTS.has(s) && !s.startsWith("'");

function symbolOf(node: Json): string | undefined {
  if (typeof node === "string") return node;
  const sym = (node as { sym?: unknown } | null)?.sym;
  return typeof sym === "string" ? sym : undefined;
}

/** A function node's head and operands, whether written `["F", …]` or `{ fn: ["F", …] }`. */
function partsOf(node: unknown): unknown[] | undefined {
  const fn = (node as { fn?: unknown[] } | null)?.fn;
  return Array.isArray(node) ? node : Array.isArray(fn) ? fn : undefined;
}

/** The symbols `json` reads, in order of first appearance, minus those it binds itself. */
export function freeSymbols(json: Json): string[] {
  const seen: string[] = [];
  const bound = new Set<string>();
  const walk = (node: Json): void => {
    if (typeof node === "string" || (node && typeof node === "object" && "sym" in node)) {
      const s = symbolOf(node);
      if (s !== undefined && isUnknownName(s) && !seen.includes(s)) seen.push(s);
      return;
    }
    const parts = partsOf(node);
    if (parts === undefined) return;
    const head = typeof parts[0] === "string" ? parts[0] : undefined;
    const operands = head === undefined ? parts : parts.slice(1);
    if (head !== undefined && PLOT_HEADS.has(head)) for (const v of PLOT_VARIABLES) bound.add(v);
    if (head !== undefined && FUNCTION_HEADS.has(head))
      for (const p of operands.slice(1)) {
        const s = symbolOf(p);
        if (s !== undefined) bound.add(s);
      }
    // An iterator follows the body: `(k, 1, 3)`, or `(k, 3)` for Sum/Product/Table (a plot's pair is a point).
    if (head !== undefined && ITERATOR_HEADS.has(head))
      for (const op of operands.slice(1)) {
        const tuple = partsOf(op);
        const items = tuple?.[0] === "Tuple" ? tuple.slice(1) : undefined;
        const s = items && items.length >= (PLOT_HEADS.has(head) ? 3 : 2) ? symbolOf(items[0]) : undefined;
        if (s !== undefined) bound.add(s);
      }
    // A function-valued option binds its head's coordinate names (`ColorFunction -> Hue(z)`).
    if (head !== undefined)
      for (const op of operands) {
        const rule = partsOf(op);
        const option = rule?.[0] === "Rule" ? symbolOf(rule[1] as Json) : undefined;
        if (option !== undefined) for (const name of boundByOption(head, option)) bound.add(name);
      }
    for (const op of operands) walk(op);
  };
  walk(json);
  return seen.filter((s) => !bound.has(s));
}

// --- rules --------------------------------------------------------------------------

const INTEGER_TYPES = new Set(["integer", "finite_integer"]);
const REAL_TYPES = new Set(["real", "finite_real", "number", "finite_number", "rational", "finite_rational"]);

/** The named sign subtypes, as the bounded types they abbreviate. */
const SIGN_TYPES: Readonly<Record<string, string>> = {
  positive_integer: "integer<1..>",
  non_negative_integer: "integer<0..>",
  negative_integer: "integer<..-1>",
  non_positive_integer: "integer<..0>",
  positive_real: "real<0<..>",
  non_negative_real: "real<0..>",
  negative_real: "real<..<0>",
  non_positive_real: "real<..0>",
};

/**
 * A compute-engine type with the bounds an assumption gave it: `integer<1..>` after
 * `n > 0`, `real<0<..>` (open at 0) after `w > 0`, `real<0..10>`.
 */
function splitType(type: string): { base: string; lo?: number; loOpen: boolean; hi?: number; hiOpen: boolean } {
  const named = SIGN_TYPES[type.trim()] ?? type.trim();
  const m = /^(\w+)<(.*)>$/s.exec(named);
  if (m === null) return { base: named, loOpen: false, hiOpen: false };
  const [left = "", right = ""] = m[2].split("..");
  const num = (t: string): number | undefined => (t.trim() === "" ? undefined : Number(t));
  return {
    base: m[1],
    lo: num(left.replace("<", "")),
    loOpen: left.includes("<"),
    hi: num(right.replace("<", "")),
    hiOpen: right.includes("<"),
  };
}
/** The whole-number ends a type gives an integer (`integer<1..>` is from 1); none where it gives no end. */
export function integerBounds(type: string): { min?: number; max?: number } | undefined {
  const { base, lo, loOpen, hi, hiOpen } = splitType(type);
  if (!INTEGER_TYPES.has(base)) return undefined;
  return {
    ...(lo === undefined ? {} : { min: Math.ceil(lo) + (loOpen && Number.isInteger(lo) ? 1 : 0) }),
    ...(hi === undefined ? {} : { max: Math.floor(hi) - (hiOpen && Number.isInteger(hi) ? 1 : 0) }),
  };
}

const COMPLEX_TYPES = new Set(["complex", "finite_complex", "imaginary"]);
/** Half-width of the box a complex number's pad covers. */
const COMPLEX_BOUND = 2;

/** The controls each kind of domain can sensibly be drawn by; a hint outside these is ignored. */
const COMPATIBLE: Readonly<Record<Domain["kind"], readonly ControlType[]>> = {
  integers: ["Slider", "VerticalSlider", "Animator", "Knob", "InputField"],
  reals: ["Slider", "VerticalSlider", "Animator", "Knob", "InputField"],
  choices: ["SetterBar", "RadioButtonBar", "PopupMenu", "ListPicker", "Toggler"],
  booleans: ["Checkbox", "Toggler"],
  points: ["Slider2D", "InputField"],
  named: ["PopupMenu"],
  any: ["InputField"],
};

/** How many choices a bar can show before a menu reads better -- Manipulate's own cut. */
export const BAR_LIMIT = 5;

const clampTo = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** A finite union of literals -- `'a' | 'b'`, `1 | 2 | 3` -- as its values. */
function literalChoices(type: string): Json[] | undefined {
  const parts = type.split("|").map((p) => p.trim());
  if (parts.length < 2) return undefined;
  const values: Json[] = [];
  for (const p of parts) {
    if (/^'.*'$/s.test(p)) values.push(p);
    else if (p !== "" && Number.isFinite(Number(p))) values.push(Number(p));
    else return undefined;
  }
  return values;
}

/** A bare name in a choice's values: MathJSON for a symbol (`'a'` is a string, `True` a boolean). */
const isSymbolName = (v: Json): v is string => typeof v === "string" && /^[A-Za-z_]\w*$/.test(v);

const labelOf = (v: Json): string => (typeof v === "string" ? v.replace(/^'(.*)'$/s, "$1") : String(v));

function choicesSpec(name: string, values: readonly Json[], start?: Json): ControlSpec {
  return {
    name,
    domain: { kind: "choices", values, labels: values.map(labelOf) },
    start: start !== undefined && values.some((v) => v === start) ? start : values[0],
    controlType: values.length <= BAR_LIMIT ? "SetterBar" : "PopupMenu",
  };
}

/** A slider's ends: the known ones, the other a usual span away from it (or the default). */
function span(lo: number | undefined, hi: number | undefined, dflt: { min: number; max: number }): [number, number] {
  // A one-sided bound keeps the default far end unless that leaves too little to move in.
  const min = lo ?? (hi === undefined || hi > dflt.min / 2 ? dflt.min : hi - DEFAULT_BOUND);
  const max = hi ?? (lo === undefined || lo < dflt.max / 2 ? dflt.max : lo + DEFAULT_BOUND);
  return [min, max];
}

/** The spec a compute-engine type names, with an author's overrides applied; undefined for a type with no control. */
function specOfType(name: string, type: string, hint: ControlHint | undefined): ControlSpec | undefined {
  const choices = literalChoices(type);
  if (choices !== undefined) return choicesSpec(name, choices, hint?.start);
  const { base: kind, lo, loOpen, hi, hiOpen } = splitType(type);
  if (INTEGER_TYPES.has(kind)) {
    const dflt = inferRange(1, true);
    const lowest = lo === undefined ? undefined : Math.ceil(lo) + (loOpen && Number.isInteger(lo) ? 1 : 0);
    const highest = hi === undefined ? undefined : Math.floor(hi) - (hiOpen && Number.isInteger(hi) ? 1 : 0);
    // One-sided bounds keep a slider's usual span, measured from the bound.
    const [min, max] = span(hint?.min ?? lowest, hint?.max ?? highest, dflt).map(Math.round) as [number, number];
    const start = typeof hint?.start === "number" ? hint.start : clampTo(1, min, max);
    return { name, domain: { kind: "integers", min, max }, start: clampTo(start, min, max), controlType: "Slider" };
  }
  if (REAL_TYPES.has(kind)) {
    const dflt = inferRange(1);
    const step = hint?.step ?? dflt.step;
    // An open bound stops one step in, so the slider never sits on the excluded value.
    const lowest = lo === undefined ? undefined : lo + (loOpen ? step : 0);
    const highest = hi === undefined ? undefined : hi - (hiOpen ? step : 0);
    const [min, max] = span(hint?.min ?? lowest, hint?.max ?? highest, dflt);
    const start = typeof hint?.start === "number" ? hint.start : clampTo(1, min, max);
    return {
      name,
      domain: { kind: "reals", min, max, step },
      start: clampTo(start, min, max),
      controlType: "Slider",
    };
  }
  if (COMPLEX_TYPES.has(type)) {
    return {
      name,
      domain: { kind: "points", ring: "ComplexNumbers", min: -COMPLEX_BOUND, max: COMPLEX_BOUND },
      start: hint?.start ?? ["Tuple", 1, 0],
      controlType: "Slider2D",
    };
  }
  if (type === "boolean") {
    return { name, domain: { kind: "booleans" }, start: hint?.start ?? "False", controlType: "Checkbox" };
  }
  if (type === "string") {
    return { name, domain: { kind: "any" }, start: hint?.start ?? "''", controlType: "InputField" };
  }
  return undefined;
}

const LETTER_TYPES: Readonly<Record<string, string>> = { n: "integer", m: "integer", k: "integer", z: "complex" };

/** The type a symbol's letter suggests (`n` is an integer), for a host that turns the convention on. */
export const letterType = (name: string): string | undefined => LETTER_TYPES[name];

/**
 * The sign an assumption gives a declared `integer` or `real`, as the bounded type it abbreviates:
 * `assume()` leaves a symbol's type alone, so the bound is asked with `verify()`.
 */
function assumedType(engine: NonNullable<InferContext["engine"]>, name: string, type: string): string {
  if (engine.verify === undefined || (type !== "integer" && type !== "real")) return type;
  const verify = engine.verify.bind(engine);
  const holds = (head: string): boolean => verify(engine.box([head, name, 0])).value === true;
  const sign = holds("Greater")
    ? "positive"
    : holds("GreaterEqual")
      ? "non_negative"
      : holds("Less")
        ? "negative"
        : holds("LessEqual")
          ? "non_positive"
          : undefined;
  return sign === undefined ? type : `${sign}_${type}`;
}

/** What the engine says a symbol's type is, if it says anything useful. */
function declaredType(name: string, ctx: InferContext): string | undefined {
  const asked = ctx.engine?.box(name).type?.toString();
  const type =
    asked !== undefined && asked !== "unknown" && asked !== "any"
      ? assumedType(ctx.engine!, name, asked)
      : ctx.types?.[name];
  return type === "unknown" || type === "any" ? undefined : type;
}

/** The control for one symbol. */
export function inferControl(name: string, ctx: InferContext = {}): ControlSpec {
  const hint = ctx.hints?.[name];
  const spec =
    (hint?.choices !== undefined && hint.choices.length > 0
      ? choicesSpec(name, hint.choices, hint.start)
      : undefined) ??
    specOfHint(name, hint) ??
    specOfType(name, hint?.type ?? declaredType(name, ctx) ?? "", hint) ??
    (ctx.letterConventions && LETTER_TYPES[name] !== undefined
      ? specOfType(name, LETTER_TYPES[name], hint)
      : undefined) ??
    (specOfType(name, "real", hint) as ControlSpec);
  const wanted = hint?.controlType;
  return wanted !== undefined && COMPATIBLE[spec.domain.kind].includes(wanted)
    ? { ...spec, controlType: wanted }
    : spec;
}

/** A hint that gives a range for a name with no type: numeric bounds make it a real (an integer when whole). */
function specOfHint(name: string, hint: ControlHint | undefined): ControlSpec | undefined {
  if (hint === undefined || hint.type !== undefined) return undefined;
  if (hint.min === undefined && hint.max === undefined) return undefined;
  return specOfType(name, "real", hint);
}

/** The controls `expr` (MathJSON) asks for: one per free symbol, or per name in `ctx.names`. */
export function inferControls(expr: Json, ctx: InferContext = {}): ControlSpec[] {
  const wanted = ctx.names ?? freeSymbols(expr);
  return [...new Set(wanted)].filter((n) => !ctx.bound?.has(n)).map((n) => inferControl(n, ctx));
}

// --- plots --------------------------------------------------------------------------

/** The plots an expression can be drawn as, in Wolfram's names. */
export type PlotHead =
  | "Plot"
  | "Plot3D"
  | "ContourPlot"
  | "DensityPlot"
  | "ComplexPlot"
  | "DiscretePlot"
  | "ListPlot"
  | "ListLinePlot";

/** A plot and the free symbols it is drawn over, in axis order (none for a list of data). */
export interface PlotChoice {
  readonly head: PlotHead;
  readonly variables: readonly string[];
}

export interface PlotContext extends InferContext {
  /** How two real variables are drawn: a surface (default), contour lines, or shading. */
  readonly view?: "surface" | "contour" | "density";
  /** Draw a list of data joined (`ListLinePlot`) rather than as points. */
  readonly joined?: boolean;
}

/** What letter conventions read from a plot axis: `x`, `y` real, `z` complex, `n` integer. */
const PLOT_LETTERS: Readonly<Record<string, string>> = { ...LETTER_TYPES, x: "real", y: "real" };

type PlotDomain = "integer" | "real" | "complex";

/**
 * The domain a plot variable ranges over: a hint's or the engine's declared type, else its
 * letter's (with letters on), else real. With letters on, a name the convention does not
 * know has no domain: it is not an axis.
 */
function plotDomain(name: string, ctx: PlotContext): PlotDomain | undefined {
  const type =
    ctx.hints?.[name]?.type ?? declaredType(name, ctx) ?? (ctx.letterConventions ? PLOT_LETTERS[name] : "real");
  if (type === undefined) return undefined;
  const { base } = splitType(type);
  if (INTEGER_TYPES.has(base)) return "integer";
  if (REAL_TYPES.has(base)) return "real";
  return COMPLEX_TYPES.has(base) ? "complex" : undefined;
}

/** The plot over `names` alone, from their domains: real 1 -> `Plot`, real 2 -> a surface, complex -> a portrait, integer -> `DiscretePlot`. */
export function inferPlotOver(names: readonly string[], ctx: PlotContext = {}): PlotChoice | undefined {
  const variables = [...new Set(names)];
  const domains = variables.map((n) => plotDomain(n, ctx));
  if (variables.length === 0 || domains.some((d) => d === undefined)) return undefined;
  if (domains.every((d) => d === "real")) {
    if (variables.length === 1) return { head: "Plot", variables };
    if (variables.length !== 2) return undefined;
    const head = ctx.view === "contour" ? "ContourPlot" : ctx.view === "density" ? "DensityPlot" : "Plot3D";
    return { head, variables };
  }
  if (variables.length !== 1) return undefined;
  return { head: domains[0] === "complex" ? "ComplexPlot" : "DiscretePlot", variables };
}

/** Heads whose value is not a number to draw: truth values, rules, equations. */
const NOT_PLOTTABLE = new Set([
  "Equal",
  "NotEqual",
  "Less",
  "LessEqual",
  "Greater",
  "GreaterEqual",
  "And",
  "Or",
  "Not",
  "Rule",
  "Element",
  "String",
  "Text",
]);

/** What an expression comes to, from its shape alone: a number, a list of numbers or pairs, or something with no plot. */
function valueKind(expr: Json): "scalar" | "list" | "other" {
  if (typeof expr === "string") return /^['"]/.test(expr) ? "other" : "scalar";
  const parts = Array.isArray(expr) ? expr : (expr as { fn?: unknown[] } | null)?.fn;
  if (!Array.isArray(parts)) return (expr as { str?: unknown } | null)?.str === undefined ? "scalar" : "other";
  const head = typeof parts[0] === "string" ? parts[0] : undefined;
  if (head !== undefined && NOT_PLOTTABLE.has(head)) return "other";
  if (head !== "List" && head !== "Tuple") return "scalar";
  const items = parts.slice(1) as Json[];
  const pair = (p: Json): boolean => {
    const inner = Array.isArray(p) ? p : (p as { fn?: unknown[] } | null)?.fn;
    return (
      Array.isArray(inner) &&
      (inner[0] === "List" || inner[0] === "Tuple") &&
      inner.slice(1).every((n) => numberOf(n) !== undefined)
    );
  };
  return items.length > 0 && (items.every((n) => numberOf(n) !== undefined) || items.every(pair)) ? "list" : "other";
}

/**
 * The plot `expr` is best drawn as, from its free symbols' domains and the kind of value: a
 * list of numbers or pairs is `ListPlot` (`ListLinePlot` when `joined`); otherwise the symbols
 * left after `ctx.bound` (or just `ctx.names`) are the axes, and `inferPlotOver` chooses.
 * Undefined when nothing fits: no axis, too many, mixed domains, a value with no picture.
 * Letter conventions are off unless asked for, as in `inferControls`.
 */
export function inferPlot(expr: Json, ctx: PlotContext = {}): PlotChoice | undefined {
  const kind = valueKind(expr);
  if (kind === "other") return undefined;
  if (kind === "list") return { head: ctx.joined ? "ListLinePlot" : "ListPlot", variables: [] };
  const names = (ctx.names ?? freeSymbols(expr)).filter((n) => !ctx.bound?.has(n));
  return inferPlotOver(names, ctx);
}

// --- to Manipulate's tuples ----------------------------------------------------------

const epsilNumber = (n: number): string => String(Number(n.toPrecision(12)));

/** A spec as the `params` tuple `parseControls` reads. */
export function paramsOf(spec: ControlSpec): string | undefined {
  const { name, domain, start, controlType } = spec;
  const type = controlType === undefined ? "" : `, ${controlType}`;
  switch (domain.kind) {
    case "integers":
      return `{{${name}, ${String(start)}}, ${domain.min}, ${domain.max}, 1${type}}`;
    case "reals":
      return `{{${name}, ${epsilNumber(Number(start))}}, ${epsilNumber(domain.min)}, ${epsilNumber(domain.max)}, ${epsilNumber(domain.step)}${type}}`;
    case "choices": {
      // Bare names are symbols (`Natural | Adic`): the list as they are, bound as the symbol.
      if (domain.values.every(isSymbolName) && isSymbolName(start)) {
        return `{{${name}, ${start}}, {${domain.values.join(", ")}}${type}}`;
      }
      // Numbers as they are, strings quoted (they may be quoted already, `'a'`, in a type).
      const entries = domain.values.map((v) => (typeof v === "string" ? `"${labelOf(v)}"` : v));
      if (entries.some((v) => typeof v !== "string" && typeof v !== "number")) return undefined;
      const first = typeof start === "string" ? `"${labelOf(start)}"` : String(start);
      return `{{${name}, ${first}}, {${entries.join(", ")}}${type}}`;
    }
    case "booleans":
      return `{{${name}, ${String(start)}}, Boolean${type}}`;
    case "points": {
      const [re, im] = Array.isArray(start) ? (start as Json[]).slice(1) : [0, 0];
      return `{{${name}, ${String(re)}, ${String(im)}}, Complex${type}}`;
    }
    case "any":
      return `{{${name}, ${typeof start === "string" ? start : "''"}}, String${type}}`;
    default:
      return undefined;
  }
}

// --- from a head's signature ---------------------------------------------------------

/** One parameter of a head's typed signature (`@notatio/manifest`'s `Parameter`). */
export interface SignatureParameter {
  readonly name?: string;
  readonly type: string;
  readonly optional?: boolean;
  readonly variadic?: boolean;
}

/** A head and its parameters' types: what turns the literals of a call into controls. */
export interface HeadSignature {
  readonly head: string;
  readonly parameters: readonly SignatureParameter[];
  /** The largest safe value of the first integer parameter (a record's `maxSize`): a type-like upper bound. */
  readonly maxSize?: number;
  /**
   * The explorer's size stepper (`explorerOf`'s `size`) and the argument position it moves: the
   * parameter at `index` takes exactly these bounds, start clamped into them, in place of `maxSize`.
   */
  readonly size?: { readonly min: number; readonly max: number; readonly index: number };
  /** The finite values of the head's options, by key (a record's `optionValues`). */
  readonly options?: Readonly<Record<string, readonly (string | number | boolean)[]>>;
}

/** `Key -> value` as a `Rule`, `KeyValuePair` or the capitalised-key `Tuple` it canonicalises to (not `@notatio/engine`'s `ruleOf`: that would load the engine). */
function ruleOf(node: Json): { name: string; value: Json } | undefined {
  const parts = Array.isArray(node) ? node : (node as { fn?: unknown[] } | null)?.fn;
  if (!Array.isArray(parts) || parts.length !== 3) return undefined;
  if (parts[0] !== "Rule" && parts[0] !== "KeyValuePair" && parts[0] !== "Tuple") return undefined;
  const name = symbolOf(parts[1]);
  return name !== undefined && /^\p{Lu}/u.test(name) ? { name, value: parts[2] } : undefined;
}

/** An option value as MathJSON: `True`/`False`, a `'quoted'` string, a number. */
const optionJson = (v: string | number | boolean): Json =>
  typeof v === "boolean" ? (v ? "True" : "False") : typeof v === "string" ? `'${v}'` : v;

/** An option's value as written in an example, in `optionJson`'s spelling (a bare symbol stays bare); undefined for anything else. */
function writtenValue(node: Json): string | number | undefined {
  const word = symbolOf(node);
  if (word !== undefined) return word;
  const str = (node as { str?: unknown } | null)?.str;
  if (typeof str === "string") return `'${str}'`;
  if (typeof node === "string" && /^'.*'$/s.test(node)) return node;
  return numberOf(node);
}

/** The `|`-separated members of a type, leaving those inside `<>`, `()`, `[]`, `{}`. */
function unionMembers(type: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < type.length; i++) {
    const c = type[i];
    if ("<([{".includes(c)) depth++;
    else if (">)]}".includes(c) && !(c === ">" && type[i - 1] === "-")) depth--;
    else if (c === "|" && depth === 0) {
      parts.push(type.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(type.slice(from).trim());
  return parts;
}

/** `type` without the parentheses that wrap all of it, as a parameter's `(complex | infinity)?` leaves them. */
function unwrapped(type: string): string {
  const t = type.trim();
  // `broadcastable<T>` maps over a collection of `T`; a control draws the scalar.
  if (t.startsWith("broadcastable<") && t.endsWith(">")) {
    let angle = 0;
    let closesAtEnd = true;
    for (let i = "broadcastable".length; i < t.length - 1 && closesAtEnd; i++) {
      if (t[i] === "<") angle++;
      else if (t[i] === ">" && --angle === 0) closesAtEnd = false;
    }
    if (closesAtEnd) return unwrapped(t.slice("broadcastable<".length, -1));
  }
  if (!t.startsWith("(") || !t.endsWith(")")) return t;
  let depth = 0;
  for (let i = 0; i < t.length - 1; i++) {
    if (t[i] === "(") depth++;
    else if (t[i] === ")" && --depth === 0) return t;
  }
  return unwrapped(t.slice(1, -1));
}

/** The part of a (possibly union) type that a control can draw: the first member with a spec. */
function controllable(type: string): string | undefined {
  const t = unwrapped(type);
  if (literalChoices(t) !== undefined) return t;
  return unionMembers(t).find((m) => specOfType("_", m, undefined) !== undefined);
}

export { controllable as controllableType };

export type NumericDomain = "integer" | "real" | "complex";

const INFINITIES = new Set(["infinity", "signed_infinity", "+oo", "-oo"]);
const DOMAIN_RANK: Readonly<Record<NumericDomain, number>> = { integer: 0, real: 1, complex: 2 };

/**
 * The domain a numeric type ranges over: the widest of its members (`complex | infinity` is
 * complex), infinities aside. Undefined if any member is not a number, or none is.
 */
export function numericDomainOf(type: string): NumericDomain | undefined {
  let domain: NumericDomain | undefined;
  for (const member of unionMembers(unwrapped(type))) {
    if (INFINITIES.has(member)) continue;
    const { base } = splitType(member);
    const d: NumericDomain | undefined = INTEGER_TYPES.has(base)
      ? "integer"
      : REAL_TYPES.has(base)
        ? "real"
        : COMPLEX_TYPES.has(base)
          ? "complex"
          : undefined;
    if (d === undefined) return undefined;
    if (domain === undefined || DOMAIN_RANK[d] > DOMAIN_RANK[domain]) domain = d;
  }
  return domain;
}

/** The ends a numeric type states (`real<0..1>`), of its first member; none where it states none. */
export function typeBounds(type: string): { lo?: number; hi?: number } {
  const { lo, hi } = splitType(unionMembers(unwrapped(type))[0] ?? "");
  return { ...(lo === undefined ? {} : { lo }), ...(hi === undefined ? {} : { hi }) };
}

const numberOf = (node: Json): number | undefined =>
  typeof node === "number"
    ? node
    : typeof (node as { num?: unknown } | null)?.num === "string"
      ? Number((node as { num: string }).num)
      : undefined;

/** A lifted integer runs to the literal or this, whichever is larger; only a type bound widens it (a collection's cost grows fast). */
const LIFT_SPAN = 6;

/**
 * `expr` with the literals at TYPED parameter positions of its first call of `signature.head`
 * replaced by symbols, and a hint for each: its type, and the literal as its start. A position
 * typed `any`, or of a type no control draws, stays as written.
 */
export function liftLiterals(expr: Json, signature: HeadSignature): { body: Json; hints: Record<string, ControlHint> } {
  const hints: Record<string, ControlHint> = {};
  const taken = new Set<string>();
  const collect = (node: Json): void => {
    if (typeof node === "string") taken.add(node);
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && typeof node === "object") {
      const { sym, fn } = node as { sym?: unknown; fn?: unknown[] };
      if (typeof sym === "string") taken.add(sym);
      fn?.forEach(collect);
    }
  };
  collect(expr);

  const last = signature.parameters.at(-1);
  // The cap belongs to the size parameter: the first integer lifted.
  let capped = false;
  const liftArg = (arg: Json, i: number): Json => {
    const param = signature.parameters[i] ?? (last?.variadic ? last : undefined);
    const type = param === undefined ? undefined : controllable(param.type);
    if (param === undefined || type === undefined) return arg;
    const word = symbolOf(arg);
    const start = word === "True" || word === "False" ? word : numberOf(arg);
    if (start === undefined) return arg;
    const bounds = splitType(type);
    const fits =
      typeof start === "string"
        ? bounds.base === "boolean"
        : INTEGER_TYPES.has(bounds.base)
          ? Number.isInteger(start)
          : REAL_TYPES.has(bounds.base) || literalChoices(type) !== undefined;
    if (!fits) return arg;
    const written = param.name !== undefined && /^\p{Ll}\w*$/u.test(param.name) ? param.name : `p${i + 1}`;
    const name = taken.has(written) || written in hints ? `p${i + 1}` : written;
    if (taken.has(name) || name in hints) return arg;
    // The record's cap bounds the size parameter, tighter than any type bound; else a small span.
    const stepper = signature.size?.index === i ? signature.size : undefined;
    if (stepper !== undefined) capped = true;
    const upper = (hi: number | undefined, from: number): number => {
      if (stepper !== undefined) return stepper.max;
      const sized = !capped && signature.maxSize !== undefined;
      if (sized) capped = true;
      return sized ? Math.min(hi ?? Infinity, signature.maxSize as number) : (hi ?? Math.max(LIFT_SPAN, from));
    };
    hints[name] = {
      type,
      start,
      // An integer runs over a small span from zero, or to the literal if that lies outside it.
      ...(typeof start === "number" && INTEGER_TYPES.has(bounds.base)
        ? { min: stepper?.min ?? bounds.lo ?? Math.min(0, start), max: upper(bounds.hi, start) }
        : {}),
    };
    return name;
  };

  // `Key -> value` for an option whose values a record lists: the value becomes a control that starts there.
  const liftOption = (arg: Json): Json => {
    const rule = signature.options === undefined ? undefined : ruleOf(arg);
    const allowed =
      rule === undefined
        ? undefined
        : Object.hasOwn(signature.options!, rule.name)
          ? signature.options![rule.name]
          : undefined;
    if (rule === undefined || allowed === undefined || allowed.length < 2) return arg;
    const start = writtenValue(rule.value as Json);
    // An example that writes a symbol (`ElementOrder -> Adic`) is choosing among symbols, not strings.
    const symbolic = isSymbolName(start) && start !== "True" && start !== "False";
    const values = allowed.map((v) => (symbolic && typeof v === "string" ? v : optionJson(v)));
    if (start === undefined || !values.includes(start)) return arg;
    const name = rule.name.replace(/^./, (c) => c.toLowerCase());
    if (taken.has(name) || name in hints) return arg;
    const boolean = values.length === 2 && values.includes("True") && values.includes("False");
    hints[name] = boolean ? { type: "boolean", start } : { choices: values, start };
    const next = (Array.isArray(arg) ? [...arg] : [...(arg as { fn: unknown[] }).fn]) as Json[];
    next[2] = name;
    return Array.isArray(arg) ? next : { ...(arg as object), fn: next };
  };

  let done = false;
  const lift = (node: Json): Json => {
    if (done) return node;
    const fn = (node as { fn?: unknown[] } | null)?.fn;
    const parts = Array.isArray(node) ? (node as Json[]) : Array.isArray(fn) ? (fn as Json[]) : undefined;
    if (parts === undefined) return node;
    const rebuilt = (next: Json[]): Json => (Array.isArray(node) ? next : { ...(node as object), fn: next });
    if (parts[0] !== signature.head) return rebuilt(parts.map((p, i) => (i === 0 ? p : lift(p))));
    done = true;
    return rebuilt([parts[0], ...parts.slice(1).map((arg, i) => liftOption(liftArg(arg, i)))]);
  };
  return { body: lift(expr), hints };
}

/**
 * The controls for the typed arguments of a call: `IntegerPartitions(8)` with
 * `(integer, any?, any?)` is `n`, an integer from 0 to 12 starting at 8. Typed positions only.
 */
export function inferFromSignature(
  expr: Json,
  signature: HeadSignature,
  ctx: Omit<InferContext, "hints" | "names"> = {},
): { body: Json; specs: ControlSpec[] } {
  const { body, hints } = liftLiterals(expr, signature);
  return { body, specs: inferControls(body, { ...ctx, hints, names: Object.keys(hints) }) };
}
