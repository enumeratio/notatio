import { ComputeEngine, version } from "@cortex-js/compute-engine";
import { compile } from "@cortex-js/compute-engine/compile";
import { describe, expect, test } from "vite-plus/test";
import { CE_0187_DEFECTS, ce0187Decline, findCe0187Defects } from "../src/ce-0187.ts";
import { CHECKED_COMPUTE_ENGINE } from "../src/ce-internals.ts";
import { compileExpression, compileTyped } from "../src/compiled.ts";

// One probe per wrong answer that compute-engine's compiler gave at 0.187.1 (BL-557), on a bare engine. The ones the
// pin still has assert that the defect is there: the first release that fixes one fails its probe, which tells us the
// defect is gone, and its name (`CE_0187_DEFECTS`, in src/ce-0187.ts) finds every decline to lift. The ones the pin
// fixed (0.194.0's one compiler, to 0.200.1) assert the right answer, against the interpreter. The probes follow the
// pin and skip in the nightly against compute-engine main (ce-main.yml), which runs a newer version on purpose.

type Run = (vars?: never) => unknown;
interface Compilation {
  readonly code: string;
  readonly run: Run;
}

const js = (expression: unknown, ce: ComputeEngine, options?: object): Compilation =>
  compile(ce.box(expression as never), { fallback: false, ...options } as never) as unknown as Compilation;

const engine = (types: Record<string, string> = {}): ComputeEngine => {
  const ce = new ComputeEngine();
  for (const [name, type] of Object.entries(types)) ce.declare(name, type);
  return ce;
};

/** What the interpreter answers for `expression` with `values` substituted, as a number. */
const interpreted = (ce: ComputeEngine, expression: unknown, values: Record<string, number>): number =>
  ce
    .box(expression as never)
    .subs(Object.fromEntries(Object.entries(values).map(([name, value]) => [name, ce.number(value)])))
    .N().re;

/** `fn` (a function expression) applied to `argument`: compiled, and as the interpreter reads it. */
const applied = (fn: unknown, argument: number): { compiled: number; interpreted: number } => {
  const ce = engine();
  const call = ["Apply", fn, argument];
  return { compiled: js(call, ce).run() as number, interpreted: ce.box(call as never).N().re };
};

const real = (value: unknown): number =>
  typeof value === "number" ? value : (value as { im: number }).im === 0 ? (value as { re: number }).re : NaN;

