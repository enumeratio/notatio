// An expression written in Epsil, compute-engine's own surface syntax, read into MathJSON.
// Web-component attributes (`<graphics-box value>`, `<notatio-manipulate>` slots, …) and
// cells each take one: no statements or effects (assignment, declarations, control flow,
// pragmas, sequences), which `parseExpression` reports rather than evaluates. Parsing and
// serialization are compute-engine's own (`parseEpsil` / `serializeEpsil`); this module adds
// that check and the slot helpers.
//
// Slots use compute-engine's native pattern notation: a named **wildcard**
// `_name` is a hole filled from the parameter `name` (see `collectWildcards`; the
// element fills them with CE's own `.subs`). Epsil's `$…$` LaTeX islands need a `parseLatex`
// hook via `ce`; inside an island implicit multiplication works, so a product of
// symbols needs an explicit `*` only outside one.

import { ComputeEngine as Engine } from "@cortex-js/compute-engine";
import {
  type ComputeEngine,
  epsilDiagnosticMessage,
  type MathJsonExpression,
  parseEpsil,
  resolveLibraryNames,
  serializeEpsil,
} from "@cortex-js/compute-engine/epsil";
import { declaredOptions } from "./graphics-options.ts";

let sharedEngine: ComputeEngine | undefined;
/** A standard-library engine for callers that don't pass their own. */
const libraryEngine = (): ComputeEngine => (sharedEngine ??= new Engine() as unknown as ComputeEngine);

/** Heads that make an input a statement/effect rather than a plain expression. */
const STATEMENT_HEADS = new Set([
  "Assign",
  "Declare",
  "Block",
  "Sequence",
  "Do",
  "If",
  "Which",
  "While",
  "Loop",
  "Return",
  "Print",
  "Function", // a lambda is a definition, not a value we plot/substitute, but see `functionOptionValues`
]);

export interface ParseExpressionOptions {
  /** Parses `$…$` LaTeX islands; typically `(tex) => ce.parse(tex).json`. */
  parseLatex?: (latex: string) => MathJsonExpression;
  /**
   * Statement heads to let through anyway -- a notebook cell binds with `Assign`, and
   * is otherwise an expression.
   */
  allow?: Iterable<string>;
  /**
   * The engine a lowercase Epsil spelling (`sin`, `print`, …) resolves against, back to the
   * library name it stands for (`Sin`, `Print`); `parseEpsil` alone leaves the raw lowercase
   * head. Pass the engine the result will run on, so its bindings shadow the library;
   * without one, a shared standard-library engine resolves the names.
   */
  ce?: ComputeEngine;
  /**
   * The options a head declares, by which a LaTeX `Name \to v` in its arguments is read as the
   * option `Name -> v` and not as an arrow (`rulesInCalls`). Left out, it is the graphics heads'
   * own (`declaredOptions`); pass one to add the heads of a library.
   */
  optionsOf?: (head: string) => ReadonlySet<string>;
}

export interface ParseExpressionResult {
  /** The parsed expression as MathJSON (with Epsil source decorations). */
  json: MathJsonExpression;
  /** Named wildcards present, e.g. `["_a", "_w"]` — the slots to fill. */
  wildcards: string[];
  /** Diagnostic messages; empty iff the input is a valid expression. */
  errors: string[];
  /** `errors` again, each with the span of `src` it is about when there is one. */
  diagnostics: ExpressionDiagnostic[];
}

export interface ExpressionDiagnostic {
  /** compute-engine's code and its arguments, or a sentence of our own. */
  message: string;
  /** The code alone, and compute-engine's sentence for it; absent from our own complaints. */
  code?: string;
  sentence?: string;
  /** Offsets into the source, `[start, end)`; absent for a whole-input complaint. */
  range?: [number, number];
}

/** Flatten an Epsil diagnostic message (a string or a `[code, ...args]` tuple). */
const diagText = (m: unknown): string => (Array.isArray(m) ? m.join(" ") : typeof m === "string" ? m : String(m));

/** The function head of a MathJSON node, or undefined if it is not a function. */
const headOf = (node: unknown): string | undefined => {
  if (Array.isArray(node)) return typeof node[0] === "string" ? node[0] : undefined;
  const fn = (node as { fn?: unknown[] })?.fn;
  if (Array.isArray(fn)) return typeof fn[0] === "string" ? fn[0] : undefined;
  return undefined;
};

/** The symbol name of a MathJSON node, or undefined. */
const symOf = (node: unknown): string | undefined => {
  if (typeof node === "string") return node;
  const sym = (node as { sym?: unknown })?.sym;
  return typeof sym === "string" ? sym : undefined;
};

/** Walk every node of a MathJSON tree (arrays and the `{fn:[…]}` object form). */
function walk(node: unknown, visit: (n: unknown) => void): void {
  visit(node);
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
  } else {
    const fn = (node as { fn?: unknown[] })?.fn;
    if (Array.isArray(fn)) for (const child of fn) walk(child, visit);
  }
}

