// unstable: a bare engine to declare the analytic library against
import { ComputeEngine } from "@notatio/engine/unstable";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// The moment and modulation theorems, the Lorentzian pair, the multivariate Fourier transform and the
// inverse Fourier transform (see transforms.ts). Each answer is checked at a numeric point against the
// defining integral, evaluated here by Simpson's rule on a window the integrand has decayed out of:
//   Laplace  L{f}(s) = ∫_0^∞ f(t) e^{-st} dt
//   Fourier  F{f}(w) = (2π)^{-1/2} ∫ f(t) e^{iwt} dt     (Wolfram's FourierParameters {0, 1}, DLMF 1.14)
//   inverse  F^{-1}{F}(t) = (2π)^{-1/2} ∫ F(w) e^{-iwt} dw
// so a pinned form is held to the integral, not to how it is spelled.

const ce = new ComputeEngine();
declareAnalytic(ce);

type C = [number, number];
const STEPS = 40000;

/** Simpson's rule of the complex `g` on [lo, hi]. */
function simpson(g: (x: number) => C, lo: number, hi: number): C {
  const h = (hi - lo) / STEPS;
  let re = 0;
  let im = 0;
  for (let i = 0; i <= STEPS; i++) {
    const weight = i === 0 || i === STEPS ? 1 : i % 2 === 1 ? 4 : 2;
    const [a, b] = g(lo + i * h);
    re += weight * a;
    im += weight * b;
  }
  return [(re * h) / 3, (im * h) / 3];
}

const evalAt = (mj: unknown, point: Record<string, number>): C => {
  const v = ce
    .box(mj as never)
    .evaluate()
    .subs(point as never)
    .N();
  return [v.re, v.im];
};

const near = (actual: C, expected: C, digits = 7) => {
  expect(actual[0]).toBeCloseTo(expected[0], digits);
  expect(actual[1]).toBeCloseTo(expected[1], digits);
};

const held = (mj: unknown, head: string) => expect(ce.box(mj as never).evaluate().operator).toBe(head);

const exp = (x: unknown) => ["Exp", x];
const F = (f: unknown) => ["FourierTransform", f, "t", "w"];
const IF = (G: unknown) => ["InverseFourierTransform", G, "w", "t"];
const L = (f: unknown) => ["LaplaceTransform", f, "t", "s"];

/** The Fourier integral of a real `f` at `w`, kernel e^{iwt}, over [-span, span]. */
const fourierIntegral = (f: (t: number) => number, w: number, span = 40): C => {
  const [re, im] = simpson((t) => [f(t) * Math.cos(w * t), f(t) * Math.sin(w * t)], -span, span);
  const k = 1 / Math.sqrt(2 * Math.PI);
  return [re * k, im * k];
};

/** The inverse Fourier integral of a real `G` at `t`, kernel e^{-iwt}. */
const inverseIntegral = (G: (w: number) => number, t: number, span = 40): C => {
  const [re, im] = simpson((w) => [G(w) * Math.cos(w * t), -G(w) * Math.sin(w * t)], -span, span);
  const k = 1 / Math.sqrt(2 * Math.PI);
  return [re * k, im * k];
};

const laplaceIntegral = (f: (t: number) => number, s: number, span = 60): C =>
  simpson((t) => [f(t) * Math.exp(-s * t), 0], 0, span);

test("Laplace: a factor t^n differentiates the transform of the rest", () => {
  near(
    evalAt(L(["Multiply", ["Power", "t", 2], ["Sin", "t"]]), { s: 2 }),
    laplaceIntegral((t) => t * t * Math.sin(t), 2),
  );
  near(
    evalAt(L(["Multiply", ["Power", "t", 3], ["Cos", ["Multiply", 2, "t"]]]), { s: 3 }),
    laplaceIntegral((t) => t ** 3 * Math.cos(2 * t), 3),
  );
  near(
    evalAt(L(["Multiply", "t", ["Sinh", "t"]]), { s: 3 }),
    laplaceIntegral((t) => t * Math.sinh(t), 3),
  );
});

