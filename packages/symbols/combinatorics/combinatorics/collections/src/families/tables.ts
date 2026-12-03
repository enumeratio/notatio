// Epsil pieces for the families ranked through a table of completions: the table is built
// bottom-up by a `Fold` that appends one row at a time, bound with its type and read with `At`.
// A family that declares it as `FamilyEpsil.tables` has it built once per params, else it is
// built once per call. Shared by the lattice-path, set-partition, permutation and composition areas.

type MathJSON = unknown;

// Every Range states its step: compute-engine counts down when the end is below the start.
export const upTo = (from: MathJSON, to: MathJSON): MathJSON => ["Range", from, to, 1];
export const add = (...xs: MathJSON[]): MathJSON => ["Add", ...xs];
export const sub = (a: MathJSON, b: MathJSON): MathJSON => ["Subtract", a, b];
export const mul = (...xs: MathJSON[]): MathJSON => ["Multiply", ...xs];
export const at = (list: MathJSON, index: MathJSON): MathJSON => ["At", list, index];
export const equal = (a: MathJSON, b: MathJSON): MathJSON => ["Equal", a, b];
export const less = (a: MathJSON, b: MathJSON): MathJSON => ["Less", a, b];
export const and = (...xs: MathJSON[]): MathJSON => ["And", ...xs];
// A literal True/False guard is folded away: dead code, and compiled code declines on it.
export const iff = (condition: MathJSON, then: MathJSON, otherwise: MathJSON): MathJSON =>
  condition === "True" ? then : condition === "False" ? otherwise : ["If", condition, then, otherwise];
/** With `accumulatorType` the accumulator is typed (an untyped one reads as `unknown` to the compiler).
 *  The compiler must prove the initial value and each step's result satisfy the type, so both go
 *  through a typed binding, which is how a value is asserted into a type. */
export const fold = (
  body: MathJSON,
  accumulator: string,
  variable: string,
  init: MathJSON,
  over: MathJSON,
  accumulatorType?: string,
): MathJSON => {
  if (accumulatorType === undefined) return ["Fold", ["Function", body, accumulator, variable], init, over];
  const type = `'${accumulatorType}'`;
  const [start, step] = [`${accumulator}_init`, `${accumulator}_next`];
  const asserted = (name: string, value: MathJSON): MathJSON => [
    "Apply",
    ["Function", name, ["Typed", name, type]],
    value,
  ];
  return [
    "Apply",
    [
      "Function",
      ["Fold", ["Function", asserted(step, body), ["Typed", accumulator, type], variable], start, over],
      ["Typed", start, type],
    ],
    init,
  ];
};
export const map = (body: MathJSON, variable: string, over: MathJSON): MathJSON => [
  "Map",
  ["Function", body, variable],
  over,
];
/** ⌊a / b⌋ for integers, exactly: compute-engine's `Floor` of a big rational rounds through a double. */
export const quotient = (a: MathJSON, b: MathJSON): MathJSON => ["Divide", sub(a, ["Mod", a, b]), b];
/** ⌊log₂ x⌋ for an integer 1 ≤ x < 2^16384, found by shifting the bits off in descending powers of two:
 *  integer arithmetic only, so it compiles over BigInts, which a `Log` does not. */
export const floorLog2 = (x: MathJSON): MathJSON => {
  const [state, k] = ["fl_s", "fl_k"];
  const power = ["Power", 2, k];
  const step = iff(
    ["GreaterEqual", at(state, 1), power],
    ["List", quotient(at(state, 1), power), add(at(state, 2), k)],
    state,
  );
  const shifts = Array.from({ length: 14 }, (_, i) => 2 ** (13 - i));
  return lets([["fl_r", fold(step, state, k, ["List", x, 0], ["List", ...shifts]), "list<integer>"]], at("fl_r", 2));
};
export const len: MathJSON = ["Length", "_x"];
/** C(n, k), 0 outside 0 ≤ k ≤ n: compiled `Binomial` is undefined there. */
export const choose = (n: MathJSON, k: MathJSON): MathJSON => [
  "If",
  ["And", ["LessEqual", 0, k], ["LessEqual", k, n]],
  ["Binomial", n, k],
  0,
];

/** `body` with `name` bound to `value` (a `let`). A list needs its type: an untyped lambda
 *  applied to a list maps over it. */
