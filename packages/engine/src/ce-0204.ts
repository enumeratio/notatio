// The wrong answers that compute-engine's compiler gave at 0.187.1 and still gives at the pin (0.204.3), as shapes of the
// MathJSON a compile entry point receives. An entry point asks `ce0204Decline` and leaves a matching expression to the
// interpreter; `tests/ce-0204-defects.test.ts` reproduces each defect on a bare engine, so the first release that fixes
// one fails its probe. Then the name below is searched for and its decline lifted. The defects that 0.188 to 0.204 fixed
// (the lost parentheses of an operator-lowered function, the dropped reciprocal of `Csch`/`Sech`, `Sqrt(X)²`, the
// compile-time scope, a complex parameter of `LerchPhi`, a `PointList`'s budget) have no entry; the test holds their right
// answers.

/** The defects, by the name every decline and every probe carries. */
export const CE_0204_DEFECTS = {
  /** With `k := 4` held, `(x²)^k` is boxed as `x^(2k)`, which is `x` at `k = 1/2`. */
  heldValueBoxing: "ce-0204:held-value-boxing",
  /** A compiled `Sum` or `Product` answers NaN at its first NaN term, where the interpreter answers on. */
  sumNaN: "ce-0204:sum-nan",
} as const;

export type Ce0204Defect = (typeof CE_0204_DEFECTS)[keyof typeof CE_0204_DEFECTS];

/** The defects whose shapes decline to the interpreter. The others are census-only: `tests/ce-0204-defects.test.ts`
 *  holds what the pin does, and no expression of ours has a shape that can reach one (the entry point's options, the
 *  declared types), or none that the interpreter disagrees on. */
export const CE_0204_DECLINED: ReadonlySet<Ce0204Defect> = new Set([CE_0204_DEFECTS.heldValueBoxing]);

/** One expression's match: where, and what. `path` indexes the operands from the root (0 is the head). */
export interface Ce0204Hit {
  readonly defect: Ce0204Defect;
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

/**
 * Every match of a known compiler defect in `json`, a MathJSON expression as a compile entry point receives it.
 */
export function findCe0204Defects(json: Node): Ce0204Hit[] {
  const hits: Ce0204Hit[] = [];
  const add = (defect: Ce0204Defect, path: readonly number[], detail: string): void => {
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
      add(CE_0204_DEFECTS.heldValueBoxing, path, "(x^2n)^k with a symbolic k");
    if (head === "Sum" || head === "Product") {
      const term = ops[0];
      const partial = findPartial(term);
      if (partial !== undefined) add(CE_0204_DEFECTS.sumNaN, path, `${head} of a term with ${partial}`);
    }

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
export function ce0204Decline(json: Node): string | undefined {
  const hit = findCe0204Defects(json).find((h) => CE_0204_DECLINED.has(h.defect));
  return hit === undefined ? undefined : `${hit.defect}: ${hit.detail}`;
}

/** The subexpression at `path` of `json`. */
export function atPath(json: Node, path: readonly number[]): Node {
  let node = json;
  for (const i of path) node = isCall(node) ? node[i] : operandsOf(node)[i - 1];
  return node;
}
