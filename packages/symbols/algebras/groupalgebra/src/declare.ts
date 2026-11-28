import { declareAlgebra } from "@notatio/structures";
import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { registerNotation } from "@notatio/boxes";
import { integerAt, operandsOf, stringAt, symbolNameOf, widenSignature, wrapOperator } from "@notatio/engine";
import {
  basisElement,
  classSum,
  conjugacyClasses,
  cyclicGroup,
  dihedralGroup,
  directProduct,
  type Element,
  type Group,
  isAbelian,
  isCentral,
  multiplyElements,
  order,
} from "./group.ts";
import {
  alternatingGenerators,
  applyPermutation,
  composePermutations,
  type Cycle,
  cyclesAreValid,
  cyclesToPermutation,
  canonicalCycles,
  factorial,
  identityPermutation,
  invertPermutation,
  isPermutation,
  permutationGroupClosure,
  permutationToCycles,
} from "./permutations.ts";
import {
  alternatingIndex,
  type CycleIndex,
  cyclicIndex,
  dihedralIndex,
  listedIndex,
  MAX_LISTED_DEGREE,
  symmetricIndex,
} from "./cycle-index.ts";
import { GROUPALGEBRA_NOTATION } from "./notation.ts";
import { declareOrbitInventory } from "./orbit-inventory.ts";

const gcdBig = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcdBig(b, a % b));

// Wiring k[G] to compute-engine.
//
// Group elements are named by their LABEL (a string), so `GroupBasis("s0")` is the
// reflection s in a dihedral group. A basis element does not know which group it belongs
// to, so — as with quiver paths — the product takes the group as an argument.
//
// The heads worth having are not really about the product, which is just the group's own
// table. They are about the centre: `ConjugacyClasses`, `ClassSum`, and the fact that a
// class sum commutes with everything.

/**
 * The string an expression carries — which takes more care than it should.
 *
 * `ce.string("s0")` exposes `.string`, but the MathJSON form `["String", "s0"]` does not:
 * it boxes as a String FUNCTION, and canonicalises to a literal whose `.json` is
 * `'"s0"'` — single quotes for the literal, and INNER DOUBLE QUOTES that compute-engine
 * adds for a non-numeric string. `["String", "2"]` meanwhile becomes plain `'2'`. So a
 * naive reader works on numeric labels and silently fails on every other one, which is
 * exactly the bug this replaced: dihedral products quietly stayed symbolic while cyclic
 * ones worked. Strip both layers.
 */

/** Read `CyclicGroup(n)`, `DihedralGroup(n)` or `GroupDirectProduct(g, h)`. */
function groupOf(expr: Expression): Group | undefined {
  const ops = operandsOf(expr);
  if (expr.operator === "CyclicGroup") {
    const n = integerAt(ops[0]);
    return n === undefined ? undefined : cyclicGroup(n);
  }
  if (expr.operator === "DihedralGroup") {
    const n = integerAt(ops[0]);
    return n === undefined ? undefined : dihedralGroup(n);
  }
  if (expr.operator === "GroupDirectProduct") {
    const left = ops[0] === undefined ? undefined : groupOf(ops[0]);
    const right = ops[1] === undefined ? undefined : groupOf(ops[1]);
    return left === undefined || right === undefined ? undefined : directProduct(left, right);
  }
  return undefined;
}

// ── permutations: Cycles, Permute, PermutationGroup ────────────────────────────────

/** Read one cycle `List(i1, i2, …)` as a plain number array, or `undefined` if malformed. */
function cycleOf(expr: Expression): Cycle | undefined {
  if (expr.operator !== "List") return undefined;
  const entries = operandsOf(expr).map(integerAt);
  return entries.every((x): x is number => x !== undefined) ? entries : undefined;
}

/** Read `List(cycle, cycle, …)` — the argument `Cycles` and `PermutationCycles` both take. */
function cycleListOf(listExpr: Expression): Cycle[] | undefined {
  if (listExpr.operator !== "List") return undefined;
  const cycles = operandsOf(listExpr).map(cycleOf);
  return cycles.every((c): c is Cycle => c !== undefined) ? cycles : undefined;
}

/** Read `Cycles(List(cycle, cycle, …))` as an array of cycles. */
function cyclesOf(expr: Expression): Cycle[] | undefined {
  if (expr.operator !== "Cycles") return undefined;
  const listExpr = operandsOf(expr)[0];
  return listExpr === undefined ? undefined : cycleListOf(listExpr);
}

