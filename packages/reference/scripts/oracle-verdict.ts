// How one oracle answer is judged against our pinned value — shared by the scan
// (oracle-scan.ts) and the sampler (oracle-plausible.ts), so both mean the same thing
// by "agree".

import { ComputeEngine } from "@cortex-js/compute-engine";
import {
  agreesWithZeroLeaf,
  alignFunctions,
  type Approximate,
  asNumber,
  bothDecline,
  CARRIER_NAMES,
  compare,
  compareCombination,
  compareCombinations,
  compareHeldCall,
  compareMachine,
  comparePythonStructured,
  compareTrees,
  echoedPart,
  echoesInput,
  factorizationAsPairs,
  isWolframFamily,
  type Leaf,
  leavesCall,
  lookThroughConditions,
  parametersAsArbitraryIntegers,
  type MathJSON,
  parsePython,
  reduce,
  rootsAsPowers,
  scaled,
  solutionSet,
  symbolic,
  type System,
  type Tree,
  type Verdict,
  Undecided,
  valuesOnly,
} from "@notatio/oracle";
import { fromWolfram } from "@notatio/wolfram";
import { measuredTolerance } from "../src/known.ts";

/** Boxing `x^a` types `a` as a number for good: each verdict boxes in a scope of its own. */
const ce = new ComputeEngine();

/**
 * A leaf of the comparison: the number an expression has, else its symbolic text.
 *
 * The pinned `expected` is MathJSON, and the first version of this compared it as raw text
 * against a system's printed output — so `["Rational",-1,2]` "disagreed" with `-1/2`, and
 * `["Multiply",["Rational",1,6],["Power","Pi",2]]` with `Pi^2/6`. Those inflated the count
 * with pure notation and buried the real divergences.
 */
export const leaf = (expr: MathJSON): Leaf => {
  if (holdsUnevaluated(expr)) return symbolic(expr);
  try {
    const boxed = ce.box(expr as Parameters<ComputeEngine["box"]>[0]).N();
    // `.symbol` lives on the narrowed SymbolInterface, with no typed route from the union.
    const name = (boxed as { symbol?: unknown }).symbol;
    if (name === "True") return true;
    if (name === "False") return false;
    const { re, im } = boxed;
    if (typeof re === "number" && Number.isFinite(re)) {
      return typeof im === "number" && im !== 0 && Number.isFinite(im) ? { re, im } : re;
    }
    // A bignum past double range (`9.9e+301029`) keeps its scale rather than reading as its text.
    const big = bignum(expr);
    if (big !== undefined) return big;
  } catch {
    // fall through to the textual form
  }
  return symbolic(expr);
};

/** Heads whose unevaluated form is not a number to sample: `N()` of one integrates or takes a limit numerically (10-17 s for a held 2-D Boole integral). */
const UNEVALUATED_HEADS = new Set(["Integrate", "Limit", "DirectedLimit"]);

/** Whether `expr` still holds an integral or a limit, at any depth. */
export function holdsUnevaluated(expr: MathJSON): boolean {
  if (!Array.isArray(expr)) return false;
  return (
    (typeof expr[0] === "string" && UNEVALUATED_HEADS.has(expr[0])) || expr.some((e) => holdsUnevaluated(e as MathJSON))
  );
}

/** A real written as `{ num }` that no double holds, as its mantissa and exponent. */
function bignum(expr: MathJSON): Approximate | undefined {
  if (typeof expr !== "object" || expr === null || Array.isArray(expr)) return undefined;
  const text = (expr as { num?: unknown }).num;
  if (typeof text !== "string" || Number.isFinite(Number(text))) return undefined;
  return scaled(text);
}

