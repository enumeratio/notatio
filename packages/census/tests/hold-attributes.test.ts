// `Attributes` reports HoldFirst for a head that is not lazy and holds only its first operand, and HoldRest for one
// that holds all but the first, reading the operand roles of its definition. Every other head keeps what it had
// (a lazy head is HoldAll).
import { SYMBOLS } from "@notatio/manifest";
import { expect, test } from "vite-plus/test";
import { fullEngine } from "../src/engine.ts";
import { FULL_ENGINE_TIMEOUT } from "./timeouts.ts";

const HOLD_FIRST = [
  "AlgebraicIntegerQ",
  "AlgebraicNumberNorm",
  "AlgebraicNumberTrace",
  "IsAlgebraicInteger",
  "Iterate",
  "NumberFieldDiscriminant",
  "NumberFieldIntegralBasis",
  "NumberFieldSignature",
  "Repeat",
];

// Heads whose roles mix at the probed arity (`held, held, value`; `held, clause, value`) read as neither.
const MIXED = ["MinimalPolynomial", "PolynomialRoot"];

test(
  "the heads Attributes reports as HoldFirst or HoldRest",
  () => {
    const ce = fullEngine();
    const attributesOf = (name: string): string[] => {
      const result = ce.box(["Attributes", name] as never).evaluate().json as unknown as unknown[];
      return result.slice(1) as string[];
    };
    const holdFirst: string[] = [];
    const holdRest: string[] = [];
    for (const name of Object.keys(SYMBOLS)) {
      const attributes = attributesOf(name);
      if (attributes.includes("HoldFirst")) holdFirst.push(name);
      if (attributes.includes("HoldRest")) holdRest.push(name);
    }
    expect(holdFirst.toSorted()).toEqual(HOLD_FIRST);
    expect(holdRest).toEqual([]);
    for (const name of MIXED) expect(attributesOf(name)).not.toContain("HoldFirst");
    expect(attributesOf("If")).toContain("HoldAll");
    expect(attributesOf("If")).not.toContain("HoldRest");
  },
  FULL_ENGINE_TIMEOUT,
);
