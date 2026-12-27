// A plot's expression compiled where the definitions are: in a kernel (`kernel-host.ts`'s
// `compile`), or on the page's own engine when there is none. The page gets source text, and
// runs it with no engine of its own (`@notatio/components`' `plot-kernel.ts`).

import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { compile } from "@cortex-js/compute-engine/compile";
import type { StoredIntervalJavaScript } from "@cortex-js/compute-engine/interval";
import { ce0204Decline, runtimeHelpers, selfContainedCode } from "@notatio/engine/compiled";
import { withGLSL } from "@notatio/analytic/shader";
import { strOf } from "./mathjson.ts";
import { interpretedSampler, type PlotRuntime, type Scope } from "./plot-sample.ts";

/** What to compile a plot's expression to. */
export interface PlotCompileSpec {
  /** `javascript`: an expression over the scope `_` (and compute-engine's helpers `_SYS`).
   *  `glsl`: a `float plotFn(float vx, float vy)` function, for the GPU grid. */
  readonly target: "javascript" | "glsl";
  /** The plot's variables, in order, for `glsl`; the free names stand in when absent. */
  readonly vars?: readonly string[];
  /** Compile each element of a list on its own: one curve, or one component, per element. */
  readonly each?: boolean;
  /** Wildcard values (`_a` → 2) compiled in, for a target with no scope to read them from. */
  readonly bindings?: Readonly<Record<string, number>>;
  /**
   * `glsl`: the items together as one unit of `float field<k>(vx, vy, …params)` functions (`unit`), for a
   * shader that draws them per pixel. `params` are the names left free, which the shader passes as
   * trailing arguments: a wildcard moving costs an upload, not a compile.
   */
  readonly fields?: boolean;
  readonly params?: readonly string[];
  /**
   * With `fields`: a `RegionFunction`'s margin, the unit's last field. `vars` names its own two arguments,
   * which are passed the plot's variables by position. No unit comes back unless it compiles too.
   */
  readonly mask?: { readonly json: unknown; readonly vars: readonly [string, string] };
  /** `javascript`: also compile each item to `interval-js` (`CompiledItem.interval`), for `Exclusions -> Automatic`. */
  readonly interval?: boolean;
}

/** One compiled curve, surface or component. */
export interface CompiledItem {
  /** The canonical MathJSON, for a page that samples it itself when there's no `code`. */
  readonly json: unknown;
  readonly label: string;
  /** The compiled source, when the target could compile it. */
  readonly code?: string;
  /** Why it has no `code`, when its shape computes a wrong compiled answer (`ce0204Decline`): `ce-0204:<defect>: …`. */
  readonly declined?: string;
  /** Its value, when it has no free names. */
  readonly value?: number;
  /** Its two values, when it's a pair of numbers (a data point). */
  readonly point?: readonly [number, number];
  /** `Callout(f, label)`'s label, and the x it points at when `Callout(f, label, x)` gives one. */
  readonly callout?: { readonly text: string; readonly at?: number };
  /**
   * Which clause of each `Which` (a lowered `Piecewise`) the item selects, as one number that changes
   * where a clause does. The sampler bisects on it to cut a curve at a jump between clauses.
   */
  readonly piece?: CompiledItem;
  /** The item compiled to `interval-js`, when `PlotCompileSpec.interval` asks and the engine can. */
  readonly interval?: StoredIntervalJavaScript;
}

export interface CompiledPlot {
  /** The free names, sorted, wildcards (`_a`) included: a scope fills them. */
  readonly unknowns: readonly string[];
  /** Whether the expression was a list split into its elements (`each`). */
  readonly list: boolean;
  readonly items: readonly CompiledItem[];
  /**
   * A list whose elements are themselves lists (`[(x1(t), y1(t)), (x2(t), y2(t))]`), each element's
   * components compiled on their own: the curves of a parametric plot of several. Absent otherwise.
   */
  readonly curves?: readonly (readonly CompiledItem[])[];
  /** `fields`: the items as one GLSL unit, when every one compiled. */
  readonly unit?: string;
}

/**
 * compute-engine's helpers for compiled JavaScript (`_SYS`: integer powers, gamma, …), which come
 * only with an engine: a compiled function carries them.
 */
export function systemHelpersOf(ce: ComputeEngine): unknown {
  return runtimeHelpers(ce);
}