/** Read a plain one-line permutation `List(sigma(1), sigma(2), …)`. */
function oneLineOf(expr: Expression): number[] | undefined {
  if (expr.operator !== "List") return undefined;
  const entries = operandsOf(expr).map(integerAt);
  return entries.every((x): x is number => x !== undefined) ? entries : undefined;
}

/** The largest point a set of cycles mentions. */
const maxSupport = (cycles: readonly Cycle[]): number =>
  cycles.reduce((m, cycle) => cycle.reduce((mm, x) => Math.max(mm, x), m), 0);

/** A one-line word that is actually a permutation -- anything else is left unevaluated. */
function permutationWordOf(expr: Expression): number[] | undefined {
  const word = oneLineOf(expr);
  return word !== undefined && isPermutation(word) ? word : undefined;
}

/** Either notation for a permutation, widened to degree `n` (identity past its own support). */
function permutationOf(expr: Expression, n?: number): number[] | undefined {
  const cycles = cyclesOf(expr);
  if (cycles !== undefined) {
    if (!cyclesAreValid(cycles)) return undefined;
    return cyclesToPermutation(cycles, Math.max(n ?? 0, maxSupport(cycles)));
  }
  const oneLine = permutationWordOf(expr);
  if (oneLine === undefined) return undefined;
  if (n === undefined || n <= oneLine.length) return oneLine;
  return oneLine.concat(identityPermutation(n).slice(oneLine.length));
}

const cyclesExpression = (ce: ComputeEngine, cycles: readonly Cycle[]): Expression =>
  ce.function("Cycles", [
    ce.function(
      "List",
      canonicalCycles(cycles).map((cycle) =>
        ce.function(
          "List",
          cycle.map((x) => ce.number(x)),
        ),
      ),
    ),
  ]);

/** `PermutationGroup(List(Cycles(...), …))` or `PermutationGroup(List(...), n)`. */
function permutationGroupOf(
  expr: Expression,
): { readonly degree: number; readonly generators: readonly number[][] } | undefined {
  if (expr.operator !== "PermutationGroup") return undefined;
  const ops = operandsOf(expr);
  const gensExpr = ops[0];
  if (gensExpr === undefined || gensExpr.operator !== "List") return undefined;
  const generatorCycles = operandsOf(gensExpr).map(cyclesOf);
  if (!generatorCycles.every((g): g is Cycle[] => g !== undefined && cyclesAreValid(g))) {
    return undefined;
  }
  const explicitDegree = integerAt(ops[1]) ?? 0;
  const degree = generatorCycles.reduce((m, g) => Math.max(m, maxSupport(g)), explicitDegree);
  const generators = generatorCycles.map((cycles) => cyclesToPermutation(cycles, degree));
  return { degree, generators };
}

/** A 1-based, possibly-negative (Part-style) index into a list of length `n`. */
const resolvePosition = (index: number, n: number): number | undefined => {
  if (index >= 1 && index <= n) return index - 1;
  if (index <= -1 && -index <= n) return n + index;
  return undefined;
};

/** `GroupAlgebra(group)` → its group. */
const algebraOf = (expr: Expression): Group | undefined =>
  expr.operator === "GroupAlgebra"
    ? (() => {
        const inner = operandsOf(expr)[0];
        return inner === undefined ? undefined : groupOf(inner);
      })()
    : undefined;

