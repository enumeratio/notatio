import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { type CompileStance, extendHead } from "./extend.ts";
import { addHeadSignature, EVALUATES_OPERANDS, replaceHeadSignature, threadHeadOperands } from "./overloads.ts";

// Reading values back out of compute-engine expressions.
//
// `.ops`, `.symbol` and `.string` live on compute-engine's NARROWED expression
// interfaces (FunctionInterface / SymbolInterface / StringInterface). `Expression`
// is an alias for the `Expression` union, and 0.128 documents `isFunction()` /
// `isSymbol()` / `isString()` predicates it does not actually ship, so there is no
// typed route from the union to any of them. Read each through one checked accessor
// instead of casting at every use.

/** An expression's operands, or `[]` if it has none.
 *
 * For a genuine collection (`Range(1, 10)`, `Filter(...)`, ...) `.ops` is the call's own
 * CONSTRUCTOR arguments -- for `Range(1, 10)` that is `[1, 10]`, two operands, not the ten
 * elements the range denotes. Reaching for the actual elements of something that may be a
 * collection is `collectionElements`, not this. */
export const operandsOf = (expr: Expression | undefined): readonly Expression[] => {
  const ops = (expr as { ops?: unknown } | undefined)?.ops;
  return Array.isArray(ops) ? (ops as readonly Expression[]) : [];
};

/**
 * The actual elements of `expr`: for a collection (`expr.isCollection`), every element
 * walked through compute-engine's own `each()` -- the same iterator `.at()`-based code
 * elsewhere in this codebase already uses, so a lazy `Range`/`Filter`/... is walked
 * element-by-element rather than read through `.ops` (its constructor arguments, e.g. `[1,
 * 10]` for `Range(1, 10)` -- two operands, not ten elements: see `operandsOf`). For anything
 * that is not a collection, `.ops` already ARE its elements in the sense every caller here
 * wants (`List(a, b, c)`, an `Association`'s `Rule` pairs, ...), so this is just `operandsOf`.
 *
 * `each()` enforces compute-engine's own iteration budget and throws once walking the
 * collection would exceed it (`iterationLimit`, default 1024) -- past that point there is no
 * way to answer exactly, so this DECLINES (returns `undefined`) rather than hand back a
 * partial walk silently passed off as the whole collection. Callers must propagate that
 * decline (leave their own call unevaluated), never fall back to `operandsOf` on a decline --
 * that reads as "the answer is this short list", which is exactly the wrong answer this
 * function exists to avoid.
 */
export const collectionElements = (expr: Expression): readonly Expression[] | undefined => {
  // A symbol or number has no operands: reading it as `[]` answers for an empty list.
  if (!expr.isCollection) return Array.isArray((expr as { ops?: unknown }).ops) ? operandsOf(expr) : undefined;
  // Only a known-finite collection is walked: `each()` on `PrimeNumbers` does not stop at the
  // budget. A walk that reaches MAX_COLLECTION_ELEMENTS declines; a prefix would be a wrong answer.
  if (expr.isFiniteCollection !== true) return undefined;
  // `Take(P, 3)` over an unknown symbol `P` claims to be finite, has no count and walks nothing:
  // with no count to check the walk against, a lazy collection's source must be a collection.
  const count = expr.count;
  if (count === undefined && expr.isLazyCollection && operandsOf(expr)[0]?.isCollection !== true) return undefined;
  try {
    const elements: Expression[] = [];
    for (const element of expr.each()) {
      if (elements.length === MAX_COLLECTION_ELEMENTS) return undefined;
      elements.push(element);
    }
    // A walk that disagrees with the collection's own count is not the collection.
    if (count !== undefined && Number(count) !== elements.length) return undefined;
    return elements;
  } catch {
    return undefined;
  }
};

const structuralHeads = new WeakMap<ComputeEngine, Set<string>>();

/** Heads whose call keeps its operands through evaluation, so `partsOf` reads them before it: a carrier's constructor. */
export function declareStructuralHeads(ce: ComputeEngine, heads: Iterable<string>): void {
  const known = structuralHeads.get(ce) ?? new Set<string>();
  for (const head of heads) known.add(head);
  structuralHeads.set(ce, known);
}

type TypeLike = { matches: (t: never) => boolean | undefined; type?: unknown };

/** Whether `type` is a number or a boolean, so a value of it can never be a collection. */
const isScalarType = (ce: ComputeEngine, type: TypeLike): boolean =>
  type.matches(ce.type("number") as never) === true || type.matches(ce.type("boolean") as never) === true;