test("Laplace: a sum under a constant divisor transforms by linearity", () => {
  const a = 1;
  const b = 2;
  const f = [
    "Divide",
    [
      "Subtract",
      ["Multiply", "b", ["Sinh", ["Multiply", "a", "t"]]],
      ["Multiply", "a", ["Sinh", ["Multiply", "b", "t"]]],
    ],
    ["Subtract", ["Square", "a"], ["Square", "b"]],
  ];
  near(
    evalAt(L(f), { s: 4, a, b }),
    laplaceIntegral((t) => (b * Math.sinh(a * t) - a * Math.sinh(b * t)) / (a * a - b * b), 4, 40),
    6,
  );
});

test("Laplace: the moment theorem declines past its cap and for a symbolic order", () => {
  held(L(["Multiply", ["Power", "t", 9], ["Sin", "t"]]), "LaplaceTransform");
  held(L(["Multiply", ["Power", "t", "n"], ["Sin", "t"]]), "LaplaceTransform");
});

test("Fourier: the moment theorem differentiates the transform of the rest", () => {
  const gauss = (t: number) => Math.exp(-t * t);
  near(
    evalAt(F(["Multiply", "t", exp(["Negate", ["Square", "t"]])]), { w: 0.9 }),
    fourierIntegral((t) => t * gauss(t), 0.9),
  );
  near(
    evalAt(F(["Multiply", ["Power", "t", 3], exp(["Negate", ["Square", "t"]])]), { w: 1.3 }),
    fourierIntegral((t) => t ** 3 * gauss(t), 1.3),
  );
  near(
    evalAt(F(["Multiply", ["Power", "t", 2], exp(["Negate", ["Multiply", 3, ["Square", "t"]]])]), { w: 0.7 }),
    fourierIntegral((t) => t * t * Math.exp(-3 * t * t), 0.7),
  );
});

test("Fourier: the Lorentzian 1/(t² + c) and its moments", () => {
  near(
    evalAt(F(["Divide", 1, ["Add", ["Square", "t"], 4]]), { w: 0.6 }),
    fourierIntegral((t) => 1 / (t * t + 4), 0.6, 4000),
    3,
  );
  // closed form: √(π/2) e^{-2|w|} / 2
  near(
    evalAt(F(["Divide", 1, ["Add", ["Square", "t"], 4]]), { w: 0.6 }),
    [(Math.sqrt(Math.PI / 2) * Math.exp(-1.2)) / 2, 0],
    12,
  );
  // t/(t² + 1): odd, so purely imaginary
  near(
    evalAt(F(["Divide", "t", ["Add", ["Square", "t"], 1]]), { w: 0.8 }),
    [0, Math.sqrt(Math.PI / 2) * Math.exp(-0.8)],
    12,
  );
  // an unknown sign of c declines
  held(F(["Divide", 1, ["Add", ["Square", "t"], "c"]]), "FourierTransform");
});

test("Fourier: modulation by cos(at) and sin(at) shifts the transform", () => {
  const gauss = (t: number) => Math.exp(-t * t);
  near(
    evalAt(F(["Multiply", ["Cos", "t"], exp(["Negate", ["Square", "t"]])]), { w: 0.5 }),
    fourierIntegral((t) => Math.cos(t) * gauss(t), 0.5),
  );
  near(
    evalAt(F(["Multiply", ["Sin", ["Multiply", 2, "t"]], exp(["Negate", ["Square", "t"]])]), { w: 0.5 }),
    fourierIntegral((t) => Math.sin(2 * t) * gauss(t), 0.5),
  );
});

test("Fourier: multivariate transform of a separable function", () => {
  const f = [
    "Multiply",
    ["Power", ["Multiply", "x", "y"], 3],
    exp(["Add", ["Negate", ["Square", "x"]], ["Negate", ["Square", "y"]]]),
  ];
  const v = evalAt(["FourierTransform", f, ["List", "x", "y"], ["List", "u", "v"]], { u: 0.4, v: 1.1 });
  const one = (w: number) => fourierIntegral((t) => t ** 3 * Math.exp(-t * t), w);
  const [a, b] = [one(0.4), one(1.1)];
  near(v, [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]);
});