/** A named wildcard is a symbol `_name` (CE's pattern hole); bare `_`/`__` skipped. */
const wildcardName = (sym: string | undefined): string | undefined =>
  sym && /^_\p{L}[\p{L}\p{M}\p{N}]*$/u.test(sym) ? sym : undefined;

/** The named wildcards in a parsed expression, deduplicated in first-seen order. */
export function collectWildcards(json: MathJsonExpression): string[] {
  const seen = new Set<string>();
  walk(json, (n) => {
    const w = wildcardName(symOf(n));
    if (w) seen.add(w);
  });
  return [...seen];
}

/**
 * Resolve the keys of rules (`isPrime -> Teal`, `isIrreducible && !isPrime -> Teal`) as
 * `resolveLibraryNames` resolves everything else: it leaves a rule's key as written, so a name
 * Epsil spells in lowercase (`isPrime`, how `IsPrime` prints) would read back as another name.
 */
function resolveRuleKeys(json: MathJsonExpression, src: string, ce: ComputeEngine): void {
  walk(json, (n) => {
    const fn = Array.isArray(n) ? n : (n as { fn?: unknown[] })?.fn;
    if (!Array.isArray(fn) || headOf(n) !== "KeyValuePair" || fn[1] === undefined) return;
    if (typeof fn[1] === "object") resolveLibraryNames(fn[1] as MathJsonExpression, src, ce);
  });
}

/**
 * Read a `->` in a call's arguments as `Rule`. Epsil parses `a -> b` to `KeyValuePair`, the
 * dictionary-entry constructor, which compute-engine canonicalises to a `Tuple` that broadcast
 * threads over; an option is a `Rule`. A pair directly inside a `Dictionary` (`{a -> 1}`) or `Association` is
 * data and stays, as does a bare top-level pair.
 *
 * LaTeX's `a \to b` parses to `To(a, b)`, which is also a limit's arrow and a function type's. It
 * is a `Rule` only where `a` is an option its enclosing head declares (`optionsOf`), and then in
 * that option's value too, for a rule or a list of rules (`ColorRules \to [IsPrime \to Teal]`).
 * Any other `To` stays.
 */
export function rulesInCalls(
  json: MathJsonExpression,
  optionsOf: (head: string) => ReadonlySet<string> = declaredOptions,
): void {
  const callOf = (node: unknown): unknown[] | undefined => {
    const fn = Array.isArray(node) ? node : (node as { fn?: unknown[] })?.fn;
    return Array.isArray(fn) ? fn : undefined;
  };
  const isArrow = (fn: unknown[] | undefined): boolean => fn?.[0] === "To" && fn.length === 3;
  // An option's value: a rule, or rules in a list at any depth of lists, not inside another call.
  const rules = (node: unknown): void => {
    const fn = callOf(node);
    if (fn === undefined) return;
    if (isArrow(fn)) fn[0] = "Rule";
    else if (fn[0] === "List") for (const entry of fn.slice(1)) rules(entry);
  };
  const visit = (node: unknown, inCall: boolean): void => {
    const fn = callOf(node);
    if (fn === undefined) return;
    const head = fn[0];
    if (inCall && head === "KeyValuePair") fn[0] = "Rule";
    const options = typeof head === "string" ? optionsOf(head) : undefined;
    if (options?.size)
      for (const child of fn.slice(1)) {
        const arrow = callOf(child);
        if (arrow === undefined || !isArrow(arrow) || !options.has(symOf(arrow[1]) ?? "")) continue;
        arrow[0] = "Rule";
        rules(arrow[2]);
      }
    for (const child of fn.slice(1)) visit(child, head !== "Dictionary" && head !== "Association");
  };
  visit(json, false);
}

/**
 * `json` without the `Program` Epsil reads every source into: a program of one statement is that
 * statement, so `2x + 1` is the sum and `Block(a := 1, a)` is the block. An empty program or one
 * of several statements stays a `Program`.
 */
export function withoutProgram<T>(json: T): T {
  const fn = Array.isArray(json) ? json : (json as { fn?: unknown[] } | null)?.fn;
  return Array.isArray(fn) && fn[0] === "Program" && fn.length === 2 ? (fn[1] as T) : json;
}

/**
 * The `Function`s a declared option's value may be (the wiki's Speculative-Plotting, §10.8): the value
 * itself, or an entry of it when it is a list (`MeshFunctions -> [Function(…), z]`). A lambda anywhere
 * else stays a statement.
 */