/**
 * The runtime of a host with an engine in process: its compiled-code helpers, `scope` (the analytic
 * kernels, where the plot calls them), and the engine itself for an item that has no code.
 */
export const engineRuntime = (ce: ComputeEngine, scope: Scope = {}): PlotRuntime => ({
  sys: systemHelpersOf(ce),
  scope,
  evaluate: interpretedSampler(ce as never),
});

const LIST_HEADS = new Set(["List", "Set", "Tuple", "Sequence"]);

// `ops` lives on compute-engine's narrowed function interface; read it structurally.
const opsOf = (e: Expression): readonly Expression[] | undefined =>
  (e as unknown as { ops?: readonly Expression[] }).ops;

const numeric = (e: Expression): number | undefined => {
  if (e.unknowns.length > 0) return undefined;
  const re = e.N().re;
  return typeof re === "number" && Number.isFinite(re) ? re : undefined;
};

/** The shader's pass cap on a loop (compute-engine's default); past it the loop stops with NaN. */
const PASS_CAP = 10_000;

/**
 * The GLSL `body` (statements ending in their own `return`, or an expression) and helper `preamble` of
 * `expr`; undefined where the plot takes its CPU path: a form outside the GLSL fragment (`Random`, a
 * matrix, a head with no shader lowering, a symbol with no numeric type), or a loop the pass cap can
 * reach, which would give NaN where the CPU path sums on. The cap reaches a loop when the code changes
 * with the cap: compiled at twice the cap, a loop that stays inside it reads the same (an
 * `iterationBudget` lift instead would let a large bound hang the GPU). `fallback: false` makes a
 * decline throw.
 */
function shaderOf(expr: Expression): { body: string; preamble: string } | undefined {
  const at = (iterationBudget: number) =>
    compile(expr, { to: "glsl", fallback: false, iterationBudget }) as {
      success?: boolean;
      code?: string;
      preamble?: string;
    };
  const r = at(PASS_CAP);
  if (!r?.success || !r.code) return undefined;
  const wider = at(2 * PASS_CAP);
  if (wider.code !== r.code || wider.preamble !== r.preamble) return undefined;
  return { body: /\breturn\b/.test(r.code) ? r.code : `return ${r.code};`, preamble: r.preamble ?? "" };
}

/**
 * A bivariate expression as a GLSL `plotFn`; the library kernels it reaches come first so its heads resolve,
 * then the target's helper preamble, which defines the `_gpu_*` functions the body calls
 * (`_gpu_ir_gamma` for `Gamma`).
 */
export function toGlslFn(expr: Expression, vx: string, vy: string): string | undefined {
  try {
    // A shape of a wrong compiled answer (`ce0204Decline`) is drawn by the CPU path too.
    if (ce0204Decline(expr.json) !== undefined) return undefined;
    const shader = shaderOf(expr);
    if (shader === undefined) return undefined;
    return withGLSL(`${shader.preamble}\nfloat plotFn(float ${vx}, float ${vy}) { ${shader.body} }`);
  } catch {
    return undefined;
  }
}

