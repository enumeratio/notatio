// GPUShaderForm is the whole shader one of the GPU paths runs for an expression, not "—" (S#8, E#11):
// a kernel's display carries it with the other code forms.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test, vi } from "vite-plus/test";
import { codeForms } from "../src/code-forms.ts";
import { display } from "../src/kernel-host.ts";

const ce = new ComputeEngine();

test("an expression of two reals is the plot grid's fragment shader", () => {
  const { gpushader } = codeForms(ce, ["Add", ["Sin", "x"], ["Power", "y", 2]]);
  expect(gpushader).toContain("float plotFn(float x, float y)");
  expect(gpushader).toContain("uniform Prm { vec4 grid; } prm;");
});

test("an expression of one complex variable is the phase portrait's fragment shader", () => {
  const { gpushader } = codeForms(ce, ["Gamma", "z"]);
  expect(gpushader).toContain("#version 300 es");
  expect(gpushader).toContain("void main()");
  expect(gpushader).toContain("cgamma(");
});

test("an expression with no variable has no shader", () => {
  expect(codeForms(ce, ["Add", 1, 2]).gpushader).toBeUndefined();
});

test("a kernel's display carries the shader beside the other code forms", () => {
  expect(display(ce, ["Add", ["Sin", "x"], ["Power", "y", 2]]).text.gpushader).toContain("float plotFn(");
});

const declares = (shader: string | undefined) =>
  [
    ...(shader ?? "").matchAll(/^(?:const\s+)?(?:float|int|uint|bool|void|[ib]?vec[234]|mat[234])\s+(\w+)\s*[(=;[]/gm),
  ].map((m) => m[1]);

test("a plot that calls no kernel carries no library kernel", () => {
  const { gpushader } = codeForms(ce, ["Add", ["Power", "x", 2], ["Power", "y", 2]]);
  expect(declares(gpushader)).not.toContain("hurwitz");
  expect(declares(gpushader)).not.toContain("cgamma");
  expect(declares(gpushader)).not.toContain("cmul");
});

test("a portrait carries the kernels its expression calls and not the others", () => {
  const names = declares(codeForms(ce, ["Gamma", "z"]).gpushader);
  expect(names).toContain("cgamma");
  expect(names).toContain("uncertain"); // the hatching reads it
  expect(names).not.toContain("cbesselJ");
  expect(names).not.toContain("hurwitz");
});

test("a head with no lowering is declined without a warning", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const json of [["Factorization", 360], ["Divisors", 360], ["Pi"]]) display(ce, json);
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

test("GLSL reads free names as real: Abs(x) compiles, and the other spellings hold", () => {
  const glsl = (json: unknown) => codeForms(new ComputeEngine(), json as never).glsl;
  expect(glsl(["Abs", "x"])).toBe("abs(x)");
  expect(glsl(["Sin", "x"])).toBe("sin(x)");
  expect(glsl(["Sqrt", ["Add", ["Power", "x", 2], ["Power", "y", 2]]])).toBe("sqrt(((x * x) + (y * y)))");
});