function functionOptionValues(json: unknown, optionsOf: (head: string) => ReadonlySet<string>): Set<unknown> {
  const admitted = new Set<unknown>();
  const callOf = (node: unknown): unknown[] | undefined => {
    const fn = Array.isArray(node) ? node : (node as { fn?: unknown[] })?.fn;
    return Array.isArray(fn) ? fn : undefined;
  };
  const admit = (value: unknown): void => {
    if (headOf(value) === "Function") admitted.add(value);
    else if (headOf(value) === "List") for (const entry of callOf(value)!.slice(1)) admit(entry);
  };
  walk(json, (node) => {
    const fn = callOf(node);
    const head = fn?.[0];
    if (fn === undefined || typeof head !== "string") return;
    const options = optionsOf(head);
    if (options.size === 0) return;
    for (const arg of fn.slice(1)) {
      const rule = callOf(arg);
      if (rule?.[0] === "Rule" && rule.length === 3 && options.has(symOf(rule[1]) ?? "")) admit(rule[2]);
    }
  });
  return admitted;
}

/** `If(c, a, b)`: a conditional with both branches is a value (`a if c else b`); one branch is an effect. */
function isConditionalValue(n: unknown): boolean {
  const fn = Array.isArray(n) ? n : (n as { fn?: unknown[] })?.fn;
  return Array.isArray(fn) && fn[0] === "If" && fn.length === 4;
}

/**
 * Parse one Epsil expression. Returns the MathJSON, its slot wildcards, and any
 * diagnostics — an Epsil parse error, or a statement/effect head. Never throws.
 */
export function parseExpression(src: string, options?: ParseExpressionOptions): ParseExpressionResult {
  const [parsed, diagnostics] = parseEpsil(src, undefined, options);
  const json = withoutProgram(parsed);
  resolveLibraryNames(json, src, options?.ce ?? libraryEngine());
  resolveRuleKeys(json, src, options?.ce ?? libraryEngine());
  rulesInCalls(json, options?.optionsOf);
  const found: ExpressionDiagnostic[] = diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => ({
      message: diagText(d.message),
      code: Array.isArray(d.message) ? String(d.message[0]) : String(d.message),
      sentence: epsilDiagnosticMessage(d),
      ...(d.range ? { range: [d.range[0], d.range[1]] } : {}),
    }));
  const allowed = new Set(options?.allow);
  // A `Cell`'s input is a cell, and a cell may be one `:=` binding (`Cell(a := 5)`).
  const cellBindings = new Set<unknown>();
  walk(json, (n) => {
    if (headOf(n) !== "Cell") return;
    const input = Array.isArray(n) ? n[1] : (n as { fn: unknown[] }).fn[1];
    if (headOf(input) === "Assign") cellBindings.add(input);
  });
  const lambdas = functionOptionValues(json, options?.optionsOf ?? declaredOptions);
  walk(json, (n) => {
    const head = headOf(n);
    if (
      head &&
      STATEMENT_HEADS.has(head) &&
      !allowed.has(head) &&
      !cellBindings.has(n) &&
      !isConditionalValue(n) &&
      !lambdas.has(n)
    ) {
      const at = (n as { sourceOffsets?: [number, number] }).sourceOffsets;
      found.push({ message: `${head} is not allowed in an expression`, ...(at ? { range: [at[0], at[1]] } : {}) });
    }
  });
  return { json, wildcards: collectWildcards(json), errors: found.map((d) => d.message), diagnostics: found };
}

/** A diagnostic as a reader's line: its code, what it says, and where it starts (from 1, as a cell's hint counts). */
export function describeDiagnostic({ message, code, sentence, range }: ExpressionDiagnostic): string {
  const said = code === undefined ? message : `${code}: ${sentence}`;
  return range ? `${said} (at ${range[0] + 1})` : said;
}

/** `json` with each `Rule` as the `KeyValuePair` Epsil spells `->`, the inverse of `rulesInCalls`. */
export function ruleAsPair(json: MathJsonExpression): MathJsonExpression {
  if (Array.isArray(json)) {
    const [head, ...ops] = json.map((n) => ruleAsPair(n as MathJsonExpression));
    // `a -> b -> c` doesn't read back, so a rule holding a pair keeps its call form.
    const pair = head === "Rule" && !ops.some((op) => ["KeyValuePair", "Rule"].includes(headOf(op) ?? ""));
    return [pair ? "KeyValuePair" : head, ...ops] as MathJsonExpression;
  }
  const fn = (json as { fn?: unknown[] } | null)?.fn;
  if (Array.isArray(fn)) return { ...(json as object), fn: ruleAsPair(fn as never) } as MathJsonExpression;
  return json;
}

/**
 * Serialize MathJSON back to Epsil text. `libraryNames: "mathjson"` keeps a library name as it is
 * declared (`NonNegativeIntegers`), for text a reader will see and retype; the default is Epsil's
 * lowercase spelling (`nonNegativeIntegers`), which reads back the same with an engine.
 */
export function serializeExpression(
  json: MathJsonExpression,
  options?: { libraryNames?: "epsil" | "mathjson" },
): string {
  return serializeEpsil(ruleAsPair(json), options);
}
