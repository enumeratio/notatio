import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ComputeEngine } from "@cortex-js/compute-engine";
import type { MathJsonExpression } from "@cortex-js/compute-engine/epsil";
import { afterAll, expect, test } from "vite-plus/test";
import { toInputForm } from "../src/inputform.ts";
import { parseExpression } from "../src/expression.ts";
import { CORPUS } from "./corpus.ts";

const ce = new ComputeEngine();

/** The canonical MathJSON of an InputForm string, or a diagnostic. */
function reparse(source: string): unknown {
  const { json, errors } = parseExpression(source, { ce });
  if (errors.length) return { parseError: source };
  return ce.box(json as Parameters<ComputeEngine["box"]>[0]).json;
}

// The goldens live in a committed JSON file compared with `toEqual` -- deliberately NOT
// `toMatchSnapshot`, whose client isn't set up when the `test` task runs through
// `vp run`. Regenerate with `UPDATE_INPUTFORM=1 vp test` after an intended change.
const GOLDEN = fileURLToPath(new URL("./inputform.golden.json", import.meta.url));
const updating = process.env.UPDATE_INPUTFORM === "1";
const golden: Record<string, unknown> = updating ? {} : JSON.parse(readFileSync(GOLDEN, "utf8"));
const fresh: Record<string, unknown> = {};

for (const latex of CORPUS) {
  test(`InputForm: ${latex}`, () => {
    const printed = {
      canonical: toInputForm(ce.parse(latex).json),
      raw: toInputForm(ce.parse(latex, { form: "raw" }).json),
    };
    if (updating) {
      fresh[latex] = printed;
      return;
    }
    expect(printed).toEqual(golden[latex]);
  });

  // The point of the format: what it prints, you can type back in. Both trees must
  // re-read as the same expression the LaTeX means -- a rule that changed the meaning
  // would show up here rather than as a prettier string.
  test(`InputForm round-trips: ${latex}`, () => {
    const expected = ce.parse(latex).json;
    expect(reparse(toInputForm(ce.parse(latex).json)), "from the canonical tree").toEqual(expected);
    expect(reparse(toInputForm(ce.parse(latex, { form: "raw" }).json)), "from the raw tree").toEqual(expected);
  });
}

// A ~1KB `FunctionExpand` closed form nests `Power`/`Multiply`/`Add`/`Sqrt` about a
// dozen levels deep. An Epsil formatter exponential in nesting depth hangs on it (~47 s);
// compute-engine's is linear (cortex-js/compute-engine#379), so the budget separates
// bounded from exponential without timing the runner.
const HANG_BUDGET_MS = 10_000;

test(
  "InputForm: a deeply nested closed form prints instead of hanging",
  () => {
    const json = JSON.parse(
      readFileSync(fileURLToPath(new URL("./inputform-hang-repro.json", import.meta.url)), "utf8"),
    ) as MathJsonExpression;

    const start = performance.now();
    const printed = toInputForm(json);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs, `printed in ${elapsedMs.toFixed(1)}ms`).toBeLessThan(HANG_BUDGET_MS);
    expect(reparse(printed)).toEqual(ce.box(json as Parameters<ComputeEngine["box"]>[0]).json);
    // vitest's 5 s default would kill a slow runner before the budget assertion can report.
  },
  2 * HANG_BUDGET_MS,
);

test("InputForm never emits a LaTeX island", () => {
  for (const latex of CORPUS) {
    for (const form of ["canonical", "raw"] as const) {
      const printed = toInputForm(form === "raw" ? ce.parse(latex, { form: "raw" }).json : ce.parse(latex).json);
      expect(printed, `${latex} (${form})`).not.toMatch(/\$/);
    }
  }
});

afterAll(() => {
  if (updating) writeFileSync(GOLDEN, `${JSON.stringify(fresh, null, 2)}\n`);
});

// A parse that keeps the parentheses it was written with: a pair is a tuple, and a bare comma list
// in a call is its members.
test("InputForm: a comma-separated delimiter is a tuple", () => {
  expect(toInputForm(["Plot", "f", ["Delimiter", ["Sequence", "x", 0, 1], "'(,)'"]])).toBe("Plot(f, (x, 0, 1))");
});

test("InputForm: a bare comma list in a call is spread", () => {
  expect(toInputForm(["Derivative", "f", ["Delimiter", ["Sequence", 0, 1], "','"]])).toBe("Derivative(f, 0, 1)");
});

// `-\infty` parses as a negation of `PositiveInfinity`; the constant has a name of its own, and it
// reads back as the same expression.
test("InputForm: a negated PositiveInfinity is NegativeInfinity", () => {
  expect(toInputForm(["Negate", "PositiveInfinity"])).toBe("NegativeInfinity");
  expect(toInputForm(ce.parse("-\\infty", { form: "raw" }).json)).toBe("NegativeInfinity");
  expect(toInputForm(["Add", "x", ["Negate", "PositiveInfinity"]])).toBe("x + NegativeInfinity");
  expect(reparse("NegativeInfinity")).toEqual(ce.box(["Negate", "PositiveInfinity"]).json);
});

// The digit grouping is the caller's: `3_811` by default, `3811` for a host that wants none.
test("InputForm: numberFormat is passed through to the Epsil serializer", () => {
  expect(toInputForm(3811 as never)).toBe("3_811");
  expect(toInputForm(3811 as never, { numberFormat: { digitGroup: 0 } })).toBe("3811");
  expect(toInputForm(["Add", "x", 12345] as never, { numberFormat: { digitGroup: 0 } })).toBe("x + 12345");
});

// `%` and `/` bind like `*`, so a product nested in a product keeps its parentheses:
// `a * (x % 2 * b)`, never `a * x % 2 * b`.
test("InputForm: a product nested in a product stays grouped", () => {
  const inners: MathJsonExpression[] = [
    ["Mod", "x", 2],
    ["Divide", "x", "c"],
  ];
  for (const inner of inners) {
    const tree: MathJsonExpression = ["Multiply", "a", ["Multiply", inner, "b"]];
    const printed = toInputForm(tree);
    expect(printed).toMatch(/^a \* \(x [%/] \w+ \* b\)$/);
    expect(reparse(printed)).toEqual(ce.box(tree as Parameters<ComputeEngine["box"]>[0]).json);
  }
});
