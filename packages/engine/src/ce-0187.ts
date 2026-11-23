// The wrong answers that compute-engine's compiler gave at 0.187.1 and that are still wrong at the pin, as shapes
// of the MathJSON a compile entry point receives. An entry point asks `ce0187Decline` and leaves a matching
// expression to the interpreter; `tests/ce-0187-defects.test.ts` reproduces each defect on a bare engine, so the
// first release that fixes one fails its probe. Then the name below is searched for and its decline lifted. The
// defects 0.188 to 0.200 fixed (the lost parentheses of an operator-lowered function, the dropped reciprocal of
// `Csch`/`Sech`, `Sqrt(X)²`, the compile-time scope, a complex parameter of `LerchPhi`, a `PointList`'s budget) have
// no entry; the test holds their right answers.

/** The defects, by the name every decline and every probe carries. */
export const CE_0187_DEFECTS = {
  /** With `k := 4` held, `(x²)^k` is boxed as `x^(2k)`, which is `x` at `k = 1/2`. */
  heldValueBoxing: "ce-0187:held-value-boxing",
  /** A compiled `Sum` or `Product` answers NaN at its first NaN term, where the interpreter answers on. */
  sumNaN: "ce-0187:sum-nan",
  /** A complex-mode `Sqrt` of a real operand. */
  complexModeSqrt: "ce-0187:complex-mode-sqrt",
  /** `z² + a` compiled from names of no declared type reads a complex input as a number. */
  complexInput: "ce-0187:complex-input",
  /** An `Abs` is dropped from a declared range. */
  absRange: "ce-0187:abs-range",
} as const;

export type Ce0187Defect = (typeof CE_0187_DEFECTS)[keyof typeof CE_0187_DEFECTS];

/** The defects whose shapes decline to the interpreter. The others are census-only: `tests/ce-0187-defects.test.ts`
 *  holds what the pin does, and no expression of ours has a shape that can reach one (the entry point's options, the
 *  declared types), or none that the interpreter disagrees on. */
export const CE_0187_DECLINED: ReadonlySet<Ce0187Defect> = new Set([CE_0187_DEFECTS.heldValueBoxing]);

/** One expression's match: where, and what. `path` indexes the operands from the root (0 is the head). */
export interface Ce0187Hit {
  readonly defect: Ce0187Defect;
  readonly path: readonly number[];
  readonly detail: string;
}

/** The heads that can answer NaN for a real operand of a finite sum's term. */
const NAN_HEADS: ReadonlySet<string> = new Set([
  "Sqrt",
  "Root",
  "Ln",
  "Log",
  "Lb",
  "Lg",
  "Arcsin",
  "Arccos",
  "Arcosh",
  "Artanh",
  "Divide",
  "Gamma",
  "Digamma",
]);

type Node = unknown;

const isCall = (node: Node): node is readonly unknown[] => Array.isArray(node) && typeof node[0] === "string";

/** The names a node reads, constants left out. */
function namesIn(node: Node, into: Set<string> = new Set()): Set<string> {
  if (typeof node === "string") {
    if (!CONSTANTS.has(node)) into.add(node);
  } else if (Array.isArray(node)) {
    for (const child of node.slice(1)) namesIn(child, into);
  } else if (node !== null && typeof node === "object") {
    const fn = (node as { fn?: unknown }).fn;
    if (fn !== undefined) namesIn(fn, into);
  }
  return into;
}

const CONSTANTS: ReadonlySet<string> = new Set([
  "True",
  "False",
  "Pi",
  "ExponentialE",
  "ImaginaryUnit",
  "NaN",
  "ComplexInfinity",
  "PositiveInfinity",
  "NegativeInfinity",
  "Nothing",
]);

/** A call's head when `node` is one, with `Square` and a `{ fn }` object read as the array form. */
function headOf(node: Node): string | undefined {
  if (isCall(node)) return node[0] as string;
  const fn =
    node !== null && typeof node === "object" && !Array.isArray(node) ? (node as { fn?: unknown }).fn : undefined;
  return isCall(fn) ? (fn[0] as string) : undefined;
}

const operandsOf = (node: Node): readonly unknown[] => {
  if (isCall(node)) return node.slice(1);
  const fn =
    node !== null && typeof node === "object" && !Array.isArray(node) ? (node as { fn?: unknown }).fn : undefined;
  return isCall(fn) ? fn.slice(1) : [];
};

/** A literal number: a JSON number or `{ num }`. */
const isNumber = (node: Node): boolean =>
  typeof node === "number" || (node !== null && typeof node === "object" && "num" in (node as object));

const isEvenInteger = (node: Node): boolean => typeof node === "number" && Number.isInteger(node) && node % 2 === 0;

/** A type that bounds its values (`real<0..5>`): a comparison against it can be decided by the type. */
const hasRange = (type: string | undefined): boolean => type !== undefined && type.includes("..");

/**
 * Every match of a known compiler defect in `json`, a MathJSON expression as a compile entry point receives
 * it. `types` are the declared types of its free names.
 */
export function findCe0187Defects(json: Node, types: Readonly<Record<string, string>> = {}): Ce0187Hit[] {
  const hits: Ce0187Hit[] = [];
  const add = (defect: Ce0187Defect, path: readonly number[], detail: string): void => {
    hits.push({ defect, path, detail });
  };

  const walk = (node: Node, path: readonly number[]): void => {
    const head = headOf(node);
    if (head === undefined) return;
    const ops = operandsOf(node);

    if (
      head === "Power" &&
      (headOf(ops[0]) === "Square" || (headOf(ops[0]) === "Power" && isEvenInteger(operandsOf(ops[0])[1]))) &&
      !isNumber(ops[1])
    )
      add(CE_0187_DEFECTS.heldValueBoxing, path, "(x^2n)^k with a symbolic k");
    if (head === "Sum" || head === "Product") {
      const term = ops[0];
      const partial = findPartial(term);
      if (partial !== undefined) add(CE_0187_DEFECTS.sumNaN, path, `${head} of a term with ${partial}`);
    }
    if (head === "Abs" && [...namesIn(ops[0])].some((name) => hasRange(types[name])))
      add(CE_0187_DEFECTS.absRange, path, "Abs of a range-typed name");

    ops.forEach((child, i) => walk(child, [...path, i + 1]));
  };

  const findPartial = (node: Node): string | undefined => {
    const head = headOf(node);
    if (head === undefined) return undefined;
    const ops = operandsOf(node);
    if (head === "Divide" && isNumber(ops[1]))
      return ops
        .slice(0, 1)
        .map(findPartial)
        .find((p) => p !== undefined);
    if (NAN_HEADS.has(head)) return head;
    return ops.map(findPartial).find((p) => p !== undefined);
  };

  walk(json, []);
  return hits;
}

/** The reason to leave `json` to the interpreter, naming its defect, or undefined when it has no shape a decline covers. */
export function ce0187Decline(json: Node, types: Readonly<Record<string, string>> = {}): string | undefined {
  const hit = findCe0187Defects(json, types).find((h) => CE_0187_DECLINED.has(h.defect));
  return hit === undefined ? undefined : `${hit.defect}: ${hit.detail}`;
}

/** The subexpression at `path` of `json`. */
export function atPath(json: Node, path: readonly number[]): Node {
  let node = json;
  for (const i of path) node = isCall(node) ? node[i] : operandsOf(node)[i - 1];
  return node;
}
