import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ComputeEngine, LatexSyntax } from "@cortex-js/compute-engine";
import { afterAll, expect, test } from "vite-plus/test";
import { AS_TYPED } from "../src/latex.ts";
import { conventionalLatexDictionary, readCardinalityByType, withStringsWrapped } from "../src/conventional-latex.ts";

// Conventional spellings for native compute-engine heads
// (old-repo issue #376): `LCM`/`MatrixRank`/`Erf` under `\operatorname{...}`, `Zeta` under
// `\zeta` not `\Zeta`. Golden JSON compared with `toEqual` (AGENTS.md); regenerate
// with `UPDATE_LATEX=1 vp test`.

const ce = new ComputeEngine({
  latexSyntax: new LatexSyntax({ dictionary: conventionalLatexDictionary() as never[] }),
});
const bare = new ComputeEngine();

const GOLDEN = fileURLToPath(new URL("./conventional-latex.golden.json", import.meta.url));
const updating = process.env.UPDATE_LATEX === "1";
const golden: Record<string, unknown> = updating ? {} : JSON.parse(readFileSync(GOLDEN, "utf8"));
const fresh: Record<string, unknown> = {};

const record = (key: string, value: unknown): void => {
  if (updating) fresh[key] = value;
  else expect(value, key).toEqual(golden[key]);
};

afterAll(() => {
  if (updating) writeFileSync(GOLDEN, JSON.stringify(fresh, null, 2) + "\n");
});

/** The heads this module fixes, each with an expression to serialize and the
 *  conventional LaTeX strings that should all parse back to it. */
const FIXED: { json: unknown[]; parses: string[] }[] = [
  { json: ["LCM", 4, 6], parses: ["\\operatorname{lcm}(4,6)", "\\mathrm{lcm}(4,6)"] },
  { json: ["MatrixRank", "A"], parses: ["\\operatorname{rank}(A)"] },
  { json: ["Erf", "x"], parses: ["\\operatorname{erf}(x)"] },
  { json: ["Erfc", "x"], parses: ["\\operatorname{erfc}(x)"] },
  { json: ["Arccot", "x"], parses: ["\\operatorname{arccot}(x)"] },
  { json: ["Floor", "x"], parses: ["\\lfloor x\\rfloor"] },
  { json: ["Zeta", 3], parses: ["\\zeta(3)", "\\Zeta(3)"] },
  { json: ["Beta", 2, 3], parses: ["\\mathrm{B}(2,3)", "\\Beta(2,3)"] },
];

for (const { json, parses } of FIXED) {
  const label = JSON.stringify(json);

  test(`serializes conventionally: ${label}`, () => {
    record(`serialize ${label}`, ce.box(json as never).latex);
  });

  test(`round-trips through its own serialization: ${label}`, () => {
    const latex = ce.box(json as never).latex;
    expect(ce.parse(latex).json, latex).toEqual(json);
  });

  for (const p of parses) {
    test(`parses to the fixed head: ${p}`, () => {
      expect(ce.parse(p).json, p).toEqual(json);
    });
  }
}

// A step would be lost between the brackets; `form: "raw"` skips the one-argument signature.
test("Floor and Ceil with a step keep it", () => {
  for (const head of ["Floor", "Ceil"]) {
    const latex = ce.box([head, 226, 10] as never, { form: "raw" }).latex;
    record(`step ${head}`, latex);
    expect(latex).toContain("10");
  }
});

test("Lcm/Gcd naming: the native heads are all-caps (LCM/GCD), not TitleCase", () => {
  // See packages/symbols/combinatorics/statistics/src/permutation.ts — the
  // naming incoherence this old-repo issue's "Lcm"/"Gcd" spelling predates.
  expect(!!bare.box(["LCM", 4, 6]).operatorDefinition).toBe(true);
  expect(!!bare.box(["Lcm", 4, 6]).operatorDefinition).toBe(false);
});

