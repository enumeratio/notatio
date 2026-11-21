import { ComputeEngine } from "@cortex-js/compute-engine";
import { afterEach, expect, test } from "vite-plus/test";

// F(φ|m) and E(φ|m) where an operand sits below the double's range: compute-engine's own handlers read the exact
// value. An m of 1e-400 is not 0, and a φ of 1e-400 is not 0 either: F(φ|m) = E(φ|m) = φ(1 + O(mφ²)) is 1e-400.
// Values: mpmath 1.3.0, ellipf(mpf('1e-400'), mpf('0.5')) and ellipe(mpf('1e-400'), mpf('0.5')) at 100 digits, both
// 1.000…e-400 to over 700 digits; ellipf(0.5, mpf('1e-400')) and ellipe(0.5, mpf('1e-400')) are 0.5 to over 300 digits.

const ce = new ComputeEngine();
afterEach(() => {
  ce.precision = "machine";
});

const tiny = { num: "1e-400" };

test("a φ of 1e-400 is its own value, not 0", () => {
  for (const head of ["EllipticF", "EllipticE"]) {
    for (const digits of [30, 50]) {
      ce.precision = digits;
      const answer = ce.box([head, tiny, ["Rational", 1, 2]] as never).N();
      expect(answer.toString(), `${head} at ${digits} digits`).toBe("1e-400");
    }
  }
});

test("an m of 1e-400 is read as itself: the value is φ to its digits, at 30 and 400", () => {
  for (const head of ["EllipticF", "EllipticE"]) {
    // The first correction is about 2e-402, below the last digit at 400.
    for (const digits of [30, 400]) {
      ce.precision = digits;
      expect(
        ce
          .box([head, 0.5, tiny] as never)
          .N()
          .toString(),
        `${head} at ${digits} digits`,
      ).toBe("0.5");
    }
  }
});

test("an exact m = 0 is φ at any digits", () => {
  ce.precision = 400;
  expect(
    ce
      .box(["EllipticF", 0.5, 0] as never)
      .N()
      .toString(),
  ).toBe("0.5");
});
