import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { applyAllPatches } from "../src/index.ts";

// A patched head's `evaluate` is ours, but `D`, `Series` and `Integrate` read the library by name and must still
// find it: a replaced `evaluate` that went through `extend` without `calculus: 'inherit'` would leave them inert.
const ce = new ComputeEngine();
applyAllPatches(ce);
const evaluated = (expr: unknown) => ce.box(expr as never).evaluate();

test("D of LerchPhi in z is the library's recurrence form, not an unevaluated Derivative", () => {
  const derivative = evaluated(["D", ["LerchPhi", "x", 2, 3], "x"]);
  expect(derivative.operator).toBe("Divide");
  expect(JSON.stringify(derivative.json)).toContain('["LerchPhi","x",1,3]');
});

test("Series of Zeta(x) at 1 expands through the library, with the Stieltjes constants", () => {
  const series = evaluated(["Series", ["Zeta", "x"], "x", 1, 2]);
  expect(series.operator).toBe("Add");
  expect(JSON.stringify(series.json)).toContain("StieltjesGamma");
});

test("a head the library has no derivative for stays an Apply of Derivative, as before the extension", () => {
  expect(evaluated(["D", ["AGM", 1, "x"], "x"]).operator).toBe("Apply");
});

test("a derivative's calls are the patched heads, not the library's own", () => {
  const derivative = evaluated(["D", ["LerchPhi", "x", 2, 3], "x"]);
  expect(JSON.stringify(derivative.json)).not.toContain("Module");
});