/** Whether `type` is a named carrier type (`dyck_path`) that is no collection: a call of it stays a call of it,
 *  whatever its operands. */
const isNominalType = (ce: ComputeEngine, type: TypeLike): boolean =>
  (type.type as { kind?: string; alias?: boolean } | undefined)?.kind === "reference" &&
  type.matches(ce.type("collection") as never) !== true;

/** Whether `symbol` can only ever be a scalar: it holds one, or its declared (not inferred) type is one. */
const symbolIsScalar = (ce: ComputeEngine, symbol: Expression): boolean => {
  const value = symbol.value;
  if (value !== undefined) return value.isCollection !== true && isScalarType(ce, value.type);
  // A symbol only mentioned has no definition.
  const definition = ce.lookupDefinition(symbolNameOf(symbol)!);
  const declared = definition !== undefined && "value" in definition ? definition.value : undefined;
  return declared !== undefined && declared.inferredType !== true && isScalarType(ce, declared.type);
};

/** `expr` and every call inside it has a known scalar type (or is a call of a carrier type), and every symbol
 *  in it is a scalar: nothing binding the symbols can make it a collection. A head typed `any` (or a list, like
 *  `Divisors`) fails. */
const isSymbolicScalar = (ce: ComputeEngine, expr: Expression): boolean => {
  if (symbolNameOf(expr) !== undefined) return symbolIsScalar(ce, expr);
  const ops = (expr as { ops?: unknown }).ops;
  if (isNominalType(ce, expr.type)) return structuralHeads.get(ce)?.has(expr.operator) === true;
  if (!isScalarType(ce, expr.type)) return false;
  if (!Array.isArray(ops)) return true;
  return ops.length > 0 && (ops as Expression[]).every((op) => isSymbolicScalar(ce, op));
};

/**
 * The operands of a non-collection expression, read as its parts (`f(a, b)` has parts `a` and `b`) --
 * or `undefined` when they may not be its parts once its symbols are bound. Its parts are sound when
 * either
 *  - its head is an undeclared symbol, so the call is inert whatever `a` and `b` turn out to be; or
 *  - its head is declared and it is a symbolic scalar: every call in it has a known number or boolean type
 *    (not `any`, not a list like `Divisors(n)`) and every symbol is a declared scalar. `u + v` is read
 *    elementwise once `u` and `v` are lists, so an untyped symbol (a lambda's parameter) may make it one.
 * The expression's own type alone is no evidence: `u + v` types as a number whatever `u` and `v` are.
 */
const structuralOperands = (ce: ComputeEngine, expr: Expression): readonly Expression[] | undefined => {
  if (expr.isCollection === true) return undefined;
  const head = expr.operator;
  const ops = (expr as { ops?: unknown }).ops;
  if (typeof head !== "string" || !Array.isArray(ops)) return undefined;
  // A `List` call is its elements, though it may not be typed a collection yet (before canonicalization).
  if (head === "List" || ce.lookupDefinition(head) === undefined || isSymbolicScalar(ce, expr))
    return ops as Expression[];
  return undefined;
};

/** The parts `First`, `Last` and `At` read: a collection's elements, else a non-collection's operands where
 *  those are sound (see `structuralOperands`). `undefined` leaves the call as native has it. */
export const partsOf = (ce: ComputeEngine, expr: Expression): readonly Expression[] | undefined =>
  expr.isCollection === true ? collectionElements(expr) : structuralOperands(ce, expr);

/** The most elements `collectionElements` lists before it declines: `At(PrimeNumbers, -1)` filled a 4 GB heap without a bound. */
export const MAX_COLLECTION_ELEMENTS = 1 << 16;

/** The symbol an expression names, or `undefined` if it is not a symbol. */
export const symbolNameOf = (expr: Expression): string | undefined => {
  const name = (expr as { symbol?: unknown }).symbol;
  return typeof name === "string" ? name : undefined;
};

/**
 * The integer an expression denotes, or `undefined` if it is not one.
 *
 * Deliberately strict: a real integer in the safe range, nothing else. Rejecting
 * non-integers rather than truncating them matters on the membership path, where a
 * truncated `1.5` would read as the perfectly valid element `1`.
 */
export const integerAt = (expr: Expression | undefined): number | undefined =>
  expr !== undefined && expr.im === 0 && Number.isSafeInteger(expr.re) ? expr.re : undefined;

