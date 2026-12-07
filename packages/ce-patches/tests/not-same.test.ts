import { ComputeEngine } from "@cortex-js/compute-engine";
import { compile } from "@cortex-js/compute-engine/compile";
import { expect, test } from "vite-plus/test";
import { applyPatch, notSame } from "../src/index.ts";

const ce = new ComputeEngine();
applyPatch(ce, notSame);
const value = (json: unknown): unknown => ce.box(json as never).evaluate().json;

test("two operands: the negation of Same", () => {
  expect(value(["NotSame", "a", "b"])).toBe("True");
  expect(value(["NotSame", "a", "a"])).toBe("False");
  expect(value(["NotSame", 1, ["Add", 0, 1]])).toBe("False");
});

test("more operands: every pair, not just neighbours", () => {
  expect(value(["NotSame", 1, 2, 3])).toBe("True");
  expect(value(["NotSame", "a", "b", "a"])).toBe("False");
});

test("operands are compared by value", () => {
  expect(value(["NotSame", ["Add", 1, 2], 3])).toBe("False");
});

test("compile runs the interpreter's answer or declines, never a different one", () => {
  const compiled = compile(ce.box(["NotSame", 1, 2, 1] as never)) as { run: () => unknown; success: boolean };
  expect(compiled.run()).toBe(false);
});