/** A GLSL preamble's top-level definitions, each from its signature to its closing brace. */
const definitionsOf = (preamble: string): string[] =>
  preamble
    .split(/\n(?=[A-Za-z_]\w*[ \t]+\w+[ \t]*\([^;{}]*\)[ \t]*\{)/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk !== "");

/**
 * Bivariate expressions as one GLSL unit: `float field<k>(vx, vy, …params)` for the k-th, after the
 * helpers they call, each defined once however many of them call it. Undefined when any one has no
 * shader (`toGlslFn`'s cases).
 */
export function toGlslFields(
  exprs: readonly Expression[],
  vx: string,
  vy: string,
  params: readonly string[] = [],
  mask?: { readonly expr: Expression; readonly vars: readonly [string, string] },
): string | undefined {
  try {
    const helpers = new Set<string>();
    const fields: string[] = [];
    const signature = [vx, vy, ...params].map((name) => `float ${name}`).join(", ");
    const define = (name: string, args: string, expr: Expression): boolean => {
      if (ce0204Decline(expr.json) !== undefined) return false;
      const shader = shaderOf(expr);
      if (shader === undefined) return false;
      for (const definition of definitionsOf(shader.preamble)) helpers.add(definition);
      fields.push(`float ${name}(${args}) { ${shader.body} }`);
      return true;
    };
    for (const [k, expr] of exprs.entries()) if (!define(`field${k}`, signature, expr)) return undefined;
    if (mask !== undefined) {
      const bound = [...mask.vars, ...params];
      // A name the margin reads that no argument carries has no value in a shader.
      if (mask.expr.unknowns.some((name) => !bound.includes(name))) return undefined;
      if (!define("regionMargin", bound.map((name) => `float ${name}`).join(", "), mask.expr)) return undefined;
      const passed = [vx, vy, ...params].join(", ");
      fields.push(`float field${exprs.length}(${signature}) { return regionMargin(${passed}); }`);
    }
    return withGLSL([...helpers, ...fields].join("\n"));
  } catch {
    return undefined;
  }
}

function compileItem(
  e: Expression,
  spec: PlotCompileSpec,
  unknowns: readonly string[],
  withPiece = true,
): CompiledItem {
  // `Callout(f, label)` is the curve `f`; the label rides on the item.
  const called = e.operator === "Callout" ? opsOf(e) : undefined;
  if (called !== undefined && called.length >= 2) {
    const [body, label, at] = called;
    const text = strOf(label!.json) ?? label!.toString();
    const x = at === undefined ? undefined : numeric(at);
    return { ...compileItem(body!, spec, unknowns, withPiece), callout: { text, ...(x !== undefined && { at: x }) } };
  }
  const item: { -readonly [K in keyof CompiledItem]: CompiledItem[K] } = { json: e.json, label: e.toString() };
  const value = numeric(e);
  if (value !== undefined) item.value = value;
  const ops = opsOf(e);
  if (ops !== undefined && ops.length === 2 && LIST_HEADS.has(e.operator)) {
    const [a, b] = ops.map(numeric);
    if (a !== undefined && b !== undefined) item.point = [a, b];
  }
  const declined = ce0204Decline(e.json);
  if (declined !== undefined) {
    item.declined = declined;
    return item;
  }
  if (spec.target === "glsl") {
    const free = unknowns.filter((u) => !u.startsWith("_"));
    const [vx = free[0] ?? "x", vy = free.find((u) => u !== vx) ?? "y"] = spec.vars ?? [];
    const code = toGlslFn(e, vx, vy);
    if (code !== undefined) item.code = code;
    return item;
  }
  try {
    const r = compile(e, { fallback: false }) as { success?: boolean; code?: string; preamble?: string };
    const code = r?.success ? selfContainedCode(r) : undefined;
    if (code !== undefined) item.code = code;
  } catch {
    // not compilable: the page samples `json` itself
  }
  if (spec.interval === true) {
    try {
      const r = compile(e, { to: "interval-js", fallback: false }) as StoredIntervalJavaScript & { success?: boolean };
      // Plain data only: the result also holds `run`, which cannot cross a kernel's message boundary.
      if (r?.success) {
        const { code, preamble, preambleOnce, preamblePerCall, runtimeVersion, calling } = r;
        item.interval = JSON.parse(
          JSON.stringify({ code, preamble, preambleOnce, preamblePerCall, runtimeVersion, calling }),
        ) as StoredIntervalJavaScript;
      }
    } catch {
      // no interval code: the surface is drawn without the option
    }
  }
  const selector = withPiece ? clauseSelector(e.json) : undefined;
  if (selector !== undefined) item.piece = compileItem(e.engine.box(selector as never), spec, unknowns, false);
  return item;
}

/** Most `Which` an item's selector follows; each is one digit of base `CLAUSE_BASE`, so that many clauses at most. */
const MAX_SWITCHES = 4;
const CLAUSE_BASE = 64;

/**
 * The expression whose value is the clause every `Which` in `json` selects, one base-64 digit each
 * (a clause's 1-based index; 0 when none is true), or none when `json` has no `Which`.
 */
function clauseSelector(json: unknown): unknown {
  const found = new Map<string, unknown[]>();
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    if (node[0] === "Which" && node.length >= 3) found.set(JSON.stringify(node), node);
    for (const part of node.slice(1)) walk(part);
  };
  walk(json);
  const digits = [...found.values()]
    .filter((node) => node.length - 1 < 2 * CLAUSE_BASE)
    .slice(0, MAX_SWITCHES)
    .map((node, k) => {
      const clauses: unknown[] = [];
      for (let i = 1; i + 1 < node.length; i += 2) clauses.push(node[i], (i + 1) / 2);
      const which = ["Which", ...clauses, "True", 0];
      return k === 0 ? which : ["Multiply", CLAUSE_BASE ** k, which];
    });
  if (digits.length === 0) return undefined;
  return digits.length === 1 ? digits[0] : ["Add", ...digits];
}