/**
 * The integer an expression denotes, exactly, as a `bigint` — unlike `integerAt`, not
 * capped at the safe-integer range. A machine-range integer's `.numericValue` is a plain
 * `number`; anything past that range is an `ExactNumericValue` whose `.rational` is
 * `[bigint, 1n]` (denominator 1, since it's an integer). Both lanes land here so a caller
 * never has to reach for `.re`, which silently loses precision past 2^53.
 */
export const bigIntegerAt = (expr: Expression | undefined): bigint | undefined => {
  if (expr === undefined || expr.im !== 0 || expr.isInteger !== true) return undefined;
  const value = (expr as { numericValue?: unknown }).numericValue;
  if (typeof value === "number") return Number.isInteger(value) ? BigInt(value) : undefined;
  const rational = (value as { rational?: unknown } | undefined)?.rational;
  if (!Array.isArray(rational) || rational.length !== 2) return undefined;
  const [num, den] = rational as unknown[];
  if (typeof num !== "number" && typeof num !== "bigint") return undefined;
  return den === 1 || den === 1n ? BigInt(num) : undefined;
};

const unquote = (text: string): string => text.replace(/^'(.*)'$/s, "$1").replace(/^"(.*)"$/s, "$1");

/** The string an expression denotes — bare, `["String", …]`-wrapped, or quoted JSON. */
export const stringAt = (expr: Expression | undefined): string | undefined => {
  if (expr === undefined) return undefined;
  const direct = (expr as { string?: unknown }).string;
  if (typeof direct === "string") return unquote(direct);
  if (expr.operator === "String") {
    const inner = operandsOf(expr)[0];
    const innerString = (inner as { string?: unknown } | undefined)?.string;
    if (typeof innerString === "string") return unquote(innerString);
    if (typeof inner?.json === "string") return unquote(inner.json);
  }
  return typeof expr.json === "string" ? unquote(expr.json) : undefined;
};

/**
 * The exact rational an expression denotes, as `[numerator, denominator]` bigints with
 * `denominator > 0`, or `undefined` if it is not one. Integers come back over 1. Same two
 * lanes as `bigIntegerAt`: a machine-range integer is a plain `number`, everything else
 * is an `ExactNumericValue` carrying `.rational`.
 */
export const bigRationalAt = (expr: Expression | undefined): readonly [bigint, bigint] | undefined => {
  if (expr === undefined || expr.im !== 0 || expr.isRational !== true) return undefined;
  const value = (expr as { numericValue?: unknown }).numericValue;
  if (typeof value === "number") return Number.isInteger(value) ? [BigInt(value), 1n] : undefined;
  const rational = (value as { rational?: unknown } | undefined)?.rational;
  if (!Array.isArray(rational) || rational.length !== 2) return undefined;
  const [num, den] = rational as unknown[];
  const ok = (x: unknown): x is number | bigint => typeof x === "number" || typeof x === "bigint";
  if (!ok(num) || !ok(den)) return undefined;
  const d = BigInt(den);
  return d === 0n ? undefined : d < 0n ? [-BigInt(num), -d] : [BigInt(num), d];
};

type OperatorDefinition = NonNullable<Expression["operatorDefinition"]>;
export type NativeEvaluate = OperatorDefinition["evaluate"];
export type EvaluateOptions = Parameters<NonNullable<NativeEvaluate>>[1];
export type { EvaluateOptions as EvalOptions };
export type EvaluateHandler = (ops: readonly Expression[], options: EvaluateOptions) => Expression | undefined;

/**
 * How many operands a `wrapOperator` handler answers: exactly `n`, or a `min`–`max` range
 * (`max` omitted for no upper bound).
 */
export type Arity = number | { readonly min: number; readonly max?: number };

/** What else a `wrapOperator` call states: the operand count, and how the head compiles. */
export interface WrapOptions {
  readonly arity?: Arity;
  readonly compile?: CompileStance;
  /** `"inherit"`: attach through `extend`, keeping the library's `D`, `Series` and `Integrate` (`HeadPatch.calculus`). */
  readonly calculus?: "inherit";
}

const fitsArity = (arity: Arity | undefined, n: number): boolean =>
  arity === undefined || (typeof arity === "number" ? n === arity : n >= arity.min && n <= (arity.max ?? Infinity));

