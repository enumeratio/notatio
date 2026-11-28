// When two systems both refuse an input they agree: neither claims a value.
//
// Two classifications, kept apart on purpose. `theirRefusal` reads the other system's answer (an
// error's class and text, or Wolfram's own undefined form) from the data tables below and says whether
// it means "this input has no value". `oursDeclines` reads our pinned value by its shape. A row agrees
// as a refusal only when both hold, so a `TypeError` from an ill-typed emitted program, a timeout or a
// dead kernel never counts, and neither does a number of ours against a raised error.

import type { MathJSON } from "./emit.ts";
import type { System } from "./systems.ts";

/** What an error or answer from the other system means. */
export type Refusal =
  /** The input has no value there: a pole, a zero divisor, an empty `max()`, `Indeterminate`. */
  | "decline"
  /** Our emitted program was ill-typed, or the function takes integers only there: says nothing about the input. */
  | "ill-formed"
  /** The scan's time or memory cap, or the kernel dying: says nothing at all. */
  | "resource"
  /** Not in the table: never a decline. */
  | "unknown";

interface Rule {
  readonly means: Exclude<Refusal, "unknown">;
  /** Matched against the error's first line (`Class: message`). */
  readonly pattern: RegExp;
}

/**
 * Sage's (Python's) errors, first match wins. The not-a-decline rules come first, so a `TypeError`
 * whose text mentions a pole is still ill-typed.
 */
const SAGE_RULES: readonly Rule[] = [
  // The emitted program's types or names were wrong, or the function is integer-only there.
  {
    means: "ill-formed",
    pattern:
      /^(TypeError|AttributeError|NameError|SyntaxError|ImportError|ModuleNotFoundError|KeyError|IndexError|UnboundLocalError)\b/,
  },
  { means: "ill-formed", pattern: /unable to convert|could not convert|not iterable|must be an integer/ },
  // A cap or a dead kernel.
  {
    means: "resource",
    pattern: /^(TimeoutError|MemoryError|NoConvergence|KernelKilled)\b|kernel died|over \d+ ?s\b|more than \d+ roots/,
  },
  // The input has no value: a division by zero or a non-invertible element.
  { means: "decline", pattern: /^ZeroDivisionError\b/ },
  { means: "decline", pattern: /^(ArithmeticError|SignError)\b/ },
  // A pole or an infinity a symbolic function does not take (`psi_eval(): simple pole`, `sin(infinity) encountered`).
  {
    means: "decline",
    pattern:
      /\bpole\b|complex infinity|\bencountered\b|indeterminate expression|division by zero|division by profinite number/,
  },
  // An empty `max()`/`min()`, an unsolvable congruence, a function undefined at the argument.
  {
    means: "decline",
    pattern:
      /iterable argument is empty|no solution to crt|no root of|only defined for nonnegative|must be nonnegative|not defined|undefined|does not exist/,
  },
];

/** Wolfram's own forms for "no value" as a whole answer; every other answer is a value or a held call. */
const WOLFRAM_UNDEFINED_FORMS: ReadonlySet<string> = new Set([
  "Indeterminate",
  "ComplexInfinity",
  "DirectedInfinity[]",
  "Undefined",
]);

const RULES: Partial<Record<System, readonly Rule[]>> = { sage: SAGE_RULES };

/** What `answer` (an error's text, or the printed answer for the Wolfram family) means. */
export function theirRefusal(system: System, answer: string): Refusal {
  if (system === "wolfram" || system === "combinatorica") {
    return WOLFRAM_UNDEFINED_FORMS.has(answer.trim()) ? "decline" : "unknown";
  }
  const line = answer.split("\n", 1)[0] ?? "";
  return RULES[system]?.find((rule) => rule.pattern.test(line))?.means ?? "unknown";
}

/** Whether the system's refusal is spelled as a raised error (so a stored `error` row's `out` is read as one). */
export const refusesByError = (system: System): boolean => RULES[system] !== undefined;

const UNDEFINED_SYMBOLS: ReadonlySet<string> = new Set(["NaN", "Undefined", "Indeterminate", "ComplexInfinity"]);

/** Our value's shape: an undefined form, an `Error` value, or the input unevaluated; else a value. */
export type OurShape = "undefined" | "error" | "unevaluated" | "value";

const sameTree = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * How the pinned `expected` answers `call`: unevaluated when it is the call itself or the same head and arity over
 * evaluated operands (`Zeta(3, 0)` becoming `Zeta(3)` rewrites the call), an undefined form (`NaN`, `ComplexInfinity`, `Undefined`), an `Error` value, else a value.
 */
export function ourShape(expected: MathJSON, call?: MathJSON): OurShape {
  if (typeof expected === "string" && UNDEFINED_SYMBOLS.has(expected)) return "undefined";
  if (typeof expected === "object" && expected !== null && !Array.isArray(expected)) {
    const text = (expected as { num?: unknown; sym?: unknown }).num ?? (expected as { sym?: unknown }).sym;
    if (typeof text === "string" && UNDEFINED_SYMBOLS.has(text)) return "undefined";
  }
  if (Array.isArray(expected) && expected[0] === "Error") return "error";
  if (call !== undefined && Array.isArray(expected) && typeof expected[0] === "string") {
    if (sameTree(expected, call) || (Array.isArray(call) && call[0] === expected[0] && call.length === expected.length))
      return "unevaluated";
  }
  return "value";
}

/** Whether ours declines the call: its shape is anything but a value. */
export const oursDeclines = (expected: MathJSON, call?: MathJSON): boolean => ourShape(expected, call) !== "value";

/**
 * Both systems refuse: theirs by `answer` (see `theirRefusal`), ours by shape. One complex infinity is
 * the exception: where ours is an `Error` value and the other system answers `ComplexInfinity`, that
 * system answers a value, so the two are a convention apart and not a shared refusal.
 */
export function bothDecline(system: System, expected: MathJSON, call: MathJSON | undefined, answer: string): boolean {
  if (theirRefusal(system, answer) !== "decline") return false;
  const ours = ourShape(expected, call);
  if (ours === "value") return false;
  const infinity = answer.trim() === "ComplexInfinity" || answer.trim() === "DirectedInfinity[]";
  return !(ours === "error" && infinity);
}