export function declareGroupAlgebra(ce: ComputeEngine): void {
  registerNotation(ce, GROUPALGEBRA_NOTATION);
  /** A group, as `groupOf` reads it: one of the Cayley-table carriers, nested. */
  const groupLike = "expression<CyclicGroup> | expression<DihedralGroup> | expression<GroupDirectProduct>";
  /** Every carrier `GroupOrder` answers, including the lazy families with no Cayley table --
   *  collections' permutation families, which type as the collection they are. */
  const anyGroupLike = `${groupLike} | expression<SymmetricGroup> | expression<PermutationGroup> | expression<AlternatingGroup> | indexed_collection`;

  ce.declare("CyclicGroup", { signature: "(integer) -> expression<CyclicGroup>" });
  ce.declare("DihedralGroup", { signature: "(integer) -> expression<DihedralGroup>" });
  ce.declare("GroupDirectProduct", { signature: `(${groupLike}, ${groupLike}) -> expression<GroupDirectProduct>` });
  ce.declareType("group_algebra", "expression<GroupAlgebra>", { mint: false });
  ce.declare("GroupAlgebra", { signature: `(${groupLike}) -> group_algebra` });
  ce.declare("GroupBasis", { signature: "(string) -> number" });

  const basisExpression = (g: Group, i: number): Expression => ce.function("GroupBasis", [ce.string(g.elements[i]!)]);

  const toExpression = (g: Group, element: Element): Expression => {
    const terms = [...element].toSorted(([a], [b]) => a - b);
    if (terms.length === 0) return ce.number(0);
    const parts = terms.map(([index, coefficient]) => {
      const b = basisExpression(g, index);
      return coefficient === 1 ? b : ce.function("Multiply", [ce.number(coefficient), b]);
    });
    return parts.length === 1 ? parts[0]! : ce.function("Add", parts);
  };

  /** Read an element of k[G]: a basis element, a scalar multiple, or a sum of those. */
  const toElement = (g: Group, expr: Expression): Element | undefined => {
    if (expr.operator === "GroupBasis") {
      const label = stringAt(operandsOf(expr)[0]);
      if (label === undefined) return undefined;
      const index = g.elements.indexOf(label);
      return index < 0 ? undefined : basisElement(index);
    }
    const ops = operandsOf(expr);
    if (expr.operator === "Add") {
      const parts = ops.map((op) => toElement(g, op));
      if (!parts.every((p): p is Element => p !== undefined)) return undefined;
      const out = new Map<number, number>();
      for (const part of parts) {
        for (const [i, c] of part) out.set(i, (out.get(i) ?? 0) + c);
      }
      return out;
    }
    if (expr.operator === "Multiply") {
      const read = ops.map((op) => toElement(g, op));
      const carried = read.filter((r) => r !== undefined);
      if (carried.length !== 1) return undefined;
      const index = read.findIndex((r) => r !== undefined);
      const scalars = ops.filter((_, i) => i !== index).map(integerAt);
      if (!scalars.every((s): s is number => s !== undefined)) return undefined;
      const factor = scalars.reduce((a, b) => a * b, 1);
      const out = new Map<number, number>();
      for (const [i, c] of carried[0]!) if (c * factor !== 0) out.set(i, c * factor);
      return out;
    }
    return undefined;
  };

  /** A head taking a group and returning a plain value. */
  const aboutGroup = (head: string, signature: string, answer: (g: Group) => Expression | undefined): void => {
    // Lazy: compute-engine hands a handler that is not lazy the `List` of a finite lazy collection
    // (CE-1807, 0.202.0), and `SymmetricGroup(4)` would arrive as its 24 permutations, not as the group.
    ce.declare(head, {
      signature,
      lazy: true,
      evaluate: (ops: readonly Expression[]) => {
        const g = ops[0] === undefined ? undefined : groupOf(ops[0].evaluate());
        return g === undefined ? undefined : answer(g);
      },
    });
  };

  aboutGroup("GroupOrder", `(${anyGroupLike}) -> integer`, (g) => ce.number(order(g)));
  // GroupOrder(SymmetricGroup(n)) -> n!. SymmetricGroup is @notatio/combinatorics/collections' own
  // lazy indexed family (n! one-line words) rather than a Group this package builds a
  // Cayley table for -- n! elements would make that table, not the answer, the expensive
  // part. Attached right here (not from collections, which declares SymmetricGroup) so it
  // works regardless of which of the two packages happens to declare first; wrapOperator
  // only needs GroupOrder's OWN definition to exist yet, which it now does.
  wrapOperator(
    ce,
    ["GroupOrder", ["SymmetricGroup", 1]],
    (ops) => ops[0]?.operator === "SymmetricGroup",
    () => (ops) => {
      const n = integerAt(operandsOf(ops[0]!)[0]);
      return n === undefined ? undefined : ce.number(factorial(n));
    },
    1,
  );
  // GroupOrder(PermutationGroup(gens)) -> |⟨gens⟩|, by BFS closure. No Cayley table exists
  // up front here — only generators — so this sidesteps `groupOf` entirely, same reasoning
  // as the SymmetricGroup wrapper just above.
  wrapOperator(
    ce,
    ["GroupOrder", ["PermutationGroup", 1]],
    (ops) => ops[0]?.operator === "PermutationGroup",
    () => (ops) => {
      const group = permutationGroupOf(ops[0]!);
      if (group === undefined) return undefined;
      const closure = permutationGroupClosure(group.generators, group.degree);
      return closure === undefined ? undefined : ce.number(closure.length);
    },
    1,
  );

  aboutGroup("GroupIsAbelian", `(${groupLike}) -> boolean`, (g) => ce.symbol(isAbelian(g) ? "True" : "False"));
  aboutGroup("GroupElements", `(${groupLike}) -> list<expression<GroupBasis>>`, (g) =>
    ce.function(
      "List",
      g.elements.map((_, i) => basisExpression(g, i)),
    ),
  );
  // GroupElements(PermutationGroup(gens)) prints elements as Cycles(...), not GroupBasis
  // labels -- so it bypasses `aboutGroup`/`basisExpression`, which are tied to the
  // Cayley-table Group's string labels. A second, list argument selects elements by
  // POSITION in the (sorted) closure -- Part semantics, negative counts from the end --
  // rather than picking points of the domain, matching Wolfram's own GroupElements(g, list).
  widenSignature(
    ce,
    "GroupElements",
    `(${groupLike} | expression<PermutationGroup> | expression<AlternatingGroup>, list<integer>?) -> list<expression>`,
  );
  wrapOperator(
    ce,
    ["GroupElements", ["PermutationGroup", 1]],
    (ops) => ops[0]?.operator === "PermutationGroup",
    () => (ops) => {
      const group = permutationGroupOf(ops[0]!);
      if (group === undefined) return undefined;
      const closure = permutationGroupClosure(group.generators, group.degree);
      if (closure === undefined) return undefined;
      const elements = closure.map((sigma) => permutationToCycles(sigma));
      if (ops[1] === undefined) {
        return ce.function(
          "List",
          elements.map((cycles) => cyclesExpression(ce, cycles)),
        );
      }
      const positions = oneLineOf(ops[1]);
      if (positions === undefined) return undefined;
      const picked = positions.map((p) => resolvePosition(p, elements.length));
      if (!picked.every((p): p is number => p !== undefined)) return undefined;
      return ce.function(
        "List",
        picked.map((i) => cyclesExpression(ce, elements[i]!)),
      );
    },
    { min: 1, max: 2 },
  );
  aboutGroup("ConjugacyClasses", `(${groupLike}) -> list<list<expression<GroupBasis>>>`, (g) =>
    ce.function(
      "List",
      conjugacyClasses(g).map((members) =>
        ce.function(
          "List",
          members.map((i) => basisExpression(g, i)),
        ),
      ),
    ),
  );
  // The dimension of the centre — and the number of irreducible characters of G.
  aboutGroup("GroupCentreDimension", `(${groupLike}) -> integer`, (g) => ce.number(conjugacyClasses(g).length));

  /** The k-th class sum: a basis element of the centre of k[G]. */
  ce.declare("ClassSum", {
    signature: `(${groupLike}, integer) -> expression`,
    evaluate: (ops: readonly Expression[]) => {
      const g = ops[0] === undefined ? undefined : groupOf(ops[0]);
      const k = integerAt(ops[1]);
      if (g === undefined || k === undefined) return undefined;
      const classes = conjugacyClasses(g);
      const members = classes[k - 1]; // 1-indexed, as elsewhere in the catalogue
      return members === undefined ? undefined : toExpression(g, classSum(members));
    },
  });

  /** Whether an element lies in the centre. */
  ce.declare("IsCentral", {
    signature: `(${groupLike}, expression) -> boolean`,
    evaluate: (ops: readonly Expression[]) => {
      const g = ops[0] === undefined ? undefined : groupOf(ops[0]);
      const element = g === undefined || ops[1] === undefined ? undefined : toElement(g, ops[1]);
      if (g === undefined || element === undefined) return undefined;
      return ce.symbol(isCentral(g, element) ? "True" : "False");
    },
  });

  /** The product of k[G] — it takes the group, since a basis element does not carry it. */
  ce.declare("GroupProduct", {
    signature: `(${groupLike}, expression, expression) -> expression`,
    evaluate: (ops: readonly Expression[]) => {
      const g = ops[0] === undefined ? undefined : groupOf(ops[0]);
      if (g === undefined) return undefined;
      const a = ops[1] === undefined ? undefined : toElement(g, ops[1]);
      const b = ops[2] === undefined ? undefined : toElement(g, ops[2]);
      if (a === undefined || b === undefined) return undefined;
      return toExpression(g, multiplyElements(g, a, b));
    },
  });

  // ── permutations: Cycles, PermutationCycles, InversePermutation, Permute, PermutationGroup ──

  /** `Cycles(List(cycle, …))` — a carrier for a permutation in disjoint-cycle notation.
   *  Canonicalizes as Wolfram's does: no fixed points, each cycle from its smallest point, cycles by first point. */
  ce.declare("Cycles", {
    signature: "(list<list<integer>>) -> expression<Cycles>",
    evaluate: (ops: readonly Expression[]) => {
      const cycles = ops[0] === undefined ? undefined : cycleListOf(ops[0]);
      if (cycles === undefined || !cyclesAreValid(cycles)) return undefined;
      const canonical = canonicalCycles(cycles);
      if (JSON.stringify(canonical) === JSON.stringify(cycles)) return undefined; // already canonical
      return cyclesExpression(ce, canonical);
    },
  });

  /** `PermutationCycles(perm)` -> cycle notation; `PermutationCycles(perm, f)` wraps EVERY
   *  position (fixed points included) with `f` instead of `Cycles`. */
  const permutationCycles = (ops: readonly Expression[]): Expression | undefined => {
    const input = ops[0];
    if (input === undefined) return undefined;
    const head = ops[1];
    if (head === undefined) {
      // Cycles(...) is already in cycle notation -- pass it through unchanged.
      if (input.operator === "Cycles") return input;
      const perm = permutationWordOf(input);
      if (perm === undefined) return undefined;
      return cyclesExpression(ce, permutationToCycles(perm));
    }
    const headName = symbolNameOf(head);
    if (headName === undefined) return undefined;
    const perm = permutationOf(input);
    if (perm === undefined) return undefined;
    const cycles = permutationToCycles(perm, true);
    // Evaluated here: a handler's result isn't re-evaluated, so `Identity` would stay wrapped.
    return ce
      .function(headName, [
        ce.function(
          "List",
          cycles.map((cycle) =>
            ce.function(
              "List",
              cycle.map((x) => ce.number(x)),
            ),
          ),
        ),
      ])
      .evaluate();
  };
  /** Either notation `permutationOf` reads, on its own or paired with a wrapping head. */
  const permutationLike = "expression<Cycles> | list<integer>";
  const existing = ce.lookupDefinition("PermutationCycles");
  if (existing === undefined || !("operator" in existing)) {
    ce.declare("PermutationCycles", {
      // The wrapping head (second arg) is a bare name like `head`, but also legally the
      // name of an existing function like `Identity` — which boxes with a FUNCTION type,
      // not `symbol`, so the parameter can't be narrower than `any`.
      signature: `(${permutationLike}, any?) -> any`,
      evaluate: permutationCycles,
    });
  } else {
    // @notatio/combinatorics' carrier constructor got the name first; a second declare throws.
    widenSignature(
      ce,
      "PermutationCycles",
      `(${String(existing.operator.signature)}) & ((${permutationLike}, any?) -> any)`,
    );
    wrapOperator(
      ce,
      ["PermutationCycles"],
      () => true,
      (native) => (ops, options) => permutationCycles(ops) ?? native?.(ops, options),
    );
  }

  /** `InversePermutation(perm)`, in either notation. */
  ce.declare("InversePermutation", {
    signature: `(${permutationLike}) -> ${permutationLike}`,
    evaluate: (ops: readonly Expression[]) => {
      const input = ops[0];
      if (input === undefined) return undefined;
      if (input.operator === "Cycles") {
        const cycles = cyclesOf(input);
        if (cycles === undefined || !cyclesAreValid(cycles)) return undefined;
        // (i1 i2 … ik)⁻¹ is (i1 ik … i2); cyclesExpression restarts each at its smallest point.
        return cyclesExpression(
          ce,
          cycles.map((cycle) => [cycle[0]!, ...cycle.slice(1).toReversed()]),
        );
      }
      const perm = permutationWordOf(input);
      return perm === undefined
        ? undefined
        : ce.function(
            "List",
            invertPermutation(perm).map((x) => ce.number(x)),
          );
    },
  });

  /** Wolfram's rule for a result's notation: `Cycles` when any operand is `Cycles` (or none
   *  is given), else a list. */
  const inNotationOf = (operands: readonly Expression[], sigma: readonly number[]): Expression =>
    operands.length === 0 || operands.some((op) => op.operator === "Cycles")
      ? cyclesExpression(ce, permutationToCycles(sigma))
      : ce.function(
          "List",
          sigma.map((x) => ce.number(x)),
        );

  /** `PermutationProduct(p, q, …)` applies the LEFT factor first (Wolfram's order). */
  ce.declare("PermutationProduct", {
    signature: `(${permutationLike}*) -> ${permutationLike}`,
    evaluate: (ops: readonly Expression[]) => {
      const degree = Math.max(
        0,
        ...ops.map((op) => (op.operator === "Cycles" ? maxSupport(cyclesOf(op) ?? []) : (oneLineOf(op)?.length ?? 0))),
      );
      const factors = ops.map((op) => permutationOf(op, degree));
      if (!factors.every((f): f is number[] => f !== undefined)) return undefined;
      return inNotationOf(
        ops,
        factors.reduce((product, factor) => composePermutations(product, factor), identityPermutation(degree)),
      );
    },
  });

  /** `PermutationPower(p, n)`, `n` any integer; a negative `n` powers the inverse. */
  ce.declare("PermutationPower", {
    signature: `(${permutationLike}, integer) -> ${permutationLike}`,
    evaluate: (ops: readonly Expression[]) => {
      const base = ops[0];
      const exponent = ops[1] === undefined ? undefined : integerAt(ops[1]);
      const sigma = base === undefined ? undefined : permutationOf(base);
      if (base === undefined || sigma === undefined || exponent === undefined) return undefined;
      // Square-and-multiply: the exponent can be far larger than the permutation's order.
      let square = exponent < 0 ? invertPermutation(sigma) : sigma;
      let result = identityPermutation(sigma.length);
      for (let n = Math.abs(exponent); n > 0; n = Math.floor(n / 2)) {
        if (n % 2 === 1) result = composePermutations(result, square);
        square = composePermutations(square, square);
      }
      return inNotationOf([base], result);
    },
  });

  /** `Permute(list, perm)` moves the item at position `i` to position `perm(i)`; `perm`
   *  in either notation. `Permute(list, group)` (a `PermutationGroup`) instead returns
   *  the list permuted by EVERY element of the group. */
  ce.declare("Permute", {
    signature: `(list<any>, ${permutationLike} | expression<PermutationGroup>) -> list<any> | list<list<any>>`,
    evaluate: (ops: readonly Expression[]) => {
      const listExpr = ops[0];
      const permExpr = ops[1];
      if (listExpr === undefined || permExpr === undefined || listExpr.operator !== "List") {
        return undefined;
      }
      const items = operandsOf(listExpr);
      const group = permutationGroupOf(permExpr);
      if (group !== undefined) {
        const closure = permutationGroupClosure(group.generators, group.degree);
        if (closure === undefined) return undefined;
        return ce.function(
          "List",
          closure.map((sigma) => ce.function("List", applyPermutation(items, sigma))),
        );
      }
      const perm = permutationOf(permExpr, items.length);
      if (perm === undefined || perm.length > items.length) return undefined;
      return ce.function("List", applyPermutation(items, perm));
    },
  });

  /** `PermutationList(Cycles(...))` -> its one-line image list; `PermutationList(perm, n)`
   *  pads that list to length `n` with fixed points (an `n` short of the cycles' own
   *  support leaves the call unevaluated — there is nowhere for the extra points to go). */
  ce.declare("PermutationList", {
    signature: "(expression<Cycles>, integer?) -> list<integer>",
    evaluate: (ops: readonly Expression[]) => {
      const input = ops[0];
      if (input === undefined || input.operator !== "Cycles") return undefined;
      const cycles = cyclesOf(input);
      if (cycles === undefined || !cyclesAreValid(cycles)) return undefined;
      const support = maxSupport(cycles);
      const requestedN = ops[1] === undefined ? undefined : integerAt(ops[1]);
      if (ops[1] !== undefined && requestedN === undefined) return undefined;
      if (requestedN !== undefined && requestedN < support) return undefined;
      const word = cyclesToPermutation(cycles, requestedN ?? support);
      return ce.function(
        "List",
        word.map((x) => ce.number(x)),
      );
    },
  });

  /** `PermutationReplace(expr, perm)` -- Wolfram's other permutation action, by VALUE
   *  rather than by position (unlike `Permute`): a bare point `i` becomes `perm(i)`, a
   *  list has each entry replaced the same way, and `Cycles(...)` is conjugated —
   *  `perm . cyc . perm⁻¹` — since conjugation is exactly relabelling the points a cycle
   *  names. A point past `perm`'s own support is a fixed point of `perm` and passes
   *  through unchanged. */
  ce.declare("PermutationReplace", {
    signature: `(integer | list<integer> | expression<Cycles>, ${permutationLike}) -> integer | list<integer> | expression<Cycles>`,
    evaluate: (ops: readonly Expression[]) => {
      const expr = ops[0];
      const permExpr = ops[1];
      if (expr === undefined || permExpr === undefined) return undefined;
      const perm = permutationOf(permExpr);
      if (perm === undefined) return undefined;
      const replacePoint = (i: number): number | undefined => {
        if (!Number.isSafeInteger(i) || i < 1) return undefined;
        return i <= perm.length ? perm[i - 1]! : i;
      };
      if (expr.operator === "Cycles") {
        const cycles = cyclesOf(expr);
        if (cycles === undefined || !cyclesAreValid(cycles)) return undefined;
        const degree = Math.max(maxSupport(cycles), perm.length);
        const widePerm = permutationOf(permExpr, degree)!;
        // Conjugate at the PERMUTATION level (sigma . tau . sigma⁻¹), then re-derive cycles
        // the same way PermutationCycles/GroupElements do: `permutationToCycles` is Cycles'
        // own canonical presentation (smallest point first, ascending order, singletons
        // dropped) — a bare per-entry relabelling keeps the input's rotation and order,
        // which is right for a literal Cycles(...) but not for a COMPUTED result.
        const tau = cyclesToPermutation(cycles, degree);
        const inverseSigma = invertPermutation(widePerm);
        const conjugatedTau = tau.map((_, i) => widePerm[tau[inverseSigma[i]! - 1]! - 1]!);
        return cyclesExpression(ce, permutationToCycles(conjugatedTau));
      }
      if (expr.operator === "List") {
        const replaced = operandsOf(expr).map((item) => {
          const n = integerAt(item);
          return n === undefined ? undefined : replacePoint(n);
        });
        if (!replaced.every((x): x is number => x !== undefined)) return undefined;
        return ce.function(
          "List",
          replaced.map((x) => ce.number(x)),
        );
      }
      const n = integerAt(expr);
      if (n === undefined) return undefined;
      const result = replacePoint(n);
      return result === undefined ? undefined : ce.number(result);
    },
  });

  // PermutationGroup(List(Cycles(...), …)) and PermutationGroup(List(...), n) are pure
  // carriers, read by `permutationGroupOf` above -- same shape as CyclicGroup/DihedralGroup,
  // which stay symbolic rather than evaluating to anything.
  ce.declare("PermutationGroup", { signature: "(list<expression<Cycles>>, integer?) -> expression<PermutationGroup>" });

  /** `GroupGenerators(PermutationGroup(gens))` -> the given generators, in cycle notation. */
  ce.declare("GroupGenerators", {
    signature: "(expression<PermutationGroup> | expression<AlternatingGroup>) -> list<expression<Cycles>>",
    evaluate: (ops: readonly Expression[]) => {
      const group = ops[0] === undefined ? undefined : permutationGroupOf(ops[0]);
      if (group === undefined) return undefined;
      return ce.function(
        "List",
        group.generators.map((sigma) => cyclesExpression(ce, permutationToCycles(sigma))),
      );
    },
  });

  // AlternatingGroup(n): the even permutations of {1..n} — a pure carrier, same shape as
  // SymmetricGroup and PermutationGroup, read by its own GroupOrder/GroupElements/
  // GroupGenerators wrappers rather than through `groupOf` (no Cayley table: n!/2 elements
  // would make the TABLE, not the answer, the expensive part). Declared down here, after
  // GroupOrder/GroupElements/GroupGenerators all exist, since `wrapOperator` needs the
  // probed head already declared.
  ce.declare("AlternatingGroup", { signature: "(integer) -> expression<AlternatingGroup>" });
  wrapOperator(
    ce,
    ["GroupOrder", ["AlternatingGroup", 1]],
    (ops) => ops[0]?.operator === "AlternatingGroup",
    () => (ops) => {
      const n = integerAt(operandsOf(ops[0]!)[0]);
      if (n === undefined || n < 1) return undefined;
      return ce.number(n <= 2 ? 1 : factorial(n) / 2); // A_1, A_2 are trivial: 1!/2 isn't an integer
    },
    1,
  );
  wrapOperator(
    ce,
    ["GroupGenerators", ["AlternatingGroup", 1]],
    (ops) => ops[0]?.operator === "AlternatingGroup",
    () => (ops) => {
      const n = integerAt(operandsOf(ops[0]!)[0]);
      if (n === undefined || n < 1) return undefined;
      return ce.function(
        "List",
        alternatingGenerators(n).map((sigma) => cyclesExpression(ce, permutationToCycles(sigma))),
      );
    },
    1,
  );
  // GroupElements(AlternatingGroup(n)) -- BFS closure over alternatingGenerators, same
  // Part-style position selector as PermutationGroup's GroupElements above.
  wrapOperator(
    ce,
    ["GroupElements", ["AlternatingGroup", 1]],
    (ops) => ops[0]?.operator === "AlternatingGroup",
    () => (ops) => {
      const n = integerAt(operandsOf(ops[0]!)[0]);
      if (n === undefined || n < 1) return undefined;
      const closure = permutationGroupClosure(alternatingGenerators(n), n);
      if (closure === undefined) return undefined;
      const elements = closure.map((sigma) => permutationToCycles(sigma));
      if (ops[1] === undefined) {
        return ce.function(
          "List",
          elements.map((cycles) => cyclesExpression(ce, cycles)),
        );
      }
      const positions = oneLineOf(ops[1]);
      if (positions === undefined) return undefined;
      const picked = positions.map((p) => resolvePosition(p, elements.length));
      if (!picked.every((p): p is number => p !== undefined)) return undefined;
      return ce.function(
        "List",
        picked.map((i) => cyclesExpression(ce, elements[i]!)),
      );
    },
    { min: 1, max: 2 },
  );

  // CycleIndexPolynomial(group, {x1, x2, …}): Wolfram's convention, x_i marking the i-cycles, so the
  // variable list must reach the group's degree (a shorter one is left unevaluated; Wolfram answers
  // with a polynomial in the wrong variables). Groups act as Wolfram's do: C_n and D_n on n points
  // (D_1 on 2, D_2 on 4), S_n and A_n on n, a PermutationGroup on the points it moves.
  ce.declare("CycleIndexPolynomial", {
    signature: `(${anyGroupLike}, list) -> number`,
    // Lazy, as `aboutGroup`: the group is read as written.
    lazy: true,
    evaluate: (ops: readonly Expression[]) => {
      const group = ops[0]?.evaluate();
      const list = ops[1]?.evaluate();
      if (group === undefined || list?.operator !== "List") return undefined;
      const variables = operandsOf(list);
      const n = integerAt(operandsOf(group)[0]);
      let index: CycleIndex | undefined;
      switch (group.operator) {
        case "CyclicGroup":
          index = n === undefined ? undefined : cyclicIndex(n);
          break;
        case "DihedralGroup":
          index = n === undefined ? undefined : dihedralIndex(n);
          break;
        case "SymmetricGroup":
          index = n === undefined ? undefined : symmetricIndex(n);
          break;
        case "AlternatingGroup":
          index = n === undefined ? undefined : alternatingIndex(n);
          break;
        case "PermutationGroup": {
          const read = permutationGroupOf(group);
          const closure =
            read && read.degree <= MAX_LISTED_DEGREE && permutationGroupClosure(read.generators, read.degree);
          index = read && closure ? listedIndex(closure, read.degree) : undefined;
          break;
        }
      }
      if (index === undefined || variables.length < index.degree) return undefined;
      const { order } = index;
      const terms = [...index.types.values()].map(({ exponents, count }) => {
        const divisor = gcdBig(count, order);
        const factors: Expression[] = [];
        if (count !== order)
          factors.push(ce.function("Divide", [ce.number(count / divisor), ce.number(order / divisor)]));
        exponents.forEach((power, i) => {
          if (power > 0) factors.push(ce.function("Power", [variables[i]!, ce.number(power)]));
        });
        return factors.length === 0 ? ce.number(1) : ce.function("Multiply", factors);
      });
      return ce.function("Add", terms);
    },
  });

  declareOrbitInventory(ce);

  declareAlgebra(ce, {
    type: "group_algebra",
    basis: (expr) => {
      const g = algebraOf(expr);
      if (g === undefined || order(g) > 512) return undefined;
      return ce.function(
        "List",
        g.elements.map((_, i) => basisExpression(g, i)),
      );
    },
    dimension: (expr) => {
      const g = algebraOf(expr);
      return g === undefined ? undefined : ce.number(order(g));
    },
    contains: (element, expr) => {
      const g = algebraOf(expr);
      if (g === undefined) return undefined;
      const read = toElement(g, element);
      return ce.symbol(read === undefined ? "False" : "True");
    },
  });
}