test("InverseFourierTransform: rational and Gaussian images equal the defining integral", () => {
  near(
    evalAt(IF(["Divide", 1, ["Add", ["Square", "w"], 1]]), { t: 0.7 }),
    inverseIntegral((w) => 1 / (w * w + 1), 0.7, 4000),
    3,
  );
  near(
    evalAt(IF(["Divide", "w", ["Add", ["Square", "w"], 1]]), { t: 0.7 }),
    [0, Math.sqrt(Math.PI / 2) * -Math.exp(-0.7)],
    12,
  );
  near(
    evalAt(IF(["Divide", "w", ["Add", ["Square", "w"], 1]]), { t: -0.7 }),
    [0, Math.sqrt(Math.PI / 2) * Math.exp(-0.7)],
    12,
  );
  near(
    evalAt(IF(exp(["Negate", ["Square", "w"]])), { t: 0.7 }),
    inverseIntegral((w) => Math.exp(-w * w), 0.7),
  );
  near(
    evalAt(IF(["Multiply", ["Power", "w", 3], exp(["Negate", ["Square", "w"]])]), { t: 0.9 }),
    inverseIntegral((w) => w ** 3 * Math.exp(-w * w), 0.9),
  );
});

test("InverseFourierTransform: the multivariate rational image of a sum of separable terms", () => {
  const num = ["Add", ["Negate", ["Multiply", "u", "v"]], "u", "v"];
  const G = ["Divide", num, ["Multiply", ["Add", ["Square", "u"], 1], ["Add", ["Square", "v"], 1]]];
  const [ex, ey] = [0.5, 0.8];
  const got = evalAt(["InverseFourierTransform", G, ["List", "u", "v"], ["List", "x", "y"]], { x: ex, y: ey });
  // closed one-variable images: 1/(1+w²) -> √(π/2) e^{-|t|}, w/(1+w²) -> -i √(π/2) sgn(t) e^{-|t|}
  const r = Math.sqrt(Math.PI / 2);
  const lor = (t: number): C => [r * Math.exp(-Math.abs(t)), 0];
  const odd = (t: number): C => [0, -r * Math.sign(t) * Math.exp(-Math.abs(t))];
  const prod = (p: C, q: C): C => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
  // u/(1+u²)·1/(1+v²) + 1/(1+u²)·v/(1+v²) - u/(1+u²)·v/(1+v²)
  const t1 = prod(odd(ex), lor(ey));
  const t2 = prod(lor(ex), odd(ey));
  const t3 = prod(odd(ex), odd(ey));
  near(got, [t1[0] + t2[0] - t3[0], t1[1] + t2[1] - t3[1]], 12);
  // the closed odd image against its defining integral (a slowly decaying tail: two digits)
  near(
    evalAt(IF(["Divide", "w", ["Add", ["Square", "w"], 1]]), { t: ex }),
    inverseIntegral((w) => w / (w * w + 1), ex, 4000),
    2,
  );
});

test("Fourier round trip: the inverse of the transform gives back the function", () => {
  const cases: [unknown, (t: number) => number][] = [
    [exp(["Negate", ["Square", "t"]]), (t) => Math.exp(-t * t)],
    [["Multiply", "t", exp(["Negate", ["Square", "t"]])], (t) => t * Math.exp(-t * t)],
    [
      ["Multiply", ["Power", "t", 2], exp(["Negate", ["Multiply", 3, ["Square", "t"]]])],
      (t) => t * t * Math.exp(-3 * t * t),
    ],
    [["Divide", 1, ["Add", ["Square", "t"], 1]], (t) => 1 / (t * t + 1)],
  ];
  for (const [f, g] of cases) {
    const image = ce.box(F(f) as never).evaluate();
    expect(image.operator).not.toBe("FourierTransform");
    const back = ce.box(["InverseFourierTransform", image.json, "w", "t"] as never).evaluate();
    expect(back.operator).not.toBe("InverseFourierTransform");
    for (const t of [0.3, -1.1]) near(evalAt(back.json, { t }), [g(t), 0], 10);
  }
});

test("Fourier: declines where the parameter's sign decides convergence", () => {
  held(F(["Multiply", "t", exp(["Negate", ["Multiply", "a", ["Square", "t"]]])]), "FourierTransform");
  held(F(["Multiply", ["Power", "t", 9], exp(["Negate", ["Square", "t"]])]), "FourierTransform");
  held(IF(["Divide", 1, ["Add", ["Square", "w"], "c"]]), "InverseFourierTransform");
});