test("Gcd (native GCD) was already conventional -- untouched", () => {
  record("GCD serialize", ce.box(["GCD", 4, 6]).latex);
  expect(ce.box(["GCD", 4, 6]).latex).toEqual(bare.box(["GCD", 4, 6]).latex);
  expect(ce.parse("\\gcd(4,6)").json).toEqual(["GCD", 4, 6]);
});

// Written as typed (not canonicalised), so the shape under test survives boxing.
const WRITTEN: unknown[][] = [
  ["Power", ["Complex", 1, 1], 2],
  ["Square", ["Complex", 1, 1]],
  ["Power", ["Complex", 0, 1], 2],
  ["Power", ["Rational", 2, 3], 2],
  ["Power", ["Factorial", "n"], 2],
  ["Power", ["Power", "x", 2], 3],
  ["Power", ["Add", "x", 1], 2],
  ["Power", ["Rational", 2, 3], ["Rational", 1, 2]],
  ["Rational", -1, 2],
  ["Divide", ["Negate", ["Power", "Pi", 2]], 12],
  ["Divide", "x", -4],
  ["Negate", ["Rational", 3, 4]],
  ["Multiply", ["Rational", -1, 2], "x"],
  ["Add", 1, ["Rational", -1, 2]],
  ["Multiply", ["Complex", 0, 1], "Pi"],
  ["Multiply", ["Complex", 0, -1], ["Ln", "x"]],
  ["Multiply", ["Complex", 0, 2], "Pi"],
  ["Add", "a", ["Multiply", ["Complex", 0, -1], "b"]],
  ["Log", "x"],
  ["Log", "x", 2],
  ["Log10", "x"],
  ["Log2", "x"],
  ["Lb", "x"],
  ["Exp", "x"],
  ["Exp", ["Multiply", 2, "x"]],
  ["Exp", ["Add", "x", 1]],
  ["Arcsec", "x"],
  ["Arccsc", "x"],
  ["Equal", ["Factorial", 5], 5],
  ["Equal", ["Factorial2", 5], ["Factorial", 3]],
  ["Equal", "x", ["Factorial", 5]],
  ["SetMinus", "a", "b"],
  ["SetMinus", "a", "b", "c"],
];

for (const json of WRITTEN) {
  test(`writes conventionally: ${JSON.stringify(json)}`, () => {
    record(`written ${JSON.stringify(json)}`, ce.box(json as never, { form: "raw" }).latex);
  });
}

test("Exp of a compound argument writes as e^{…} and reads back the same", () => {
  const written = ce.box(["Exp", ["Multiply", 2, "x"]] as never, { form: "raw" }).latex;
  expect(written).toBe("\\exponentialE^{2x}");
  expect(ce.parse(written).json).toEqual(ce.parse("\\exp(2x)").json);
});

test("\\mathrm{B} alone reads as the declared B (compute-engine 0.224), and B(2, 3) is still a call to B", () => {
  expect(ce.parse("\\mathrm{B}").json).toEqual("B");
  expect(ce.parse("B(2,3)").json).toEqual(["B", 2, 3]);
});

// Checked (a probe script, not a guess) and left alone: already conventional, and the
// conventional dictionary must not disturb them.
const UNCHANGED: unknown[][] = [
  ["Determinant", "A"],
  ["Trace", "A"],
  ["Sign", "x"],
  ["Arg", "x"],
  ["Mod", 4, 6],
  ["Max", 4, 6],
  ["Min", 4, 6],
  ["Sinc", "x"],
  ["Rank", "A"],
];

for (const json of UNCHANGED) {
  test(`left alone: ${JSON.stringify(json)}`, () => {
    expect(ce.box(json as never).latex).toEqual(bare.box(json as never).latex);
  });
}