/**
 * `Piecewise({{value, cond}, …}[, default])` as compute-engine's `Which(cond, value, …, True, default)`:
 * `Piecewise` is not one of its heads, so left alone it neither compiles nor evaluates, and the plot samples
 * to nothing. The default is 0, as in Wolfram. Every route (compiled, interpreted, a kernel's) reads the result.
 */
export function lowerPiecewise(json: unknown): unknown {
  if (!Array.isArray(json)) return json;
  const lowered = json.map((part, k) => (k === 0 ? part : lowerPiecewise(part)));
  if (lowered[0] !== "Piecewise") return lowered;
  const [, cases, fallback = 0] = lowered as [string, unknown, unknown?];
  if (
    !Array.isArray(cases) ||
    cases[0] !== "List" ||
    !cases.slice(1).every((c) => Array.isArray(c) && c[0] === "List" && c.length === 3)
  )
    return lowered;
  const pairs = (cases.slice(1) as unknown[][]).flatMap(([, value, cond]) => [cond, value]);
  return ["Which", ...pairs, "True", fallback];
}

/**
 * `json` compiled as `spec` asks, on `ce`. A plot's variables are real: its samplers pass numbers, and
 * the GPU's real-only lowerings take no complex argument. So the names the expression leaves free are
 * declared real, in a scope of their own, for this compile: an engine that already inferred them
 * complex from an earlier use (`HurwitzZeta(x, y)` boxed once) would otherwise emit code reading a
 * complex value from a number, or refuse a real-only lowering, by the order the page asked in.
 */
export function compilePlot(ce: ComputeEngine, source: unknown, spec: PlotCompileSpec): CompiledPlot {
  const json = lowerPiecewise(source);
  ce.pushScope();
  let names: string[];
  try {
    const mask = spec.mask === undefined ? [] : ce.box(lowerPiecewise(spec.mask.json) as never).unknowns;
    names = [...new Set([...ce.box(json as never).unknowns, ...mask])];
  } finally {
    ce.popScope();
  }
  ce.pushScope();
  try {
    for (const name of names) ce.declare(name, "real");
    return compileIn(ce, json, spec);
  } finally {
    ce.popScope();
  }
}

function compileIn(ce: ComputeEngine, json: unknown, spec: PlotCompileSpec): CompiledPlot {
  const boxed = ce.box(json as never);
  const bound = Object.entries(spec.bindings ?? {});
  const expr = bound.length > 0 ? boxed.subs(Object.fromEntries(bound.map(([k, v]) => [k, ce.number(v)]))) : boxed;
  const unknowns = [...expr.unknowns].toSorted();
  const list = spec.each === true && LIST_HEADS.has(expr.operator) && (opsOf(expr)?.length ?? 0) > 0;
  const items = list ? [...(opsOf(expr) ?? [])] : [expr];
  const parts = list ? items.map((e) => (LIST_HEADS.has(e.operator) ? opsOf(e) : undefined)) : [];
  const curves =
    spec.target === "javascript" && parts.length > 0 && parts.every((p) => p !== undefined && p.length > 0)
      ? parts.map((p) => p!.map((e) => compileItem(e, spec, unknowns)))
      : undefined;
  const compiled = {
    unknowns,
    list,
    items: items.map((e) => compileItem(e, spec, unknowns)),
    ...(curves && { curves }),
  };
  if (spec.target !== "glsl" || spec.fields !== true) return compiled;
  const params = spec.params ?? [];
  const free = unknowns.filter((u) => !u.startsWith("_") && !params.includes(u));
  const [vx = free[0] ?? "x", vy = free.find((u) => u !== vx) ?? "y"] = spec.vars ?? [];
  const mask = spec.mask && {
    expr: ce.box(lowerPiecewise(spec.mask.json) as never),
    vars: spec.mask.vars,
  };
  const unit = toGlslFields(items, vx, vy, params, mask);
  return unit === undefined ? compiled : { ...compiled, unit };
}