const isWrapOptions = (stated: Arity | WrapOptions | undefined): stated is WrapOptions =>
  typeof stated === "object" && !("min" in stated);

/**
 * Attach to an operator the engine already defines so that `handler` answers whenever
 * `applies(ops)` holds, and the handler that was there before answers otherwise.
 *
 * `probe` only names the head to look up — its operands are ignored. `applies` sees every
 * call of that head, whatever its operand count, so a rule written for one arity must say
 * so in `arity`: a head another library widens (PolyLog's 3-argument Nielsen form, Mod's
 * offset) otherwise reaches a predicate that only looked at `ops[0]` and `ops[1]`. A call
 * outside `arity` goes straight to the fallback without consulting `applies`.
 *
 * Attached by `extendHead` rather than re-declared: `ce.declare` on a built-in head throws once
 * a second library tries it ("already declared in this scope"), and replacing the whole
 * definition means re-supplying every flag and handler it carried — `type`, which keeps
 * `Add` returning `number`; `lazy`, which `Subtract` needs to canonicalise at all.
 *
 * A lazy head (`Add`, `Multiply`) hands its handler the operands as written; `applies`
 * and `handler` get them evaluated (numerically under `N()`, so a wrapper never changes the
 * digits the head would have given) so they see values, while the native fallback gets
 * what it expected. That costs a full evaluation of every operand, per wrapper, on every
 * call that fits `arity` — before `applies` has a say, and again in the fallback when it
 * declines. On a hot lazy head keep `applies` O(n) over operator names (`ops.some(op =>
 * op.operator === HEAD)`), never a walk into each operand.
 *
 * Layering: each attach falls back to the `evaluate` current when it attached, so libraries chain
 * in declaration order. Through `extend` (`calculus: "inherit"`) compute-engine passes that handler
 * as `options.inherited`; a head set in place keeps the handler captured at attach.
 *
 * `compile` says how the head compiles now that its `evaluate` is ours (`CompileStance`): a
 * call that states nothing leaves an extended head failing to compile, as compute-engine
 * does for any replaced `evaluate`. The fifth argument is the `arity` alone, or an options
 * object when a call states `compile` too.
 */
export function wrapOperator(
  ce: ComputeEngine,
  probe: readonly [string, ...unknown[]],
  applies: (ops: readonly Expression[]) => boolean,
  build: (native: NativeEvaluate) => EvaluateHandler,
  stated?: Arity | WrapOptions,
): void {
  const { arity, compile, calculus } = isWrapOptions(stated)
    ? stated
    : { arity: stated, compile: undefined, calculus: undefined };
  const definition = ce.lookupDefinition(probe[0]);
  const operator = definition !== undefined && "operator" in definition ? definition.operator : undefined;
  if (operator === undefined) return;
  const captured = operator.evaluate;
  // Through `extend` (`calculus: "inherit"`) compute-engine hands the extended handler over as `options.inherited`;
  // a head set in place has none, and the handler it held when this wrapper attached answers.
  // The `inherited` field is missing from the options type of `OperatorDefinition["evaluate"]` (it is on `EvaluateHandlerOptions`).
  const native: NativeEvaluate = (ops, options) =>
    ((options as { inherited?: NativeEvaluate }).inherited ?? captured)?.(ops, options);
  const handler = build(native);
  const lazy = operator.lazy === true;
  const foldsOperands = lazy && EVALUATES_OPERANDS.has(probe[0]);
  extendHead(ce, probe[0], {
    compile,
    calculus,
    evaluate: (ops: readonly Expression[], options: EvaluateOptions) => {
      if (!fitsArity(arity, ops.length)) return native?.(ops, options);
      const values = lazy ? ops.map((op) => (options.numericApproximation ? op.N() : op.evaluate())) : ops;
      return applies(values) ? handler(values, options) : native?.(foldsOperands ? values : ops, options);
    },
  });
}

export {
  BigDecimal,
  box,
  type CompileHandler,
  type Engine,
  type Expr,
  type HeadDefinition,
  isNumber,
  isSymbol,
  type Json,
  type Type,
} from "./facade.ts";
export { applyFunction } from "./apply-function.ts";
export { canonicalCall } from "./ce-internals.ts";
export { latexEntries, type LatexReader, type LatexRule, type LatexWriter } from "./latex.ts";
export { onlyForIntegers, refusing } from "./compile-guards.ts";
export { ce0204Decline, CE_0204_DEFECTS } from "./ce-0204.ts";
export { type CompileStance, declareCompile, type HeadPatch, isExtension } from "./extend.ts";
export { isNativeHead, nativeCanonical, nativeEvaluate, withAssumptions } from "./probe.ts";
export { extendHead };
export { threadHeadOperands } from "./overloads.ts";
export { mapsEveryOperand } from "@cortex-js/compute-engine";
export { takeOptionsAsRules } from "./option-operands.ts";