export const lets = (bindings: readonly (readonly [string, MathJSON, string?])[], body: MathJSON): MathJSON =>
  bindings.reduceRight<MathJSON>(
    (inner, [name, value, type]) => [
      "Apply",
      ["Function", inner, type === undefined ? name : ["Typed", name, `'${type}'`]],
      value,
    ],
    body,
  );

/** `list`, or none of it where `empty` holds: `Take` to a count, since `List()` doesn't join an arm that is a list
 *  of lists (compute-engine 0.208, "arms of two types"). `placeholder` is a list of rows standing in for `list`
 *  there, so `list` is only evaluated where it has an answer. */
export const listUnless = (empty: MathJSON, placeholder: MathJSON, list: MathJSON): MathJSON =>
  lets(
    [["lu_l", iff(empty, lets([["lu_p", placeholder, "list<list<integer>>"]], "lu_p"), list), "list<list<integer>>"]],
    ["Take", "lu_l", iff(empty, 0, ["Length", "lu_l"])],
  );

/** `rows` with each row emptied where `empty` holds, for the same arms `List(List(), List())` can't join;
 *  `placeholder` stands in for `rows` there. */
export const rowsEmptiedIf = (empty: MathJSON, placeholder: MathJSON, rows: MathJSON): MathJSON =>
  lets(
    [
      [
        "re_rows",
        iff(empty, lets([["re_p", placeholder, "list<list<integer>>"]], "re_p"), rows),
        "list<list<integer>>",
      ],
    ],
    map(["Take", "re_r", iff(empty, 0, ["Length", "re_r"])], "re_r", "re_rows"),
  );

/** A list of integers bound once around `body`. */
export const withTable = (name: string, table: MathJSON, body: MathJSON): MathJSON =>
  lets([[name, table, "list<integer>"]], body);

/** Whether every `x` of `over` passes `condition`. */
export const all = (condition: (x: string) => MathJSON, over: MathJSON, x: string): MathJSON =>
  fold(and(`ok_${x}`, condition(x)), `ok_${x}`, x, "True", over);

/**
 * Whether `entry(1..count)` are distinct values in 1..n, in one pass: a list over the values marks
 * each as seen, in place, and its last slot collects a repeat or a value out of range. Read the
 * entries only through `At` (the step is a `ReplaceAt` the compiled fold fills in place).
 */
export const distinctIn = (n: MathJSON, count: MathJSON, entry: (j: string) => MathJSON, tag = "di"): MathJSON => {
  const [seen, j, z] = [`${tag}_seen`, `${tag}_j`, `${tag}_z`];
  const v = entry(j);
  const mark = (slot: MathJSON): MathJSON => ["ReplaceAt", seen, slot, 1];
  const bad = mark(add(n, 1));
  const step = iff(and(["LessEqual", 1, v], ["LessEqual", v, n]), iff(equal(at(seen, v), 0), mark(v), bad), bad);
  const marked = fold(step, seen, j, map(0, z, upTo(1, add(n, 1))), upTo(1, count));
  return equal(at(marked, add(n, 1)), 0);
};

/**
 * A table T(s, c) for s = 0..rows − 1 and c = 0..width − 1, flat by rows: row 0 is `first(c)`,
 * row s is `next(prev, s, c, here)`, where `prev(s', c')` reads an earlier row (s' < s,
 * 0 ≤ c' < width) and `here(c')` an earlier column of this row (c' < c). Rows are joined one per
 * step, so the table is copied rows times, not once per cell; each row is filled in place.
 */
export function rowTable(
  tag: string,
  rows: MathJSON,
  width: MathJSON,
  first: (c: string) => MathJSON,
  next: (
    prev: (s: MathJSON, c: MathJSON) => MathJSON,
    s: string,
    c: string,
    here: (c: MathJSON) => MathJSON,
  ) => MathJSON,
): MathJSON {
  const table = `${tag}_t`;
  const s = `${tag}_s`;
  const c = `${tag}_c`;
  const row = `${tag}_row`;
  const prev = (r: MathJSON, column: MathJSON): MathJSON => at(table, add(mul(r, width), column, 1));
  // A row is filled a cell at a time, in place: the interpreter keeps a `Map` lazy, so a table
  // of mapped rows would re-evaluate every earlier row on each read, exponential in the rows.
  const here = (column: MathJSON): MathJSON => at(row, add(column, 1));
  const cells = (value: MathJSON): MathJSON =>
    fold(
      ["ReplaceAt", row, add(c, 1), value],
      row,
      c,
      map(0, `${tag}_z`, upTo(0, sub(width, 1))),
      upTo(0, sub(width, 1)),
    );
  return fold(["Join", table, cells(next(prev, s, c, here))], table, s, cells(first(c)), upTo(1, sub(rows, 1)));
}

