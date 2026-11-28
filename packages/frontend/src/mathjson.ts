// Plain readers of MathJSON, shared by the symbol map (`symbols.ts`) and the box renderer
// (`box-render.ts`, `control-box.ts`): neither imports the other, so what both need sits here.

import type { MathJsonExpression } from "@cortex-js/compute-engine/epsil";
import { parseExpression, serializeExpression } from "@notatio/formats/expression";
import { expandDictionaries } from "./latex.ts";

type Json = MathJsonExpression;

export const headOf = (node: unknown): string | undefined => {
  const fn = Array.isArray(node) ? node : (node as { fn?: unknown[] })?.fn;
  return Array.isArray(fn) && typeof fn[0] === "string" ? fn[0] : undefined;
};

export const opsOf = (node: unknown): Json[] => {
  const fn = Array.isArray(node) ? node : (node as { fn?: unknown[] })?.fn;
  return Array.isArray(fn) ? (fn.slice(1) as Json[]) : [];
};

export const symOf = (node: unknown): string | undefined => {
  if (typeof node === "string") return node;
  const sym = (node as { sym?: unknown })?.sym;
  return typeof sym === "string" ? sym : undefined;
};

export const numOf = (node: unknown): number | undefined => {
  if (typeof node === "number") return node;
  const num = (node as { num?: unknown })?.num;
  if (typeof num === "string") return Number(num);
  if (typeof num === "number") return num;
  return undefined;
};

export const strOf = (node: unknown): string | undefined => {
  // A string is `{str}`, or -- the engine's own spelling of a literal -- `'…'`.
  if (typeof node === "string" && node.length >= 2 && node.startsWith("'") && node.endsWith("'")) {
    return node.slice(1, -1);
  }
  const str = (node as { str?: unknown })?.str;
  return typeof str === "string" ? str : undefined;
};

/**
 * Epsil for an operand, as an attribute value. A `{dict}` literal is spelled `Dictionary(…)` first:
 * the printer would write its values as bare data (a `[List, …]` value as a list holding the text
 * "List"), which parses back as something else.
 */
export function epsil(node: Json): string {
  const quoted: string[] = [];
  const text = serializeExpression(nameNodes(expandDictionaries(node), quoted) as Json);
  return quoted.reduce((out, name, k) => out.replaceAll(placeholder(k), `\`${name}\``), text);
}

const NON_ASCII = /[^\x20-\x7e]/u;

/** Whether `name` written bare is read back as that very symbol (`θ` is; `π` is read as `Pi`, `∞` as infinity). */
const readsBack = new Map<string, boolean>();
function bareReadsBack(name: string): boolean {
  let ok = readsBack.get(name);
  if (ok === undefined) {
    const { json, errors } = parseExpression(name);
    ok = errors.length === 0 && (json as { sym?: string })?.sym === name;
    readsBack.set(name, ok);
  }
  return ok;
}

/** An ASCII name the printer writes bare, standing in for a name that needs backticks until they are put in. */
const placeholder = (k: number): string => `zzquoted${k}zz`;

/**
 * The names outside ASCII in `node` as symbol nodes. The printer reads a bare string outside ASCII as a
 * string literal and quotes it (`Cos(θ)` would print as `cos("θ")`), where a symbol node `θ` prints bare.
 * A name prints bare exactly when the parser reads that text back as the same symbol; any other
 * (`π` is read as `Pi`, `∞` as infinity) is backticked: its placeholder is recorded in `quoted`.
 */
function nameNodes(node: unknown, quoted: string[]): unknown {
  if (typeof node === "string") {
    if (!NON_ASCII.test(node) || node.startsWith("'")) return node;
    if (bareReadsBack(node)) return { sym: node };
    quoted.push(node);
    return { sym: placeholder(quoted.length - 1) };
  }
  // The head of a call stays a string; its operands are the nodes.
  if (Array.isArray(node)) return node.map((op, k) => (k === 0 && typeof op === "string" ? op : nameNodes(op, quoted)));
  const fn = (node as { fn?: unknown })?.fn;
  if (Array.isArray(fn)) return { ...(node as object), fn: fn.map((op, k) => (k === 0 ? op : nameNodes(op, quoted))) };
  return node;
}

/**
 * The elements of a tuple -- `Tuple` or `List`, or the `Delimiter(Sequence(…))` a LaTeX
 * parse leaves for `(x, 0, 10)` before canonicalisation -- or undefined.
 */
export function tupleOf(node: Json | undefined): Json[] | undefined {
  const head = headOf(node);
  if (head === "Tuple" || head === "List") return opsOf(node);
  if (head === "Delimiter") {
    const inner = opsOf(node)[0];
    if (headOf(inner) === "Sequence") return opsOf(inner);
    return inner === undefined ? undefined : [inner];
  }
  return undefined;
}

/** `PlotRange` -> `plot-range`: an option's attribute when the symbol says nothing. */
export const optionAttribute = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
