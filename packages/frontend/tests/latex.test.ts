import { ComputeEngine, LATEX_DICTIONARY, LatexSyntax } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { displayLatexSyntax } from "../src/display.ts";
import { expandDictionaries, latexOf, NOTATIO_LATEX, typedLatex } from "../src/latex.ts";

const ce = new ComputeEngine({
  latexSyntax: new LatexSyntax({ dictionary: [...LATEX_DICTIONARY, ...NOTATIO_LATEX] }),
});

test("a dictionary literal spells out as its entries", () => {
  expect(expandDictionaries(["List", { dict: { a: 1, b: false, c: ["Range", 0, 3] } }])).toEqual([
    "List",
    [
      "Dictionary",
      ["KeyValuePair", { str: "a" }, 1],
      ["KeyValuePair", { str: "b" }, "False"],
      ["KeyValuePair", { str: "c" }, ["Range", 0, 3]],
    ],
  ]);
});

test("a Dictionary is written as its entries", () => {
  const dict = ce.box([
    "Dictionary",
    ["KeyValuePair", { str: "Width" }, 2],
    ["KeyValuePair", { str: "Bijective" }, "False"],
  ]);
  const written = String.raw`\left\lbrace \text{Width}\to 2,\;\text{Bijective}\to \mathrm{False}\right\rbrace`;
  expect(dict.latex).toBe(written);
  expect(latexOf(ce, dict)).toBe(written);
  expect(latexOf(ce, ce.box(["Add", "x", 1]))).toBe("x+1");
});

test("an editor line writes every string the same way, whatever its letters", () => {
  const page = new ComputeEngine({ latexSyntax: displayLatexSyntax(LATEX_DICTIONARY as never, []) });
  for (const s of ["A", "B", "C", "D", "E", "I", "e", "i", "x", "ab", "hello"]) {
    expect(typedLatex(page, ["List", `'${s}'`])).toBe(`\\bigl\\lbrack\\text{${s}}\\bigr\\rbrack`);
  }
});