export { isOptionList, optionName, optionsOf, ruleOf, type Split, withOptions } from "./options.ts";
export { checkpoint, DeadlineExceededError, withDeadline } from "./deadline.ts";
export { defineOverload, joinSignatures, type Overload, type OverloadTable, overloadTable } from "./overloads.ts";

const PLAINLY_WIDENED = new Set<string>();

/** Heads a plain `widenSignature` has been called on, in any engine of this process; a census
 *  test holds it to the heads that cannot yet keep their native signature. */
export const plainlyWidenedHeads = (): ReadonlySet<string> => PLAINLY_WIDENED;

/**
 * Widen the signature of an operator the engine already defines, in place, so arguments its
 * native declaration would reject at boxing reach `evaluate` — where a `wrapOperator` handler
 * can answer them and hand everything else to the native one.
 *
 * Only ever widens: the request is added as an overload, so the head admits everything it did
 * and the request, packages widening one head agree in any declaration order, and a request the
 * head already covers changes no answer.
 *
 * The native handler trusted boxing to have checked its operands; `nativeAccepts` restores
 * that gate for it (a call it rejects stays unevaluated). Wrap after widening, so the
 * wrappers fall through to the gated handler.
 */
export function widenSignature(
  ce: ComputeEngine,
  name: string,
  signature: string,
  nativeAccepts?: (op: Expression) => boolean,
): void {
  PLAINLY_WIDENED.add(name);
  addHeadSignature(ce, name, signature, nativeAccepts);
}

/**
 * `widenSignature` that adds `signature` as one more overload and keeps the head's own signature
 * (and any earlier widening) whole. `widenSignature` joins positionally, so a native result like
 * `number` becomes `any` and a generic native is replaced outright; here a native-typed call still
 * types as natively. Use it unless a native-typed call must mean something else on our engine.
 */
export function widenSignatureKeepingNative(
  ce: ComputeEngine,
  name: string,
  signature: string,
  nativeAccepts?: (op: Expression) => boolean,
): void {
  addHeadSignature(ce, name, signature, nativeAccepts, true);
}

/**
 * Replace a native head's signature with `signature`, result type included: for a head whose
 * answer has another shape than compute-engine's (ExtendedGCD's nested pair, not a flat triple),
 * where a joined result would keep the native shape in a union. Every call the replacement
 * admits must be answered by a handler of ours; `nativeAccepts` gates the native handler as in
 * `widenSignature`.
 */
export function replaceSignature(
  ce: ComputeEngine,
  name: string,
  signature: string,
  nativeAccepts?: (op: Expression) => boolean,
): void {
  replaceHeadSignature(ce, name, signature, nativeAccepts);
}

/**
 * Make operators the engine already defines thread over a list argument, as Wolfram's
 * Listable heads do: `Totient([2, 4, 6])` is `[1, 2, 2]` instead of a type error. Every parameter
 * is declared `broadcastable<T>`, so every other part of each definition — and any wrapper
 * already attached — is kept. Only heads that reject or ignore a list natively belong here:
 * the flag widens what they answer, it never changes an answer they already give.
 */
export function threadOverLists(ce: ComputeEngine, names: readonly string[]): void {
  for (const name of names) threadHeadOperands(ce, name);
}

/** A `widenSignature` gate for heads natively typed `integer`: anything not provably non-integer. */
export const mayBeInteger = (op: Expression): boolean => op.isInteger !== false;

export { collectMessages, defineMessages, emit, formatArgument, type Message, messageLine } from "./messages.ts";
export {
  addRandomArm,
  ensureRandom,
  randomBelow,
  registerSampler,
  type Sampler,
  sample,
  seedRandom,
  uniform01,
} from "./random.ts";
export { setEngineDefaults } from "./defaults.ts";
export { IMPURE_HEADS, installPurityDefault } from "./purity.ts";
export { normalizeInputForm, toInputForm } from "./inputform.ts";
export { registerModularKernel, type ModularArity, type ModularKernel } from "./modular.ts";
