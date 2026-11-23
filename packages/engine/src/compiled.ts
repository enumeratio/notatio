// Epsil definitions compiled to JavaScript by compute-engine's own compiler: at run time, or
// ahead of time into a generated module. The Epsil is the definition; this is only how it runs
// fast. A separate entry (`@notatio/engine/compiled`), so only what compiles pulls in the
// compiler.

import { type Expression, type ComputeEngine, version } from "@cortex-js/compute-engine";
import { compile } from "@cortex-js/compute-engine/compile";
import { createJavaScriptRuntime } from "@cortex-js/compute-engine/runtime";
import { ce0187Decline } from "./ce-0187.ts";

export type MathJSON = number | string | boolean | readonly MathJSON[] | { readonly [key: string]: unknown };

export {
  atPath,
  ce0187Decline,
  CE_0187_DECLINED,
  CE_0187_DEFECTS,
  type Ce0187Defect,
  type Ce0187Hit,
  findCe0187Defects,
} from "./ce-0187.ts";
export type Js = number | boolean | readonly Js[];

/** A compiled definition: its free variables in, a plain JS value out. */
export type CompiledRun = (vars: Record<string, unknown>) => unknown;

/** Generated code's shape: compute-engine's runtime helpers (`_SYS`) and the free variables (`_`). */
export type GeneratedRun = (sys: unknown, vars: Record<string, unknown>) => unknown;

/** MathJSON integers, and lists and tuples of them, as plain JS (a tuple as an array: compiled
 *  code reads both by position); undefined for anything else. */
export function toJs(json: unknown): Js | undefined {
  if (typeof json === "number") return Number.isInteger(json) ? json : undefined;
  if (!Array.isArray(json) || (json[0] !== "List" && json[0] !== "Tuple")) return undefined;
  const out: Js[] = [];
  for (const item of json.slice(1)) {
    const value = toJs(item);
    if (value === undefined) return undefined;
    out.push(value);
  }
  return out;
}

const isRealComplex = (value: unknown): value is { re: number; im: 0 } =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as { re?: unknown }).re === "number" &&
  (value as { im?: unknown }).im === 0;

/** The inverse of `toJs`; undefined for a value compiled code shouldn't have produced (a float
 *  where the interpreter would have kept a rational, say). A complex value with a zero imaginary
 *  part is its real part: compiled code types a `Sum` over an untyped list as complex, and a
 *  branch that answers a literal (`nonEmpty(["Sum", …], 1)` on `[]`) leaves it as `{ re: 1, im: 0 }`. */
export function fromJs(value: unknown): MathJSON | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : undefined;
  if (isRealComplex(value)) return fromJs(value.re);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (!Array.isArray(value)) return undefined;
  const out: MathJSON[] = ["List"];
  for (const item of value) {
    const json = fromJs(item);
    if (json === undefined) return undefined;
    out.push(json);
  }
  return out;
}

/** Every `Function`'s parameters renamed to fresh `_vN`, consistently within its body, so an
 *  expression substituted into it can't be captured by them. A typed parameter
 *  (`["Typed", name, type]`) keeps its type. */
export function freshen(expression: unknown, prefix = "_v"): unknown {
  let next = 0;
  const walk = (node: unknown, names: ReadonlyMap<string, string>): unknown => {
    if (typeof node === "string") return names.get(node) ?? node;
    if (!Array.isArray(node)) return node;
    if (node[0] === "Function" && node.length >= 2) {
      const params = node.slice(2);
      const nameOf = (p: unknown): string | undefined =>
        typeof p === "string" ? p : Array.isArray(p) && p[0] === "Typed" && typeof p[1] === "string" ? p[1] : undefined;
      const inner = new Map(names);
      for (const param of params) {
        const name = nameOf(param);
        if (name !== undefined) inner.set(name, `${prefix}${++next}`);
      }
      const renamed = params.map((p) => {
        const name = nameOf(p);
        if (name === undefined) return p;
        return typeof p === "string" ? inner.get(name)! : ["Typed", inner.get(name)!, ...(p as unknown[]).slice(2)];
      });
      return ["Function", walk(node[1], inner), ...renamed];
    }
    return node.map((child) => walk(child, names));
  };
  return walk(expression, new Map());
}