/** Our side of a TEXT comparison (the Python-family systems): the number, else the JSON. */
export const show = (expr: MathJSON, residueClasses = false): string => {
  // A carrier constructor call prints as its contents — the Python-family systems' own
  // encoding is the bare structure, no head wrapper (structural.ts's `reduce` does the same
  // unwrap for the Wolfram path; see https://github.com/enumeratio/notatio/wiki/Speculative-Combinatorics-Layering-and-Plausible §4 step 5).
  if (Array.isArray(expr) && typeof expr[0] === "string" && CARRIER_NAMES.has(expr[0]) && expr.length === 2) {
    return show(expr[1] as MathJSON, residueClasses);
  }
  // A residue class keeps its modulus where the system's value printer writes it so (Sage's does).
  if (
    residueClasses &&
    Array.isArray(expr) &&
    (expr[0] === "ResidueClass" || expr[0] === "IntegerMod") &&
    expr.length === 3
  ) {
    return `ResidueClass(${show(expr[1] as MathJSON, true)}, ${show(expr[2] as MathJSON, true)})`;
  }
  // A graph prints as its canonical tree (the sorted vertices and edge keys, `reduceGraph`), which is what a Python-family
  // value printer writes for one too (Sage's `_enumeratio_graph_json`).
  if (Array.isArray(expr) && expr[0] === "Graph" && expr.length >= 3) return JSON.stringify(reduce(expr, leaf));
  // A list prints as the systems print one, element by element.
  if (Array.isArray(expr) && expr[0] === "List")
    return `[${expr
      .slice(1)
      .map((entry) => show(entry as MathJSON, residueClasses))
      .join(", ")}]`;
  // A bignum keeps its digits: as a double, 5.57e+373 would print as Infinity.
  if (
    typeof expr === "object" &&
    expr !== null &&
    !Array.isArray(expr) &&
    typeof (expr as { num?: unknown }).num === "string"
  )
    return (expr as { num: string }).num;
  const value = leaf(expr);
  return typeof value === "number" ? String(value) : typeof value === "string" ? value : JSON.stringify(value);
};

/** Wolfram's answer, parsed and reduced by `evaluate`; `undefined` when it cannot be read. */
const theirTree = (
  fullForm: string,
  evaluate: (expr: MathJSON) => Leaf,
  prepare: (expr: MathJSON) => MathJSON = (expr) => expr,
): Tree | undefined => {
  try {
    // Precision and accuracy marks are kept: an approximate real is compared within what it vouches for.
    return reduce(prepare(fromWolfram(fullForm, { tags: true }) as MathJSON), evaluate);
  } catch {
    return undefined;
  }
};

/** A system's answer: its printed value, and for Wolfram its numeric form too, and the
 * digits it displays for an arbitrary-precision value. */
export interface Answer {
  readonly value?: string;
  readonly numeric?: string;
  readonly shown?: string;
}

