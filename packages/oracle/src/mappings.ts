// Head → external-system source, discriminated by SIGNATURE rather than by name.
//
// A name map is not enough, and `Zeta` is the reason. compute-engine's one-argument `Zeta`
// is Riemann's; its two-argument form is Hurwitz's. SymPy spells both `zeta` with an
// optional second argument; mpmath likewise; Sage has a separate `hurwitz_zeta` and its
// plain `zeta` takes one argument only. So "what does `Zeta` mean over there" has no
// answer — "what does `Zeta` of two arguments mean over there" does. Arity is the coarsest
// useful discriminator and the one used here; `when` is available for the cases where arity
// is not enough (a real versus complex branch, say).
//
// Templates substitute `$1`, `$2`, … with the emitted operands. A system absent from `emit`
// is UNMAPPED, which a scan reports as its own outcome — not as a disagreement, and not as
// evidence the function is missing. Growing this table is the iteration: the scan says which
// head is costing the most coverage, you add a row, you rescan.

import type { Mapping } from "./mapping-rows.ts";
import { MAPPINGS_DATA } from "./mappings-data.ts";
import type { System } from "./systems.ts";

export { type Mapping, mappingsFromBindings } from "./mapping-rows.ts";

/** Systems whose function calls need `threadArg`'s help: the Python family, Julia/Nemo and Rust —
 * our emit templates are plain calls (`binomial(ZZ($1), ZZ($2))`), not `f.($1)` broadcasts, so
 * a raw Julia `Vector` (or Rust list) hits the same "no method" wall a bare Python list does. Only
 * Wolfram's own heads are Listable without this. */
export const THREADS_MANUALLY: readonly System[] = ["sympy", "mpmath", "sage", "julia", "rust"];

/** Head → external-system source, generated from every head's `origin: mapped` `bindings:`
 * rows (https://github.com/enumeratio/notatio/wiki/Archive-Symbol-Metadata step 5;
 * `packages/reference/scripts/collect-mappings.ts`, pinned current by
 * `mappings-migration.test.ts`). */
export const MAPPINGS: readonly Mapping[] = MAPPINGS_DATA;

/**
 * The mapping `system` has for a head at a given arity: its own arity-specific row, else its own
 * general (no-arity) row, else none. Another system's arity-specific row never counts (Rust's `Max/2`
 * must not hide the variadic `Max` of sage, sympy and julia), so the rows are narrowed to ones that emit
 * for `system` before an arity is preferred. A row `on` carriers applies only when `carrier` (the head of the
 * first operand, when it is a call) is one of them, and then wins over a row with none. `extra` (a library's own, `mappingsFromBindings`) goes first.
 */
export function mappingFor(
  head: string,
  arity: number,
  extra: readonly Mapping[],
  system: System,
  carrier?: string,
): Mapping | undefined {
  for (const table of [extra, MAPPINGS]) {
    const rows = table
      .filter(
        (mapping) =>
          mapping.head === head &&
          mapping.emit[system] !== undefined &&
          (mapping.on === undefined || (carrier !== undefined && mapping.on.includes(carrier))),
      )
      .toSorted((a, b) => Number(b.on !== undefined) - Number(a.on !== undefined));
    const found = rows.find((mapping) => mapping.arity === arity) ?? rows.find((m) => m.arity === undefined);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Every head this table says anything about. */
export const mappedHeads = (): string[] => [...new Set(MAPPINGS.map((m) => m.head))].toSorted();
