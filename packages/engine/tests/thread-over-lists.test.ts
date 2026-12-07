import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { extendHead, threadOverLists } from "../src/index.ts";

// compute-engine 0.213 derives "maps every list operand" from the declared parameter types, so a
// head whose parameters can hold a list, or that was widened or extended afterwards, must be told.
test("threadOverLists maps a list at a parameter that can hold one, and survives an extension", () => {
  const ce = new ComputeEngine();
  ce.declare("Twice", { signature: "(any, any*) -> any", evaluate: () => ce.number(1) });
  expect(ce.box(["Twice", ["List", 1, 2]]).evaluate().json).toBe(1);
  threadOverLists(ce, ["Twice"]);
  expect(ce.box(["Twice", ["List", 1, 2], 3]).evaluate().json).toEqual(["List", 1, 1]);
  const canonical = (ops: unknown, { engine }: { engine: { _fn(head: string, ops: unknown): unknown } }) =>
    engine._fn("Twice", ops);
  extendHead(ce, "Twice", { canonical } as never);
  expect(ce.box(["Twice", ["List", 1, 2], 3]).evaluate().json).toEqual(["List", 1, 1]);
});