describe.skipIf(process.env.COMPUTE_ENGINE_MAIN === "1")(
  `compute-engine ${version}'s known compiled wrong answers`,
  () => {
    test("the probes run on the version they were written for", () => {
      expect(version).toBe(CHECKED_COMPUTE_ENGINE);
    });

    describe("fixed: an operator-lowered operand keeps its parentheses", () => {
      test("a function lowered to an operator expression, in a function body", () => {
        // 2·Fract(1.5) is 1; 2/hav(1.5) is 4.3045.
        const fract = applied(["Function", ["Multiply", 2, ["Fract", "y"]], "y"], 1.5);
        expect(fract.compiled).toBe(1);
        expect(fract.interpreted).toBe(1);
        const hav = applied(["Function", ["Divide", 2, ["Haversine", "y"]], "y"], 1.5);
        expect(hav.compiled).toBeCloseTo(hav.interpreted, 9);
        expect(hav.compiled).toBeCloseTo(2 / ((1 - Math.cos(1.5)) / 2), 9);
      });

      test("an If the types decide, and a type ascription, under a product", () => {
        const ce = engine({ x: "real" });
        for (const expression of [
          ["Multiply", 2, ["If", ["Less", 2, 3], ["Add", "x", 1], 0]],
          ["Multiply", 2, ["Typed", ["Add", "x", 1], "'real'"]],
          ["Multiply", 2, ["If", ["Less", "x", 3], ["Add", "x", 1], 0]],
        ]) {
          expect(js(expression, ce).run({ x: 1 } as never), JSON.stringify(expression)).toBe(4);
          expect(interpreted(ce, expression, { x: 1 })).toBe(4);
        }
      });
    });

    describe("fixed: the reciprocal hyperbolic and trigonometric heads", () => {
      test("Csch and Sech in a denominator, and to the power -1", () => {
        const ce = engine({ x: "real" });
        for (const head of ["Csch", "Sech"]) {
          for (const expression of [
            ["Divide", 2, [head, "x"]],
            ["Power", [head, "x"], -1],
          ]) {
            expect(real(js(expression, ce).run({ x: 0.3 } as never)), JSON.stringify(expression)).toBeCloseTo(
              interpreted(ce, expression, { x: 0.3 }),
              12,
            );
          }
        }
      });

      // The rest of the reciprocal family (BL-558): each head under a division and a power, JavaScript and GLSL, at
      // in-domain points, against `.N()`.
      const family = [
        "Csch",
        "Sech",
        "Sec",
        "Csc",
        "Cot",
        "Coth",
        "Arcsec",
        "Arccsc",
        "Arccot",
        "Arcoth",
        "Arcsch",
        "Arsech",
      ];
      // Real-valued at both points, so the compiled value is a number and `.N()` is real.
      const points: Record<string, readonly number[]> = {
        Arcsec: [1.9, 2.5],
        Arccsc: [1.9, 2.5],
        Arcoth: [1.9, 2.5],
        Arsech: [0.3, 0.7],
      };
      const shapes: Record<string, (f: unknown) => unknown> = {
        "2/f": (f) => ["Divide", 2, f],
        "f^2": (f) => ["Power", f, 2],
        "f^-1": (f) => ["Power", f, -1],
        "1/f^2": (f) => ["Divide", 1, ["Power", f, 2]],
      };

      describe.each(family)("%s", (head) => {
        test.each(Object.keys(shapes))("%s is right on JavaScript and GLSL", (shape) => {
          const ce = engine({ x: "real" });
          const expression = shapes[shape]!([head, "x"]);
          expect(js(expression, ce, { to: "glsl" }).code).toBeTruthy();
          for (const x of points[head] ?? [0.7, 1.9]) {
            expect(real(js(expression, ce).run({ x } as never))).toBeCloseTo(interpreted(ce, expression, { x }), 9);
          }
        });
      });
    });

    describe("fixed: Sqrt(X)² and Abs(Block(X)) under an operator", () => {
      const names = { x: "real", y: "real" };
      const squared = ["Power", ["Sqrt", ["Add", ["Square", "x"], ["Square", "y"]]], 2];

      test("a difference, a negation and a product of Sqrt(X)²", () => {
        const ce = engine(names);
        const at = { x: 1, y: 2 };
        for (const [expression, right] of [
          [["Subtract", 1, squared], -4],
          [["Negate", squared], -5],
          [["Multiply", 2, squared], 10],
        ] as const) {
          expect(real(js(expression, ce).run(at as never))).toBeCloseTo(right, 12);
          expect(interpreted(ce, expression, at)).toBe(right);
        }
      });

      test("Abs of a Block, on JavaScript and GLSL", () => {
        const ce = engine(names);
        const expression = ["Multiply", 2, ["Abs", ["Block", ["Add", ["Square", "x"], 1]]]];
        expect(js(expression, ce).run({ x: 1 } as never)).toBe(4);
        expect(interpreted(ce, expression, { x: 1 })).toBe(4);
        expect(js(expression, ce, { to: "glsl" }).code).toBeTruthy();
      });
    });

    test("fixed: a name is an input of the code, whatever the scope holds when the compile runs", () => {
      const ce = engine();
      const expression = ce.box(["Multiply", "x", "k"]);
      ce.pushScope();
      ce.declare("k", "integer");
      ce.assign("k", 4);
      const compiled = compile(expression, { fallback: false }) as unknown as Compilation;
      ce.popScope();
      // `k` is free where the expression was boxed, so the code reads it from the input.
      expect(compiled.run({ x: 1, k: 7 } as never)).toBe(7);
    });

    describe("fixed: a complex parameter of LerchPhi", () => {
      test("an untyped parameter and a real one both give Φ(0.3, 2, 2)", () => {
        for (const parameter of ["t", ["Typed", "t", "'real'"]]) {
          const { compiled, interpreted: right } = applied(["Function", ["LerchPhi", 0.3, "t", 2], parameter], 2);
          expect(right).toBeCloseTo(0.2903, 4);
          expect(compiled).toBeCloseTo(right, 12);
        }
      });
    });

    test("fixed: a PointList is not cut at an iteration budget", () => {
      const ce = engine();
      const expression = ["PointList", ["Range", 1, 5000], ["Range", 1, 5000]];
      expect((js(expression, ce, { iterationBudget: 100 }).run() as unknown[]).length).toBe(5000);
      expect((js(expression, ce).run() as unknown[]).length).toBe(5000);
    });

    describe(CE_0187_DEFECTS.heldValueBoxing, () => {
      test("with k held, (x²)^k is boxed as x^(2k), which loses the absolute value at a changed k", () => {
        const ce = engine();
        ce.declare("k", "integer");
        ce.assign("k", 4);
        const held = ce.box(["Power", ["Square", "x"], "k"]);
        expect(held.json).toEqual(["Power", "x", ["Multiply", 2, "k"]]);
        const at = { x: ce.number(-3), k: ce.number(0.5) };
        // (x²)^(1/2) is 3 at x = -3.
        expect(held.subs(at).evaluate().re).toBe(-3);
        expect(
          engine()
            .box(["Power", ["Square", "x"], "k"])
            .subs(at)
            .evaluate().re,
        ).toBe(3);
      });

      test("the scanner sees the shape", () => {
        const hits = findCe0187Defects(["Power", ["Square", "x"], "k"] as never);
        expect(hits.map((h) => h.defect)).toContain(CE_0187_DEFECTS.heldValueBoxing);
      });
    });

    describe("the census-only defects", () => {
      test(`${CE_0187_DEFECTS.sumNaN}: a Sum answers NaN at its first NaN term, where the interpreter sums on`, () => {
        const ce = engine();
        const expression = ["Sum", ["Sqrt", ["Subtract", "k", 3]], ["Triple", "k", 1, 5]];
        expect(js(expression, ce).run({} as never)).toBeNaN();
        expect(ce.box(expression as never).N().re).toBeCloseTo(2.414213562373095, 12);
      });

      test(`${CE_0187_DEFECTS.complexModeSqrt}: not present at the pin on our compile routes; Sqrt at -4 is 2i in complex mode and NaN in strict mode`, () => {
        const ce = engine({ x: "real" });
        expect(js(["Sqrt", "x"], ce, { mode: "complex" }).run({ x: -4 } as never)).toEqual({ re: 0, im: 2 });
        expect(js(["Sqrt", "x"], ce).run({ x: -4 } as never)).toBeNaN();
      });

      test(`${CE_0187_DEFECTS.complexInput}: not present at the pin on our compile routes; z² + a of undeclared names throws on a complex input, not a wrong value`, () => {
        const ce = engine();
        const compiled = js(["Add", ["Square", "z"], "a"], ce);
        expect(() => compiled.run({ z: { re: 0, im: 2 }, a: 1 } as never)).toThrow(/complex/);
      });

      test(`${CE_0187_DEFECTS.absRange}: not present at the pin on our compile routes; Abs keeps its range through a declared range`, () => {
        const ce = engine({ x: "real<-5..3>" });
        expect(ce.box(["Abs", ["Subtract", "x", 1]] as never).type.toString()).toBe("real<0..6>");
        expect(ce.box(["Add", ["Abs", "x"], -6] as never).type.toString()).toBe("real<-6..-1>");
      });
    });
  },
);

