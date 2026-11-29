// ExtendedGCD answers a nested tuple, which is not a GLSL point: a shader of it declines (a plot
// takes its CPU path) rather than printing code for the flat triple compute-engine would have given.
import { toGlslFn } from "@notatio/frontend/plot-compile";
import { expect, test } from "vite-plus/test";
import { fullEngine } from "../src/engine.ts";

const ce = fullEngine();

test("a GLSL compile of ExtendedGCD declines", () => {
  for (const call of [
    ["ExtendedGCD", 2, 3],
    ["ExtendedGCD", 6, 9, 15],
    ["ExtendedGCD", "x", "y"],
  ])
    expect(toGlslFn(ce.box(call as never), "x", "y")).toBeUndefined();
  // The control: a head GLSL does compile has a shader.
  expect(toGlslFn(ce.box(["Add", "x", "y"] as never), "x", "y")).toBeDefined();
});