/** A JavaScript compile result's `code` as one expression that needs only `_SYS` and `_`: compute-engine's
 *  `code` reads locals its `preamble` declares (a hoisted constant list, `_lit_1`), so the preamble
 *  goes with it, scoped to the expression so two such expressions can't clash. */
export function selfContainedCode(result: { code?: string; preamble?: string }): string | undefined {
  if (typeof result.code !== "string") return undefined;
  const preamble = result.preamble?.trim();
  return preamble ? `(() => {\n${preamble}\nreturn ${result.code};\n})()` : result.code;
}

interface Compilation {
  readonly run: CompiledRun & { SYS?: unknown };
  readonly code: string;
}

/** Compile `expression` with each free variable typed; undefined when the compiler declines, or when the expression
 *  has the shape of a wrong answer of compute-engine 0.187.1's compiler (`ce0187Decline`) and is left to the interpreter. */
export function compileTyped(
  ce: ComputeEngine,
  expression: unknown,
  types: Readonly<Record<string, string>>,
): Compilation | undefined {
  ce.pushScope();
  try {
    for (const [name, type] of Object.entries(types)) ce.declare(name, type);
    const boxed = ce.box(expression as never) as Expression;
    if (ce0187Decline(boxed.json, types) !== undefined) return undefined;
    // `fallback: false` makes a decline throw; the default logs it and hands back an interpreter.
    const result = compile(boxed, { fallback: false }) as {
      success?: boolean;
      run?: Compilation["run"];
      code?: string;
      preamble?: string;
    };
    const code = selfContainedCode(result);
    return result.success === true && result.run !== undefined && code !== undefined
      ? { run: result.run, code }
      : undefined;
  } catch {
    return undefined;
  } finally {
    ce.popScope();
  }
}

/**
 * Whether `error`, thrown by a compile with `fallback: false`, is the compiler declining an
 * expression it has no lowering for, not a failure. compute-engine types some declines (a
 * `diagnostic` on the error); an unknown operator, our `refusing` guards and an invalid
 * expression are plain errors told by message, held by `tests/ce-internals.test.ts`.
 */
export function isCompileDecline(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ("diagnostic" in error) return true;
  return /^(Unknown operator|no \w+ lowering|Could not compile)/.test(error.message);
}

/** `expr` compiled to a plain JS function of its free variables, or undefined when the compiler
 *  has no lowering for something in it, or the expression has a shape `ce0187Decline` names. For a hot loop that
 *  would otherwise `subs` and `N` per point; the caller keeps the symbolic route as its fallback. */
export function compileExpression(expr: Expression): CompiledRun | undefined {
  try {
    if (ce0187Decline(expr.canonical.json) !== undefined) return undefined;
    const result = compile(expr.canonical, { fallback: false }) as { success?: boolean; run?: CompiledRun };
    return result.success === true && typeof result.run === "function" ? result.run : undefined;
  } catch {
    return undefined;
  }
}

const helpersByEngine = new WeakMap<ComputeEngine, unknown>();

/** compute-engine's runtime helpers (`_SYS`), which generated code calls into: the standalone
 *  runtime, which is the helper table `run()` uses (compute-engine types only `load()` and keeps
 *  the helpers' names to itself). Each engine gets its own, so random frames and loop counts are
 *  not shared. */
export function runtimeHelpers(ce: ComputeEngine): unknown {
  let helpers = helpersByEngine.get(ce);
  if (helpers === undefined) {
    helpers = createJavaScriptRuntime();
    helpersByEngine.set(ce, helpers);
  }
  return helpers;
}

/** A stable hash of a definition, so generated code is used only for the Epsil it came from.
 *  FNV-1a over the JSON, as eight hex digits. */
export function definitionHash(expression: unknown): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(expression)) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * compute-engine's effects that can't change what a definition answers, so an answer computed
 * with them may be reused (`pureResult`). Of its effect labels:
 *
 * - `console`: output only; a reused answer just doesn't log again.
 * - `fs_write`: the write is the point, so skipping it changes the world. Not cacheable.
 * - `random`, `entropy`: the answer differs by design. (A seeded draw could be keyed by its seed.)
 * - `time`, `network`, `fs_read`, `environment`: the answer depends on outside state.
 * - `scope`, `state`: the answer depends on bindings or mutable state.
 */