// The declines hold whatever the pin does, so these run on every version.
describe("the declines", () => {
  const defective = [["Power", ["Square", "_x"], "_k"]];

  test.each(defective)("%j is left to the interpreter, and the reason names its defect", (...json) => {
    expect(ce0187Decline(json as never)).toMatch(/^ce-0187:[a-z-]+: /);
  });

  test("compileTyped declines it, and compiles the same expression without the shape", () => {
    const ce = new ComputeEngine();
    expect(compileTyped(ce, defective[0], { _x: "integer", _k: "real" })).toBeUndefined();
    expect(compileTyped(ce, ["Multiply", 2, ["Add", "_x", 1]], { _x: "integer" })?.run({ _x: 1 })).toBe(4);
  });

  test("compileExpression declines it", () => {
    const ce = new ComputeEngine();
    ce.declare("x", "real");
    ce.declare("k", "real");
    expect(compileExpression(ce.box(["Power", ["Square", "x"], "k"] as never))).toBeUndefined();
    expect(compileExpression(ce.box(["Add", "x", 1] as never))?.({ x: 1 })).toBe(2);
  });

  test("the shapes the pin fixed are left to the compiler", () => {
    for (const json of [
      ["Multiply", 2, ["If", ["Less", 2, 3], ["Add", "_x", 1], 0]],
      ["Subtract", 1, ["Power", ["Sqrt", ["Add", ["Square", "_x"], 1]], 2]],
      ["Function", ["Multiply", 2, ["Fract", "y"]], "y"],
      ["Divide", 2, ["Csch", "_x"]],
      ["Function", ["LerchPhi", 0.3, "t", 2], "t"],
    ])
      expect(ce0187Decline(json as never), JSON.stringify(json)).toBeUndefined();
  });
});