/** Pascal's triangle as a `rowTable`: C(s, c) for s = 0..rows − 1 and c = 0..width − 1. Read it
 *  with `cell`, so a binomial is a lookup, not a product per call. */
export const pascalTable = (tag: string, rows: MathJSON, width: MathJSON): MathJSON =>
  rowTable(
    tag,
    rows,
    width,
    (c) => iff(equal(c, 0), 1, 0),
    (prev, s, c) => iff(equal(c, 0), 1, add(prev(sub(s, 1), sub(c, 1)), prev(sub(s, 1), c))),
  );

/**
 * The digits of `_r` in the colex combinatorial number system over `digits` ranks and `universe`
 * values: c_1 < … < c_digits < universe with C(c_digits, digits) + … + C(c_1, 1) = `_r`
 * (`choose(c, i)` reads C(c, i)). A list whose entry i + 1 is c_i, entry 1 the rank left over.
 * Digits are found from the top: c_i is the greatest c, below c_(i+1), with C(c, i) at most what is
 * left, so the searches together span the universe once.
 */
export function colexDigits(
  tag: string,
  digits: MathJSON,
  universe: MathJSON,
  choose: (c: MathJSON, i: MathJSON) => MathJSON,
): MathJSON {
  const [state, i, c, best, left, found] = ["st", "i", "c", "best", "left", "found"].map((name) => `${tag}_${name}`);
  const cap = iff(equal(i, digits), universe, at(state, add(i, 2)));
  const search = fold(
    iff(["LessEqual", choose(c, i), left], c, best),
    best,
    c,
    sub(i, 1),
    upTo(sub(i, 1), sub(cap, 1)),
  );
  const step = lets(
    [
      [left, at(state, 1), "integer"],
      [found, search, "integer"],
    ],
    ["ReplaceAt", ["ReplaceAt", state, 1, sub(left, choose(found, i))], add(i, 1), found],
  );
  return fold(step, state, i, ["Join", ["List", "_r"], map(0, `${tag}_z`, upTo(1, digits))], ["Range", digits, 1, -1]);
}

/** T(s, c) of a table from `rowTable` bound as `name`, starting `offset` cells in when several
 *  tables share one list (`FamilyEpsil.tables` is a single list). */
export const cell =
  (name: string, width: MathJSON, offset?: MathJSON) =>
  (s: MathJSON, c: MathJSON): MathJSON =>
    at(name, add(...(offset === undefined ? [] : [offset]), mul(s, width), c, 1));

/**
 * The integer ∏ (numerator factors) / ∏ (denominator factors), as the product of p^e over the
 * primes p ≤ `bound`, where e sums, over the prime powers q = p, p², … up to `bound`, how many
 * numerator factors q divides (`above(q)`) less how many denominator factors it divides
 * (`below(q)`); no factor passes `bound`. The primes go in ascending order, so each partial
 * product divides the result and an exact result is never reached through an inexact one, as
 * a product of hooks divided into n! is.
 */
export function primeQuotient(
  tag: string,
  bound: MathJSON,
  above: (q: MathJSON) => MathJSON,
  below: (q: MathJSON) => MathJSON,
): MathJSON {
  const [p, d, acc, state, j, q, e, w, k] = ["p", "d", "acc", "st", "j", "q", "e", "w", "k"].map((x) => `${tag}_${x}`);
  const isPrime = all((x) => ["NotEqual", ["Mod", p, x], 0], upTo(2, sub(p, 1)), d);
  // The state is [exponent so far, the next prime power]; past `bound` it stays put.
  const exponent = at(
    fold(
      iff(
        ["Greater", at(state, 2), bound],
        state,
        lets([[q, at(state, 2), "integer"]], ["List", add(at(state, 1), sub(above(q), below(q))), mul(q, p)]),
      ),
      state,
      j,
      ["List", 0, p],
      upTo(1, bound),
    ),
    1,
  );
  const times = lets([[e, exponent, "integer"]], fold(mul(w, p), w, k, acc, upTo(1, e)));
  return fold(iff(isPrime, times, acc), acc, p, 1, upTo(2, bound));
}
