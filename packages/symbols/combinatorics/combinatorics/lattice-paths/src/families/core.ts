// DyckPaths split out of collections/src/families/core.ts (which mixed every area) per
// https://github.com/enumeratio/notatio/wiki/Speculative-Combinatorics-Layering-and-Plausible
// §4 step 5. MotzkinPaths/SchroederPaths joined it (§4 step 5, wire-carriers lane A-90):
// their element (list<integer>) matches MotzkinPath/SchroederPath's shape exactly, same as
// DyckPaths <-> DyckPath. LatticePaths and FibonacciWords declare no carrier at all and stay in
// collections per step 5 rule 4 -- so does most of paths-partitions.ts's lattice-path block for
// the same reason (see lattice-paths/src/families/paths-partitions.ts).
//
// All three are walks defined in Epsil (./walks.ts). Their TS kernels live in
// tests/readings/ as the independent reading the agreement tests check against; Motzkin and
// Schröder keep an exact count past 2^53 (`fastCount`).
import type { EpsilFamily, FastKernel } from "../../../collections/src/families/epsil.ts";
import { motzkinExact, schroederExact } from "../../../collections/src/families/exact-recurrences.ts";
import { equal, iff, less, lets, mul, quotient, sub } from "../../../collections/src/families/tables.ts";
import { entries as motzkinVariantEntries } from "./motzkin-variants.ts";
import { entries as slopeEntries } from "./slope-paths.ts";
import { completionsOf, completionsTable, type Step, walkFamily } from "./walks.ts";

const UP: Step = { token: 1, rise: 1, width: 1 };
const DOWN: Step = { token: -1, rise: -1, width: 1 };

/** A walk whose completions are one table. Its height never passes `cap`, half its width: a
 *  walk at height y has taken y steps up and has y down to go. */
const tableWalk = (
  head: string,
  carrier: string,
  width: unknown,
  cap: unknown,
  steps: readonly Step[],
  fastCount: FastKernel["count"],
  bigSamples: EpsilFamily["bigSamples"],
) =>
  walkFamily({
    head,
    carrier,
    fastCount,
    bigSamples,
    params: ["_n"],
    width,
    steps,
    tables: [completionsTable("t", steps, width, cap)],
    completions: completionsOf(cap),
  });

/** The Dyck walks of width w from height y down to 0, by the ballot formula C(w, d) − C(w, d − 1),
 *  where d = (w − y)/2 of the w steps go up. */
const ballot = (w: unknown, y: unknown): unknown =>
  lets(
    // At a literal height `quotient` is read as an integer division; at a run-time height `w − y` is a sum, whose terms
    // canonicalization folds into the numerator of `(a − Mod(a, 2)) / 2`, leaving `1/2` a literal the bigint mode declines, so
    // it is `Floor(a / 2)`, which it lowers (and which it declines where `a` is a literal's sum: the count).
    [["bd", typeof y === "number" ? quotient(sub(w, y), 2) : ["Floor", ["Divide", sub(w, y), 2]], "integer"]],
    iff(
      ["Or", less(w, y), equal(["Mod", sub(w, y), 2], 1)],
      0,
      sub(["Binomial", w, "bd"], iff(equal("bd", 0), 0, ["Binomial", w, sub("bd", 1)])),
    ),
  );

/** Up (1) before down (0), semilength n: Catalan(n). Its completions are closed, so it needs no table. */
export const dyckPaths = walkFamily({
  head: "DyckPaths",
  carrier: "DyckPath",
  params: ["_n"],
  width: mul(2, "_n"),
  steps: [UP, { token: 0, rise: -1, width: 1 }],
  tables: [],
  completions: ballot,
  // Catalan(n) first passes 2^53 at n = 31.
  bigSamples: [[31], [34]],
});
/** Up (1), level (0), down (−1), length n: the Motzkin numbers. */
export const motzkinPaths = tableWalk(
  "MotzkinPaths",
  "MotzkinPath",
  "_n",
  quotient("_n", 2),
  [UP, { token: 0, rise: 0, width: 1 }, DOWN],
  ([n]) => motzkinExact(n),
  // M(n) first passes 2^53 at n = 39.
  [[39], [44]],
);
/** Large Schröder paths of width 2n: up (1), a level step two wide (2), down (−1). */
export const schroederPaths = tableWalk(
  "SchroederPaths",
  "SchroederPath",
  mul(2, "_n"),
  "_n",
  [UP, { token: 2, rise: 0, width: 2 }, DOWN],
  ([n]) => schroederExact(n),
  // S(n) first passes 2^53 at n = 24.
  [[24], [28]],
);

export const entries = [dyckPaths, motzkinPaths, schroederPaths, ...slopeEntries, ...motzkinVariantEntries];
