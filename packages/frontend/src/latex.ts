import type { Expression, ComputeEngine, MathJsonExpression } from "@cortex-js/compute-engine";
import type { LatexDictionaryEntry } from "@cortex-js/compute-engine/latex-syntax";
import { withStringsWrapped } from "./string-atoms.ts";

// LaTeX for compute-engine heads that have none of their own; the shared engine always
// carries these (engine.ts). A dictionary written here is read back by `Set` in conventional-latex.ts.

/** compute-engine writes `Assign` as `\\coloneq` (`:-`); `:=` is `\\coloneqq`. */
export const assignLatex = (latex: string): string => latex.replace(/\\coloneq(?!q)/g, "\\coloneqq");

const operands = (expr: MathJsonExpression | null): MathJsonExpression[] =>
  Array.isArray(expr) ? (expr.slice(1) as MathJsonExpression[]) : [];

const BOOLEAN = new Set(["True", "False"]);

export const NOTATIO_LATEX: readonly Partial<LatexDictionaryEntry>[] = [
  {
    // Written as its InputForm is, `{"key" -> value, …}`.
    name: "Dictionary",
    serialize: (serializer, expr) => {
      const entries = operands(expr).map((pair) => {
        const [key, value] = operands(pair);
        // A flag reads as a word here, not as ⊤/⊥.
        const shown =
          typeof value === "string" && BOOLEAN.has(value) ? `\\mathrm{${value}}` : serializer.serialize(value ?? null);
        return `${serializer.serialize(key ?? null)}\\to ${shown}`;
      });
      return `\\left\\lbrace ${entries.join(",\\;")}\\right\\rbrace`;
    },
  },
];

type DictNode = { dict: Record<string, unknown> };
const isDict = (node: unknown): node is DictNode =>
  typeof node === "object" && node !== null && !Array.isArray(node) && "dict" in node;

/** A value inside a `{dict: …}` literal, as the MathJSON it abbreviates. */
function entryOf(value: unknown): unknown {
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null && !("fn" in value || "sym" in value)) {
    if ("str" in value || "num" in value) return value;
    return expandDictionaries({ dict: value as Record<string, unknown> });
  }
  return value;
}

/**
 * `expr` with every `{dict: …}` literal spelled out as `["Dictionary", ["KeyValuePair", …]]`.
 * compute-engine's LaTeX serialiser skips the literal form entirely -- it writes the empty
 * string -- so a dictionary only reaches an entry for `Dictionary` once it is spelled out.
 */
export function expandDictionaries(node: unknown): unknown {
  if (isDict(node)) {
    return [
      "Dictionary",
      ...Object.entries(node.dict).map(([k, v]) => ["KeyValuePair", { str: k }, expandDictionaries(entryOf(v))]),
    ];
  }
  if (Array.isArray(node)) return node.map(expandDictionaries);
  const fn = (node as { fn?: unknown })?.fn;
  if (Array.isArray(fn)) return { ...(node as object), fn: fn.map(expandDictionaries) };
  return node;
}

const hasDictionary = (node: unknown): boolean => isDict(node) || (Array.isArray(node) && node.some(hasDictionary));

/** `expr.latex`, except that a dictionary anywhere inside is written rather than dropped. */
export function latexOf(ce: ComputeEngine, expr: Expression, options?: Record<string, unknown>): string {
  // `.latex` rounds to the engine's working precision, so `N(Pi, 50)` would show ~21 digits.
  const written = { digits: "max", ...options };
  const json = expr.json;
  if (!hasDictionary(json) || ce.latexSyntax === undefined) return expr.toLatex(written);
  return ce.latexSyntax.serialize(expandDictionaries(json) as MathJsonExpression, written);
}

/**
 * The form to parse typed LaTeX with when its InputForm is wanted: invisible operators are
 * resolved (`\Gamma(2.5)` is a call, `2x` a product) and nothing else is canonicalized, so
 * `x - 2` stays as written. A raw parse reads `\Gamma(2.5)` as `Gamma * 2.5`.
 */
export const AS_TYPED = { form: "InvisibleOperator" } as const;

/**
 * `json` as the LaTeX an editor shows: boxed as written, with roots kept as radicals. The
 * default style turns `\sqrt{2}` into `2^{1/2}` below the second nesting level, which reads
 * back as a power, not a `Sqrt`.
 */
export const typedLatex = (ce: ComputeEngine, json: unknown): string =>
  // Strings are wrapped so each one is `\text{…}`: compute-engine otherwise quotes a string that
  // would read as math (`"A"`, `"C"`) and leaves the rest as `\text{B}`.
  ce
    .box(withStringsWrapped(json as MathJsonExpression), { form: "raw" })
    .toLatex({ rootStyle: "radical", digits: "max" });
