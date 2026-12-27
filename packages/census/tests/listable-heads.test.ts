// A head Wolfram marks Listable maps over a list at every parameter (compute-engine 0.209 maps
// only a parameter declared `broadcastable<T>`), so each one of ours threads a list instead of
// answering an `incompatible-type` error.
import { expect, test } from "vite-plus/test";
import { fullEngine } from "../src/engine.ts";
import { FULL_ENGINE_TIMEOUT } from "./timeouts.ts";

const x = 0.5;
// One valid sample argument per parameter.
const LISTABLE: Record<string, readonly unknown[]> = {
  CarlsonRF: [x, x, x],
  CarlsonRC: [x, x],
  CarlsonRD: [x, x, x],
  CarlsonRJ: [x, x, x, x],
  CarlsonRG: [x, x, x],
  KleinInvariantJ: [{ num: "0.5" }],
  HypergeometricU: [x, x, x],
  Hypergeometric0F1: [x, x],
  Hypergeometric0F1Regularized: [x, x],
  Hypergeometric1F1Regularized: [x, x, x],
  Hypergeometric2F1Regularized: [x, x, x, x],
  InverseGammaRegularized: [x, x],
  InverseBetaRegularized: [x, x, x],
  NorlundB: [2, x],
  PrimeZetaP: [2],
  ExpIntegralE: [x, x],
  Gudermannian: [x],
  QPochhammer: [x, x, 3],
  QFactorial: [x, x],
  QBinomial: [x, x, x],
  RiemannSiegelTheta: [x],
  RiemannSiegelZ: [x],
  JacobiSN: [x, x],
  JacobiCN: [x, x],
  JacobiDN: [x, x],
  JacobiSC: [x, x],
  EllipticTheta: [3, x, x],
  EllipticThetaPrime: [3, x, x],
  HeavisideTheta: [x],
  Ramp: [x],
  DiracDelta: [x],
  Surd: [8, 3],
  FactorialPower: [5, 2],
  PascalBinomial: [4, 2],
  StringLength: [{ str: "ab" }],
  AlgebraicIntegerQ: [["Sqrt", 2]],
};

test("a Listable head threads a list at each parameter", { timeout: FULL_ENGINE_TIMEOUT }, () => {
  const ce = fullEngine();
  const failures: string[] = [];
  for (const [head, args] of Object.entries(LISTABLE)) {
    for (let at = 0; at < args.length; at++) {
      const operands = args.map((arg, i) => (i === at ? ["List", arg, arg] : arg));
      const result = ce.box([head, ...operands] as never).evaluate();
      const json = result.json;
      const threaded = Array.isArray(json) && json[0] === "List" && json.length === 3;
      if (!threaded || JSON.stringify(json).includes('"Error"')) {
        failures.push(`${head} at ${at}: ${JSON.stringify(result.json).slice(0, 120)}`);
      }
    }
  }
  expect(failures).toEqual([]);
});