/** An example that asks for digits, `N(x, d)`: its answer promises every digit it shows. */
/** A Wolfram number with no digits of its own: a zero known only to an accuracy (`0``19.8`) or at precision 0 (`0`0`). */
const hasNoDigits = (text: string): boolean => /^\s*[+-]?0*\.?0*(``[0-9.]*|`0\.?0*)\s*$/.test(text);

export const asksForDigits = (expr: MathJSON): boolean => Array.isArray(expr) && expr[0] === "N" && expr.length === 3;

/** A decimal's significant digits alone -- no sign, point, exponent, or leading and trailing
 * zeros -- so `"0.1250"` and `"1.25e-1"` read the same. */
const significant = (text: string): string =>
  text
    .replace(/[eE].*$/, "")
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "")
    .replace(/0+$/, "");

/** Every non-integer number in `expr`, in order, as its significant digits: the digits an
 * `N(x, d)` answer promises. */
function ourDigits(expr: MathJSON): string[] {
  if (Array.isArray(expr)) return expr.flatMap((node) => ourDigits(node as MathJSON));
  const text =
    typeof expr === "number"
      ? String(expr)
      : typeof expr === "object" && expr !== null && typeof (expr as { num?: unknown }).num === "string"
        ? (expr as { num: string }).num
        : undefined;
  return text === undefined || !/[.eE]/.test(text) ? [] : [significant(text)];
}

/** Whether Wolfram's own (exact) answer still holds the call asked. */
const wolframHolds = (call: MathJSON, fullForm: string): boolean => {
  try {
    return leavesCall(call, fromWolfram(fullForm) as MathJSON);
  } catch {
    return false;
  }
};

/** Our side of a Wolfram comparison: Wolfram has no NaN, it spells "no value" `Indeterminate`
 * (emit.ts maps both of ours there), so the two read as one. */
const wolframLeaf = (expr: MathJSON): Leaf => {
  const value = leaf(expr);
  return value === "NaN" ? "Indeterminate" : value;
};

/** A decimal's digits without its leading zeros (and no sign, point or exponent): the digits it shows. */
const shownDigits = (text: string): string =>
  text
    .replace(/[eE].*$/, "")
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");

/** `digits` rounded half up to `count` digits (a carry past the count keeps its leading `1` and zeros). */
function roundedTo(digits: string, count: number): string {
  if (digits.length <= count) return digits.padEnd(count, "0");
  const head = digits.slice(0, count);
  if (digits.charCodeAt(count) < 53) return head;
  return (BigInt(head) + 1n).toString().slice(0, count);
}

/** The precisions a Wolfram value states for its numbers, in order (`0.0033`8.05 - 0.4181`10.15*I`). */
const precisionMarks = (value: string): number[] =>
  [...value.matchAll(/(?<!`)`(\d+(?:\.\d*)?)/g)].map((mark) => Number(mark[1]));

/**
 * Do the digits Wolfram displays match ours, digit for digit? For an `N(x, d)` example, where
 * the last digit is the point: the tolerant comparison can't see it, and Wolfram holds more
 * digits than it shows. `undefined` when the two can't be lined up number for number.
 *
 * A number whose own precision (stated in `wolfram`, the value as Wolfram writes it) is below the `d` digits
 * asked shows only the digits it vouches for: a real part near a cancellation is 0.0033002237 at precision
 * 8.05 where ten were asked. Ours promises all `d`, so it agrees when it rounds to the digits shown. A shown
 * count past the precision, or a precision the value does not state, is held to ours digit for digit.
 */
export function sameDigits(expected: MathJSON, shown: string, wolfram?: string): boolean | undefined {
  // A lone integer (`N(E, 1)` is 3) has no decimal point, but its digits are still promised.
  const ours = typeof expected === "number" ? [significant(String(expected))] : ourDigits(expected);
  const shownNumbers = shown.match(/\d+\.\d*|\.\d+/g) ?? [];
  const theirs = shownNumbers.map(significant);
  if (ours.length === 0 || ours.length !== theirs.length) return undefined;
  const precisions = wolfram === undefined ? [] : precisionMarks(wolfram);
  return ours.every((digits, i) => {
    if (digits === theirs[i]) return true;
    const precision = precisions.length === ours.length ? precisions[i] : undefined;
    const shownFull = shownDigits(shownNumbers[i] as string);
    return (
      precision !== undefined &&
      shownFull.length < digits.length &&
      shownFull.length <= Math.ceil(precision) &&
      roundedTo(digits, shownFull.length) === shownFull
    );
  });
}

/** A `Measurement(value, error)` (a numeric integral) as its value and the tolerance its bar
 * earns, or `undefined` for anything else. */
export function measured(expected: MathJSON): { value: MathJSON; tolerance?: number } | undefined {
  if (!Array.isArray(expected) || expected[0] !== "Measurement" || expected.length !== 3) return undefined;
  const value = expected[1] as MathJSON;
  const tolerance = measuredTolerance(expected);
  return tolerance === undefined ? { value } : { value, tolerance };
}

/** `ours` against several readings of one answer, each entry agreeing with at least one reading. */
function agreeEntrywise(ours: Tree, readings: readonly Tree[], tolerance?: number): boolean {
  if (!Array.isArray(ours)) return readings.some((reading) => compareTrees(ours, reading, tolerance) === "agree");
  const lists = readings.filter(
    (reading): reading is readonly Tree[] => Array.isArray(reading) && reading.length === ours.length,
  );
  return (
    lists.length > 0 &&
    ours.every((entry, i) =>
      agreeEntrywise(
        entry,
        lists.map((list) => list[i] as Tree),
        tolerance,
      ),
    )
  );
}

/** Wolfram's iterator `{n, a, b}` reads back as a `Tuple`; a held `Sum`/`Product` of ours spells it
 * `Limits`. The two are one call, so a call both sides hold must not read as a disagreement. */
function iteratorsAsLimits(expr: MathJSON): MathJSON {
  if (!Array.isArray(expr) || typeof expr[0] !== "string") return expr;
  const [head, ...operands] = expr as [string, ...MathJSON[]];
  const bigOperator = head === "Sum" || head === "Product";
  return [
    head,
    ...operands.map((operand, i) => {
      const inner = iteratorsAsLimits(operand);
      return bigOperator && i > 0 && Array.isArray(inner) && inner[0] === "Tuple" && typeof inner[1] === "string"
        ? ["Limits", ...inner.slice(1)]
        : inner;
    }),
  ] as MathJSON;
}

/** A row whose `known` is 0: ours and theirs each agree with 0 (the known check's floor of 1), and the
 * verdict is agree when both do. `undefined` when either side is no number, for the ordinary comparison. */
function againstZero(system: System, expected: MathJSON, result: Answer, tolerance = 1e-9): Verdict | undefined {
  const theirs = result.value ?? "";
  const trees: (Tree | undefined)[] = isWolframFamily(system)
    ? [
        theirTree(theirs, symbolic),
        result.numeric === undefined ? undefined : theirTree(result.numeric, valuesOnly(leaf)),
      ]
    : [asNumber(theirs) ?? parsePython(theirs)];
  const theirsAtZero = trees.map((tree) => (tree === undefined ? undefined : agreesWithZeroLeaf(tree, tolerance)));
  const oursAtZero = agreesWithZeroLeaf(leaf(expected), tolerance);
  if (oursAtZero === undefined || theirsAtZero.every((zero) => zero === undefined)) return undefined;
  return oursAtZero && theirsAtZero.includes(true) ? "agree" : "disagree";
}

/**
 * The verdict for a system's raised error: `agree` when the error means the input has no value there and
 * ours declines it too, else `undefined` (the row stays an `error`). The error's own text is the row's `out`.
 */
export function refusalVerdict(
  system: System,
  expected: MathJSON,
  call: MathJSON | undefined,
  error: string,
): Verdict | undefined {
  return bothDecline(system, expected, call, error) ? "agree" : undefined;
}

export function verdictOf(...args: Parameters<typeof judge>): Verdict {
  ce.pushScope();
  try {
    return judge(...args);
  } catch (error) {
    // A comparison that could not be made is undecided.
    if (error instanceof Undecided) return "inconclusive";
    throw error;
  } finally {
    ce.popScope();
  }
}

function judge(
  system: System,
  expected: MathJSON,
  result: Answer,
  tolerance?: number,
  /** An `N(x, d)` example: Wolfram's displayed digits must match ours, the last included. */
  asksForDigits = false,
  /** The example's expression: a `Solve` answers rules in Wolfram and values here, compared as a set. */
  call?: MathJSON,
  /** The example's `known`: exactly 0 makes it the reference for both sides. */
  known?: MathJSON,
): Verdict {
  expected = factorizationAsPairs(call, expected);
  const atZero = known === 0 ? againstZero(system, expected, result, tolerance) : undefined;
  if (atZero !== undefined) return atZero;
  // A measurement agrees with a value its error bar holds.
  const measurement = measured(expected);
  if (measurement !== undefined) {
    expected = measurement.value;
    // 1e-9 is `compare`'s and `compareTrees`' own default.
    if (measurement.tolerance !== undefined) tolerance = Math.max(tolerance ?? 1e-9, measurement.tolerance);
  }
  const theirs = result.value ?? "";
  // Both refuse the input (ours by shape, theirs by its own undefined form): neither claims a value.
  if (isWolframFamily(system) && bothDecline(system, expected, call, theirs)) return "agree";
  let verdict: Verdict;
  if (system === "combinatorica" && /^\s*Missing\[\s*"NotCombinatorica"\s*\]\s*$/.test(theirs)) {
    // A template's own "outside what this map covers": a decline, not an answer to disagree with.
    verdict = "inconclusive";
  } else if (isWolframFamily(system)) {
    // Wolfram's answer is never evaluated by our engine on its behalf, or a call it
    // declined (`MatrixRank[{1, 2, 3}]`) comes back as our own answer and agrees. So its
    // exact form is compared as text — an unevaluated form we pinned too — and its
    // numbers are Wolfram's own `N`, of which only numeric values are read as numbers.
    // `ConditionalExpression[value, condition]` is its value: the condition is where it holds.
    // A root is a power: `Root(1/2, 4)` and Wolfram's `Power(2, -1/4)` are one number, spelled alike.
    const prepareOurs = (expr: MathJSON): MathJSON =>
      rootsAsPowers(
        iteratorsAsLimits(
          parametersAsArbitraryIntegers(
            lookThroughConditions(Array.isArray(call) && call[0] === "Solve" ? solutionSet(expr, call) : expr),
          ),
        ),
      );
    // A pure function Wolfram writes with slots (`f[#1] &`) is ours with a named parameter, alpha-equivalent.
    const preparedExpected = prepareOurs(expected);
    const prepare = (expr: MathJSON): MathJSON => alignFunctions(prepareOurs(expr), preparedExpected);
    // A call ours holds is not agreement with the value Wolfram computed from it, whatever the numbers
    // say: ours reads as the call's text, not the number it would evaluate to. A call both sides hold
    // compares as numbers; one only Wolfram holds is checked against its `N`, evidence for our closed form.
    const oursHeld = call !== undefined && leavesCall(call, expected) && !wolframHolds(call, theirs);
    // A rewrite ours has not made reads as its text too: by value it matches what Wolfram rewrote it to.
    const oursEchoes = call !== undefined && echoesInput(call, expected);
    const evaluateOurs = (node: MathJSON): Leaf =>
      (oursHeld && call !== undefined && leavesCall(call, node)) ||
      (oursEchoes && call !== undefined && echoedPart(call, node))
        ? symbolic(node)
        : wolframLeaf(node);
    const ours = reduce(preparedExpected, evaluateOurs);
    const trees = [
      theirTree(theirs, symbolic, prepare),
      result.numeric === undefined ? undefined : theirTree(result.numeric, valuesOnly(leaf), prepare),
    ].filter((tree) => tree !== undefined);
    const verdicts = trees.map((tree) => compareTrees(ours, tree, tolerance));
    verdict = verdicts.length === 0 ? "inconclusive" : verdicts.includes("agree") ? "agree" : (verdicts[0] as Verdict);
    // A list that holds a call in one entry and has a number in another matches neither tree whole:
    // the exact form keeps the call, the numeric form keeps the number. Entry by entry, either will do.
    if (verdict === "disagree" && trees.length > 1 && agreeEntrywise(ours, trees, tolerance)) verdict = "agree";
    // The digits Wolfram displays are the answer: it keeps more than it shows, so the value
    // alone is too strict (N[E, 1] holds 2.718 and shows 3.) as well as too loose.
    // A zero known only to an accuracy (`0``69.3`) has no digits to show: it is zero within 10^-69.3.
    const accuracyZero = /^\s*-?0+\.?0*``/.test(theirs);
    if (asksForDigits && result.shown !== undefined && !accuracyZero) {
      const same = sameDigits(expected, result.shown, theirs);
      if (same !== undefined) verdict = same ? "agree" : "disagree";
    }
    // A zero with no digits (`0``19.8`, `0`0`) says only that the value is below its accuracy: it
    // can't confirm a nonzero answer of ours, though it still agrees with an exact zero.
    if (verdict === "agree" && hasNoDigits(theirs) && !/^-?0(\.0*)?$/.test(show(expected, false)))
      verdict = "inconclusive";
  } else if (theirs.startsWith("combination:")) {
    verdict = compareCombination(expected, theirs);
  } else if (theirs.startsWith("combinations:")) {
    verdict = compareCombinations(expected, theirs);
  } else {
    // An `N(x, d)` ours declines (x held) is not agreement with the d digits the system computed: read by
    // value, our `N` would turn the held call into those digits at double precision. It reads as its text.
    const held = asksForDigits && call !== undefined && leavesCall(call, expected);
    // Rust's doubles are compared relative to their size, its integers and ratios exactly.
    const machine =
      system === "rust" && !held
        ? compareMachine(expected, theirs, tolerance ?? 1e-9, (expr) => {
            const value = leaf(expr);
            return typeof value === "number" ? value : undefined;
          })
        : undefined;
    const ours = held ? symbolic(expected) : show(expected, system === "sage" || system === "sympy");
    verdict = machine ?? compare(ours, theirs, tolerance);
    // A text comparison that disagrees or can't decide (a complex against a real, say)
    // gets a second, structural look.
    if (verdict !== "agree" && machine === undefined && !held) {
      const structured = comparePythonStructured(reduce(expected, leaf), theirs, tolerance);
      if (structured === "agree") verdict = structured;
    }
    // The same call held on both sides, the system spelling its argument its own way.
    if (
      verdict !== "agree" &&
      machine === undefined &&
      !held &&
      compareHeldCall(system, expected, theirs, leaf, tolerance) === "agree"
    )
      verdict = "agree";
    // mpmath ran an `N(x, d)` at d + 20 and rounded to d (run.ts), and Julia writes the d digits of its ball out, so, as for Wolfram, the digits it shows
    // must be ours to the last. The digits alone drop sign, point and exponent, so the value must not disagree.
    if (
      (system === "mpmath" || system === "julia") &&
      asksForDigits &&
      Array.isArray(call) &&
      typeof call[2] === "number"
    ) {
      const same = sameDigits(expected, theirs);
      if (same === false) verdict = "disagree";
      else if (same === true && verdict !== "disagree") verdict = "agree";
    }
  }
  return verdict;
}