export const CACHEABLE_EFFECTS: ReadonlySet<string> = new Set(["console"]);

/** `expression` with each recursive call `["self", "self", arg…]` (structures' `self`) read as the list of its
 *  arguments: compute-engine gives an operator it doesn't know effects `"any"`, which would leave every
 *  recursive definition uncached, and a recursive call has the effects of its arguments. */
function withoutSelfCalls(expression: unknown): unknown {
  if (!Array.isArray(expression)) return expression;
  if (expression[0] === "self" && expression[1] === "self")
    return ["List", ...expression.slice(2).map(withoutSelfCalls)];
  return expression.map(withoutSelfCalls);
}

/** Whether a definition's answer depends only on the definition and its input, by compute-
 *  engine's effect system with its free variables typed: pure, or with only effects in
 *  `CACHEABLE_EFFECTS`. Such an answer can be shared across engines (`pureResult`). */
export function isCacheableDefinition(
  ce: ComputeEngine,
  expression: unknown,
  types: Readonly<Record<string, string>>,
): boolean {
  ce.pushScope();
  try {
    for (const [name, type] of Object.entries(types)) ce.declare(name, type);
    const effects = ce.box(withoutSelfCalls(expression) as never).effects;
    return effects === undefined || (effects !== "any" && effects.every((label) => CACHEABLE_EFFECTS.has(label)));
  } catch {
    return false;
  } finally {
    ce.popScope();
  }
}

const RESULTS_LIMIT = 200_000;
const results = new Map<string, MathJSON | null>();

/** A pure definition's answer for an input, shared by every engine: keyed by compute-engine's
 *  version (for now; strictly it is this library's version that the answer depends on), the
 *  definition's hash and the input. `null` records a declined answer. Bounded: when full, the
 *  oldest half is dropped. */
export function pureResult(hash: string, input: unknown, compute: () => MathJSON | undefined): MathJSON | undefined {
  const key = `${version}|${hash}|${JSON.stringify(input)}`;
  const known = results.get(key);
  if (known !== undefined) return known ?? undefined;
  const answer = compute();
  if (results.size >= RESULTS_LIMIT) {
    let drop = RESULTS_LIMIT / 2;
    for (const old of results.keys()) {
      if (drop-- === 0) break;
      results.delete(old);
    }
  }
  results.set(key, answer ?? null);
  return answer;
}

/** The Epsil a call expands to, over `subject`; `wrap` names the constructor its answer wears. */
export interface CallEpsil {
  readonly expression: unknown;
  readonly subject: string;
  readonly wrap?: string;
}

/**
 * `expression` with every call to one of our own definitions expanded into that definition, so
 * the compiler sees only compute-engine heads and can optimise across the call. A call is
 * `[head, [Carrier, contents]]`, a definition applied to a carrier value, and `lookup(carrier,
 * head)` says what it expands to; the contents are substituted for its subject. Expansion
 * recurses into what it produces, `depth` levels deep, which also stops a definition that calls
 * itself.
 */
export function inlineCalls(
  expression: unknown,
  lookup: (carrier: string, head: string) => CallEpsil | undefined,
  depth = 8,
): unknown {
  const substitute = (node: unknown, name: string, value: unknown): unknown =>
    node === name ? value : Array.isArray(node) ? node.map((child) => substitute(child, name, value)) : node;
  let expansions = 0;
  const walk = (node: unknown, remaining: number): unknown => {
    if (!Array.isArray(node)) return node;
    const expanded = node.map((child) => walk(child, remaining));
    const [head, argument] = expanded;
    if (remaining === 0 || expanded.length !== 2 || typeof head !== "string") return expanded;
    if (!Array.isArray(argument) || argument.length !== 2 || typeof argument[0] !== "string") return expanded;
    const definition = lookup(argument[0], head);
    if (definition === undefined) return expanded;
    // The definition's own bound variables are renamed first, so the argument's free variables
    // can't be captured by them.
    const own = freshen(definition.expression, `_c${++expansions}_`);
    const body = walk(substitute(own, definition.subject, argument[1]), remaining - 1);
    return definition.wrap === undefined ? body : [definition.wrap, body];
  };
  return walk(expression, depth);
}
