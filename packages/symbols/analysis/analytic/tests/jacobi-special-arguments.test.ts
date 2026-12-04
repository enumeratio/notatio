import { createEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// The Jacobi functions on the lattice a K(m) + b i K(1 - m): every head against the numeric kernel
// (which does not see EllipticK), and the poles.

const ce = createEngine(declareAnalytic);

const HEADS = ["SN", "CN", "DN", "CD", "CS", "DC", "DS", "NC", "ND", "NS", "SC", "SD"].map((x) => `Jacobi${x}`);
const K = ["EllipticK", "m"];
const KPrime = ["EllipticK", ["Subtract", 1, "m"]];

const lattice = (halves: number, imaginary: number) => {
  const terms: unknown[] = [];
  if (halves !== 0) terms.push(["Multiply", ["Rational", halves, 2], K]);
  if (imaginary !== 0) terms.push(["Multiply", ["Complex", 0, imaginary], KPrime]);
  return terms.length === 1 ? terms[0] : ["Add", ...terms];
};

test("every head at K/2 steps and iK' steps agrees with the numeric kernel, poles are ComplexInfinity", () => {
  for (const m of [0.2, 0.8, 1.7, -0.6]) {
    for (const [halves, imaginary] of [
      [1, 0],
      [2, 0],
      [3, 0],
      [5, 0],
      [-1, 0],
      [0, 1],
      [1, 1],
      [2, 1],
      [0, 2],
      [2, 2],
      [3, 3],
    ]) {
      const u = lattice(halves!, imaginary!);
      const point = ce
        .box(u as never)
        .subs({ m: ce.number(m) })
        .N();
      for (const head of HEADS) {
        const exact = ce.box([head, u, "m"] as never).evaluate();
        const where = `${head} ${halves}/2 K + ${imaginary} iK' at m=${m}`;
        expect(exact.operator, where).not.toBe(head);
        const numeric = ce.box([head, ["Complex", point.re, point.im], m] as never).N();
        if (exact.json === "ComplexInfinity") {
          expect(Math.hypot(numeric.re, numeric.im), where).toBeGreaterThan(1e12);
          continue;
        }
        const value = exact.subs({ m: ce.number(m) }).N();
        expect(Math.hypot(value.re - numeric.re, value.im - numeric.im), where).toBeLessThan(
          1e-7 * (1 + Math.hypot(numeric.re, numeric.im)),
        );
      }
    }
  }
});

test("the half quarter period and the poles, symbolic m", () => {
  const evaluate = (head: string, u: unknown) => ce.box([head, u, "m"] as never).evaluate().json;
  expect(evaluate("JacobiDN", lattice(1, 0))).toEqual(["Sqrt", ["Sqrt", ["Add", ["Negate", "m"], 1]]]);
  expect(evaluate("JacobiNC", lattice(0, 1))).toBe(0);
  for (const u of [lattice(2, 0), lattice(6, 0), lattice(2, 2)])
    expect(evaluate("JacobiNC", u)).toBe("ComplexInfinity");
  expect(evaluate("JacobiSN", lattice(0, 1))).toBe("ComplexInfinity");
});

test("JacobiZN is 0 at K, (1 - k')/2 at K/2, and odd about K", () => {
  for (const m of [0.2, 0.5, 0.8]) {
    for (const halves of [0, 1, 2, 3, 4, 5, -1]) {
      const u = halves === 0 ? 0 : lattice(halves, 0);
      const exact = ce
        .box(["JacobiZN", u, "m"] as never)
        .evaluate()
        .subs({ m: ce.number(m) })
        .N();
      const uNumeric = ce
        .box(u as never)
        .subs({ m: ce.number(m) })
        .N().re;
      expect(exact.re, `${halves} at ${m}`).toBeCloseTo(ce.box(["JacobiZN", uNumeric, m] as never).N().re, 9);
    }
  }
  expect(ce.box(["JacobiZN", lattice(2, 0), "m"] as never).evaluate().json).toBe(0);
});
