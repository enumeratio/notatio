// The one place that reads compute-engine internals the compile stance (extend.ts) depends on: which
// definition is the library's own, and which parts of one make an extension "a user definition" to the
// compiler (`library-shadowing`, 0.152). A compute-engine bump has to re-check both:
// tests/ce-internals.test.ts fails until `CHECKED_COMPUTE_ENGINE` is moved on with it.

import { type ComputeEngine, mapsEveryOperand } from "@cortex-js/compute-engine";
import type { CompileHandler } from "./facade.ts";

/** The compute-engine version whose shadow rules this file was checked against. */
export const CHECKED_COMPUTE_ENGINE = "0.232.1";

/** A canonical call of `name` on already-canonical operands, bypassing the head's own `canonical` handler. */
export const canonicalCall = (ce: ComputeEngine, name: string, ops: readonly unknown[]): unknown =>
  (ce as unknown as { _fn(h: string, o: readonly unknown[]): unknown })._fn(name, ops);

/** The fields of a definition that, replaced, make an extension a shadow of the library head. */
export const SHADOWING_FIELDS = ["evaluate", "canonical", "derivative", "lazy", "evaluateAsync"] as const;

export type Operator = { compile?: CompileHandler } & { [K in (typeof SHADOWING_FIELDS)[number]]?: unknown };

type Scope = { parent?: Scope; bindings: { get(name: string): unknown; set(name: string, definition: unknown): void } };

function libraryScope(ce: ComputeEngine): Scope | undefined {
  let scope = (ce as unknown as { context?: { lexicalScope?: Scope } }).context?.lexicalScope;
  while (scope?.parent !== undefined) scope = scope.parent;
  return scope;
}

/** The library's own definitions that `adoptExtension` rebound over. */
const adopted = new WeakMap<Scope, Map<string, unknown>>();

/**
 * Bind the extension of `name` in the library's scope too. The calls compute-engine's own computations build
 * (a derivative, a series) hold the library scope's definition (0.232): they would skip the extension, and
 * print as `Apply(Module(name), …)`.
 */
export function adoptExtension(ce: ComputeEngine, name: string): void {
  const scope = libraryScope(ce);
  const extension = ce.lookupDefinition(name);
  if (scope === undefined || extension === undefined) return;
  let originals = adopted.get(scope);
  if (originals === undefined) adopted.set(scope, (originals = new Map()));
  if (!originals.has(name)) originals.set(name, scope.bindings.get(name));
  scope.bindings.set(name, extension);
}

/** The operator the standard library declared `name` with: the one in the outermost scope. */
export function libraryOperator(ce: ComputeEngine, name: string): Operator | undefined {
  const scope = libraryScope(ce);
  if (scope === undefined) return undefined;
  const definition = adopted.get(scope)?.get(name) ?? scope.bindings.get(name);
  return typeof definition === "object" && definition !== null && "operator" in definition
    ? (definition.operator as Operator)
    : undefined;
}

/** What compute-engine compares of an extension (the copy `ce.declare(..., { extend: true })` makes of a library head). */
const EXTENSION_SHADOWING_FIELDS = ["lazy", "evaluateAsync"] as const;

/** The definitions `extendHead` built from an earlier one. */
export const extensions = new WeakSet<object>();

/**
 * Whether compute-engine would treat `operator` as a user definition shadowing the library head `name`.
 * An extension shadows only by what changes how operands are held or threaded: a replaced `evaluate` or
 * `canonical` on it still compiles as the library head, so a package that replaces one states its stance.
 */
export function shadowsLibrary(ce: ComputeEngine, name: string, operator: Operator, extension = false): boolean {
  const library = libraryOperator(ce, name);
  const fields: readonly (keyof Operator)[] = extension ? EXTENSION_SHADOWING_FIELDS : SHADOWING_FIELDS;
  return library !== undefined && operator !== library && fields.some((key) => operator[key] !== library[key]);
}

/** The fields compute-engine derives "maps every list operand" from (0.213), copied from one definition to its extension. */
const MAPPING_FIELDS = ["_mapsEveryOperand", "_broadcastSlots", "_mapsEveryOperandFrom"] as const;

/**
 * The mapping of `operator`, when it maps every list operand. An extension whose signature adds an
 * overload with a parameter that can hold a list (`(number, any*) -> boolean`, a head's options) ends
 * the mapping of the library head; `restoreMapping` puts it back, so the first operand of the head
 * keeps threading over a list as the library's does.
 */
export function mappingOf(operator: object | undefined): Record<string, unknown> | undefined {
  if (operator === undefined || !mapsEveryOperand(operator as never)) return undefined;
  return Object.fromEntries(MAPPING_FIELDS.map((field) => [field, (operator as Record<string, unknown>)[field]]));
}

/** Give `operator` the `mapping` an earlier definition of the head had, if the extension dropped it. */
export function restoreMapping(operator: object | undefined, mapping: Record<string, unknown> | undefined): void {
  if (operator === undefined || mapping === undefined || mapsEveryOperand(operator as never)) return;
  // Only the mapping fields: `evaluate` and `canonical` stay the extension's own.
  const definition = operator as Record<string, unknown>;
  Object.assign(definition, mapping);
}

/** How many list-mapping parameters a head has: required, optional, and whether the last repeats. */
export interface MappingShape {
  readonly required: number;
  readonly optional: number;
  readonly variadic: boolean;
}

/**
 * Make `operator` map a list at every parameter of `shape`, or stop it. compute-engine derives the
 * mapping when it builds a definition, not when a signature is assigned in place, and a parameter
 * whose type can hold a list (`any*`, a head's options) does not map by its declaration, so a head
 * that is Listable as Wolfram's is says so here.
 */
export function setMapping(operator: object, shape: MappingShape | undefined): void {
  const target = operator as Record<string, unknown>;
  target._mapsEveryOperand = shape !== undefined;
  target._broadcastSlots =
    shape === undefined
      ? undefined
      : {
          args: Array.from({ length: shape.required }, () => true),
          optArgs: Array.from({ length: shape.optional }, () => true),
          hasVariadic: shape.variadic,
          variadic: shape.variadic,
        };
}
