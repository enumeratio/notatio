import { createEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// F, E and Pi at m = 0 through an infinite amplitude (Arccsc(0) is ComplexInfinity).

const ce = createEngine(declareAnalytic);

const evaluate = (expr: unknown) => ce.box(expr as never).evaluate();

test("F, E and Pi at m = 0 are their amplitude, ComplexInfinity included; any other m declines", () => {
  const infinite = ["Add", "Pi", ["Arccsc", 0]];
  for (const phi of [["Arccsc", 0], infinite]) {
    expect(evaluate(["IncompleteEllipticF", phi, 0]).json).toBe("ComplexInfinity");
    expect(evaluate(["IncompleteEllipticE", phi, 0]).json).toBe("ComplexInfinity");
    expect(evaluate(["IncompleteEllipticPi", 0, phi, 0]).json).toBe("ComplexInfinity");
  }
  expect(evaluate(["N", ["IncompleteEllipticF", ["Arccsc", 0], 0]]).json).toBe("ComplexInfinity");
  for (const call of [
    ["IncompleteEllipticF", ["Arccsc", 0], 0.5],
    ["IncompleteEllipticE", ["Arccsc", 0], "m"],
    ["IncompleteEllipticPi", 0.3, ["Arccsc", 0], 0],
    ["IncompleteEllipticPi", 0, ["Arccsc", 0], "m"],
  ]) {
    const value = evaluate(call);
    expect(Number.isNaN(value.re), JSON.stringify(call)).toBe(true);
    expect(value.json, JSON.stringify(call)).not.toBe("ComplexInfinity");
  }
});
