// A name prints bare exactly when the parser reads that text back as the same symbol: Greek letters bare,
// names Epsil reads as something else (`π` is `Pi`, `∞` is infinity) and names that are not identifiers
// (`a b`) in backticks, which read back as the very symbol. A plain string literal stays a string.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { epsil } from "../src/mathjson.ts";

const symbolIn = (text: string): unknown => {
  const { json } = parseExpression(text);
  const call = (json as { fn?: unknown[] }).fn;
  return (call?.[1] as { sym?: string; str?: string; num?: string } | undefined) ?? undefined;
};

test.each(["x", "θ", "φ", "α", "Γ", "ξ2", "é"])("%s prints bare and reads back as itself", (name) => {
  const text = epsil(["Sin", name] as never);
  expect(text).not.toMatch(/["`]/);
  expect(symbolIn(text)).toMatchObject({ sym: name });
});

test.each(["π", "∞", "ℝ", "θ 2"])(
  "%s, which a bare name would read as something else, is backticked and reads back as itself",
  (name) => {
    const text = epsil(["Sin", name] as never);
    expect(text).toBe(`sin(\`${name}\`)`);
    expect(symbolIn(text)).toMatchObject({ sym: name });
  },
);

test("a name inside a call, a list and a symbol node prints the same way", () => {
  expect(epsil(["Add", ["Cos", "θ"], { sym: "φ" }, "π"] as never)).toBe("cos(θ) + φ + `π`");
  expect(epsil(["Tuple", "θ", 0, 1] as never)).toBe("(θ, 0, 1)");
});

test("a string literal stays a string", () => {
  expect(epsil(["Sin", "'θ'"] as never)).toBe('sin("θ")');
  expect(symbolIn(epsil(["Sin", "'θ'"] as never))).toMatchObject({ str: "θ" });
});