test("a power whose base is written as an inline root keeps a single superscript", () => {
  const power = ["Power", 2, ["Multiply", ["Rational", 1, 2], ["Add", 1, "x"]]];
  const entry = ["List", ["List", ["Multiply", ["Rational", 1, 2], power]]];
  expect(ce.box(entry as never, { form: "raw" }).latex).not.toMatch(/\^\{[^{}]*\}\^\{/);
  expect(ce.box(entry as never, { form: "raw" }).latex).toBe(bare.box(entry as never, { form: "raw" }).latex);
});

test("a string's TeX specials are escaped once wrapped for it", () => {
  const latex = (json: unknown) => ce.box(withStringsWrapped(json as never) as never, { form: "raw" }).latex;
  expect(latex("'a#b'")).toBe("\\text{a\\#b}");
  expect(latex(["List", "'{'", "'\\'", "'^'", "'~'"])).toBe(
    "\\bigl\\lbrack\\text{\\{}, \\text{\\textbackslash{}}, \\text{\\textasciicircum{}}, \\text{\\textasciitilde{}}\\bigr\\rbrack",
  );
  expect(latex("'\u{F11E}'")).toBe('\\text{\\char"F11E }');
  // KaTeX has no text-mode glyph for a math symbol: it is set in math instead.
  expect(latex("'∑'")).toBe("\\text{$\\sum$}");
});

test("a call by namespace writes its qualified name, not MemberCall", () => {
  const latex = (json: unknown): string => ce.box(json as never, { form: "raw" }).latex;
  expect(latex(["MemberCall", "enumeratio", "'PolygonalNumber'", 4, 5])).toBe(
    "\\operatorname{enumeratio.PolygonalNumber}(4, 5)",
  );
  expect(latex(["MemberCall", ["Field", "a", "'b'"], "'C'", "x"])).toBe("\\operatorname{a.b.C}(x)");
});

test("a derivative brackets an operand that binds looser than the prime", () => {
  const latex = (json: unknown): string => ce.box(json as never, { form: "raw" }).latex;
  expect(latex(["Derivative", ["Function", ["Block", ["Power", "x", 2]], "x"]])).toBe("(x\\mapsto x^2)^{\\prime}");
  expect(latex(["Derivative", ["Power", "x", 2]])).toBe("(x^2)^{\\prime}");
  expect(latex(["Derivative", "f", 2])).toBe("f^{\\doubleprime}");
  expect(latex(["Apply", ["Derivative", "f", 2], "x"])).toBe("f^{\\doubleprime}(x)");
  // A symbolic or partial order has no prime, so it is the call.
  expect(latex(["Derivative", "f", "k"])).toBe("\\mathrm{Derivative}(f, k)");
});

test("an equation after a factorial reads back as an equation, not as `!=`", () => {
  const written = ce.box(["Equal", ["Factorial", 5], 5] as never, { form: "raw" }).latex;
  expect(ce.parse(written, { form: "raw" }).json).toEqual(["Equal", ["Factorial", 5], 5]);
});

test("arcsec and arccsc read back as the functions", () => {
  for (const head of ["Arcsec", "Arccsc"]) {
    const written = ce.box([head, "x"] as never, { form: "raw" }).latex;
    expect(ce.parse(written, { form: "raw" }).json, written).toEqual([head, "x"]);
  }
});

test("three sets minus one another read back as removing the second, then the third", () => {
  const written = ce.box(["SetMinus", "a", "b", "c"] as never, { form: "raw" }).latex;
  const [head, left, right] = ce.parse(written, { form: "raw" }).json as unknown as unknown[];
  expect(head).toBe("SetMinus");
  expect(right).toBe("c");
  expect(JSON.stringify(left)).toContain('"SetMinus","a","b"');
});

test("the primes of a function symbol read as its derivative", () => {
  const read = (latex: string) => ce.parse(latex, { form: "raw" }).json;
  for (const [latex, order] of [
    ["f'", 1],
    ["f''", 2],
    ["f'''", 3],
    ["f^{\\prime}", 1],
    ["f^{\\prime\\prime}", 2],
    ["f^{\\doubleprime}", 2],
    ["f^{\\tripleprime}", 3],
  ] as const) {
    expect(read(latex), latex).toEqual(["Derivative", "f", order]);
  }
  expect(read("f''(x)")).toEqual(["Apply", ["Derivative", "f", 2], "x"]);
  // Not a symbol: the native read.
  expect(read("(f+g)'")).toEqual(["Derivative", ["Delimiter", ["Add", "f", "g"]]]);
});

test("`|…|` and `\\vert…\\vert` read as Count by the operand's type, else Abs", () => {
  const typed = new ComputeEngine({
    latexSyntax: new LatexSyntax({ dictionary: conventionalLatexDictionary() as never[] }),
  });
  readCardinalityByType(typed);
  typed.declare("s", "set<integer>");
  typed.declare("v", "list<integer>");
  typed.declare("n", "integer");
  const read = (latex: string) => typed.parse(latex, AS_TYPED).json;
  for (const bars of [(x: string) => `|${x}|`, (x: string) => `\\vert ${x}\\vert `]) {
    expect(read(bars("s"))).toEqual(["Count", "s"]);
    expect(read(bars("\\{1,2\\}"))).toEqual(["Count", ["Set", 1, 2]]);
    expect(read(bars("n"))).toEqual(["Abs", "n"]);
    // compute-engine's canonical `Abs` of a list stays `Abs`.
    expect(read(bars("v"))).toEqual(["Abs", "v"]);
    // An undeclared symbol has no type, and reading it does not declare it.
    expect(read(bars("q"))).toEqual(["Abs", "q"]);
  }
  expect(typed.box("q", { form: "raw" }).type.toString()).toBe("unknown");
});

test("a rule is an arrow, as an option in a plotting head's call or anywhere", () => {
  const tex = (json: unknown) => ce.box(json as never, { form: "raw" }).latex;
  expect(tex(["Plot", ["Sin", "x"], ["Tuple", "x", 0, 1], ["Rule", "PlotRange", ["Tuple", -6, 6]]])).toBe(
    "\\operatorname{Plot}(\\sin(x), (x,0,1), \\mathrm{PlotRange}\\to (-6,6))",
  );
  expect(tex(["BarChart", ["List", 1, 2], ["Rule", "PlotRange", "All"]])).toContain(
    "\\mathrm{PlotRange}\\to \\mathrm{All}",
  );
  expect(tex(["Hold", ["Graphics", ["Circle"], ["Rule", "Axes", "True"]]])).toContain(
    "\\mathrm{Axes}\\to \\mathrm{True}",
  );
  // Right-associative, and a left rule or a rule among a sum's terms is fenced.
  expect(tex(["Rule", "a", ["Rule", "b", "c"]])).toBe("a\\to b\\to c");
  expect(tex(["Rule", ["Rule", "a", "b"], "c"])).toBe("(a\\to b)\\to c");
  expect(tex(["Add", "a", ["Rule", "b", "c"]])).toBe("a+(b\\to c)");
  expect(tex(["Rule", "a"])).toBe("\\mathrm{Rule}(a)");
  // A delayed rule is Wolfram's `:\to`, the same way.
  expect(tex(["Plot", "x", ["Tuple", "x", 0, 1], ["RuleDelayed", "PlotLabel", "x"]])).toContain(
    "\\mathrm{PlotLabel}:\\to x",
  );
});

// Printing a rule as `\to` does not change what `\to` means when LaTeX is read: a limit's subscript and a type
// arrow read as on a bare engine (the case a reading of `\to` as `Rule` broke).
test("\\to still reads as compute-engine's To", () => {
  for (const latex of ["\\lim_{x\\to 0}\\frac{\\sin x}{x}", "f: A \\to B", "x\\to 0"]) {
    expect(ce.parse(latex).json, latex).toEqual(bare.parse(latex).json);
  }
  expect((ce.parse("\\lim_{x\\to 0}\\frac{\\sin x}{x}").json as unknown as unknown[])[0]).toBe("Limit");
});
