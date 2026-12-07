import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// HypergeometricUStar(a,b,z) = z^a·U(a,b,z) — see hypergeometric-ustar.ts for Kummer's
// connection formula. mpmath's `z**a * hyperu(a,b,z)` values are pinned as examples on
// the head's record.

const ce = new ComputeEngine();
declareAnalytic(ce);

test("declines z = 0", () => {
  expect(ce.box(["HypergeometricUStar", 1, 2, 0]).N().operator).toBe("HypergeometricUStar");
});

test("an integer b answers (DLMF 13.2.9): z^a U(1, 2, 3) = 3 · 1/3", () => {
  expect(ce.box(["HypergeometricUStar", 1, 2, 3]).N().re).toBeCloseTo(1, 14);
});
