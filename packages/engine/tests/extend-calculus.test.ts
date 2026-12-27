import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { compileTyped } from "../src/compiled.ts";
import { canonicalCall, extendHead, wrapOperator } from "../src/index.ts";

// A wrapped library head answers `evaluate` through the handler and still reads as the library head to
// `D`, `Series` and `Integrate`, which look the head up by name and bypass a replaced `evaluate`.
const json = (ce: ComputeEngine, expression: unknown) => JSON.stringify(ce.box(expression as never).evaluate().json);

test("wrapOperator on a library head keeps D, Series, Integrate and the lowering, and answers through the handler", () => {
  const plain = new ComputeEngine();
  const ce = new ComputeEngine();
  wrapOperator(
    ce,
    ["Erf", 1],
    (ops) => ops[0]!.is(7),
    () => () => ce.number(42),
    { arity: 1, compile: "builtin", calculus: "inherit" },
  );
  expect(ce.box(["Erf", 7]).evaluate().is(42)).toBe(true);
  expect(ce.box(["Erf", 7]).N().is(42)).toBe(true);
  expect(ce.box(["Erf", 0]).evaluate().is(0)).toBe(true);
  for (const expression of [
    ["D", ["Erf", "x"], "x"],
    ["Series", ["Erf", "x"], "x", 0, 5],
    ["Integrate", ["Erf", "x"], "x"],
  ])
    expect(json(ce, expression), JSON.stringify(expression)).toBe(json(plain, expression));
  expect(compileTyped(ce, ["Erf", "x"], { x: "real" })?.code).toBe(
    compileTyped(plain, ["Erf", "x"], { x: "real" })?.code,
  );
});

test("a second wrapper chains on the first and the library calculus survives both", () => {
  const ce = new ComputeEngine();
  wrapOperator(
    ce,
    ["Erf", 1],
    (ops) => ops[0]!.is(1),
    () => () => ce.number(10),
    { arity: 1, compile: "builtin", calculus: "inherit" },
  );
  wrapOperator(
    ce,
    ["Erf", 1],
    (ops) => ops[0]!.is(2),
    () => () => ce.number(20),
    { arity: 1, compile: "builtin", calculus: "inherit" },
  );
  expect(ce.box(["Erf", 1]).evaluate().is(10)).toBe(true);
  expect(ce.box(["Erf", 2]).evaluate().is(20)).toBe(true);
  expect(json(ce, ["D", ["Erf", "x"], "x"])).toBe(json(new ComputeEngine(), ["D", ["Erf", "x"], "x"]));
});

test("a head whose library canonical was replaced still takes an evaluate, in place", () => {
  const ce = new ComputeEngine();
  extendHead(ce, "Erf", { canonical: (ops) => canonicalCall(ce, "Erf", ops) as never });
  extendHead(ce, "Erf", { evaluate: () => ce.number(5) });
  expect(ce.box(["Erf", 3]).evaluate().is(5)).toBe(true);
});

test("calculus: inherit goes through extend (a new definition); a plain wrap sets evaluate on the one it has", () => {
  const inherit = new ComputeEngine();
  const plain = new ComputeEngine();
  const before = [inherit.lookupDefinition("Erf"), plain.lookupDefinition("Erf")];
  wrapOperator(
    inherit,
    ["Erf", 1],
    () => false,
    () => () => undefined,
    { arity: 1, compile: "builtin", calculus: "inherit" },
  );
  wrapOperator(
    plain,
    ["Erf", 1],
    () => false,
    () => () => undefined,
    { arity: 1, compile: "builtin" },
  );
  expect(inherit.lookupDefinition("Erf")).not.toBe(before[0]);
  expect(plain.lookupDefinition("Erf")).toBe(before[1]);
});

test("a wrapper that declines reaches the inherited handler, through one layer or two, on evaluate and N", () => {
  const plain = new ComputeEngine();
  for (const calculus of [undefined, "inherit"] as const) {
    const ce = new ComputeEngine();
    for (const n of [1, 2])
      wrapOperator(
        ce,
        ["Erf", 1],
        (ops) => ops[0]!.is(10 * n),
        () => () => ce.number(n),
        { arity: 1, compile: "builtin", calculus },
      );
    for (const x of [0.5, 2]) {
      expect(ce.box(["Erf", x]).evaluate().json, `${calculus} evaluate ${x}`).toEqual(
        plain.box(["Erf", x]).evaluate().json,
      );
      expect(ce.box(["Erf", x]).N().json, `${calculus} N ${x}`).toEqual(plain.box(["Erf", x]).N().json);
    }
    expect(ce.box(["Erf", 10]).N().is(1)).toBe(true);
    expect(ce.box(["Erf", 20]).evaluate().is(2)).toBe(true);
  }
});
