import { expect, test } from "vite-plus/test";
import { fullEngine } from "../src/index.ts";

// Zeta is wrapped without `calculus: 'inherit'` (ce-patches): through `extend` the library Series path
// holds the expansion at 0, where the head's own definition expands it in derivatives at 0.
test("Series of Zeta(x) at 0 expands in derivatives of Zeta at 0, and at 1 in Stieltjes constants", () => {
  const ce = fullEngine();
  const at0 = JSON.stringify(ce.box(["Series", ["Zeta", "x"], "x", 0, 2]).evaluate().json);
  expect(at0).toContain('["Apply",["Derivative","Zeta",1],0]');
  expect(at0).toContain('["Apply",["Derivative","Zeta",2],0]');
  expect(JSON.stringify(ce.box(["Series", ["Zeta", "x"], "x", 1, 2]).evaluate().json)).toContain("StieltjesGamma");
});
