import { describe, expect, it } from "vite-plus/test";
import { bothDecline, ourShape, theirRefusal } from "../src/refusal.ts";

// Each case is a stored row: its call, our pinned value, and the other system's recorded answer.
describe("refusal", () => {
  it("classifies Sage's errors by class and text", () => {
    expect(theirRefusal("sage", "ZeroDivisionError: inverse of Mod(2, 4) does not exist")).toBe("decline");
    expect(theirRefusal("sage", "ValueError: psi_eval(): simple pole")).toBe("decline");
    expect(theirRefusal("sage", "ValueError: Hurwitz zeta complex infinity")).toBe("decline");
    expect(theirRefusal("sage", "RuntimeError: sin_eval(): sin(infinity) encountered")).toBe("decline");
    expect(theirRefusal("sage", "ValueError: min() iterable argument is empty")).toBe("decline");
    expect(theirRefusal("sage", "TypeError: 'sage.symbolic.expression.Expression' object is not iterable")).toBe(
      "ill-formed",
    );
    expect(theirRefusal("sage", "TypeError: unable to convert n to an integer")).toBe("ill-formed");
    expect(theirRefusal("sage", "TimeoutError: over 60 s")).toBe("resource");
    expect(theirRefusal("sage", "kernel died before answering")).toBe("resource");
    expect(theirRefusal("sage", "SomethingNewError: weird")).toBe("unknown");
  });

  it("a TypeError never declines, even when its text mentions a pole", () => {
    expect(theirRefusal("sage", "TypeError: pole in the emitted program")).toBe("ill-formed");
  });

  it("reads Wolfram's own undefined forms", () => {
    for (const form of ["Indeterminate", "Undefined"]) expect(theirRefusal("wolfram", form)).toBe("decline");
    // A complex infinity is a value: the point is a pole.
    expect(theirRefusal("wolfram", "ComplexInfinity")).toBe("unknown");
    expect(theirRefusal("wolfram", "DirectedInfinity[]")).toBe("unknown");
    expect(theirRefusal("wolfram", "Mean[{}]")).toBe("unknown");
    expect(theirRefusal("wolfram", "$Aborted")).toBe("unknown");
  });

  it("reads our value by its shape", () => {
    expect(ourShape("NaN", undefined)).toBe("undefined");
    expect(ourShape("ComplexInfinity", ["Divide", 1, 0])).toBe("undefined");
    expect(ourShape(["Error", "'missing'"], ["Min"])).toBe("error");
    expect(ourShape(["PowerMod", 2, -1, 4], ["PowerMod", 2, -1, 4])).toBe("unevaluated");
    expect(ourShape(["Round", "x"], ["Round", "x"])).toBe("unevaluated");
    // A rewrite that changes the call's arity is an answer.
    expect(ourShape(["Zeta", 3], ["Zeta", 3, 0])).toBe("value");
    expect(ourShape(5, ["Add", 2, 3])).toBe("value");
    expect(ourShape(false, ["Equal", 1, 2])).toBe("value");
  });

  it("both decline agrees (Sage raises a pole, ours answers ComplexInfinity)", () => {
    expect(bothDecline("sage", "ComplexInfinity", ["Beta", -1, 2], "ValueError: beta_eval(): simple pole")).toBe(true);
    expect(
      bothDecline(
        "sage",
        ["PowerMod", 2, -1, 4],
        ["PowerMod", 2, -1, 4],
        "ZeroDivisionError: inverse of Mod(2, 4) does not exist",
      ),
    ).toBe(true);
    expect(bothDecline("wolfram", ["Quotient", 0, 0], ["Quotient", 0, 0], "Indeterminate")).toBe(true);
  });

  it("ours answers a value and Sage raises: not a shared refusal", () => {
    expect(bothDecline("sage", false, ["Equal", ["Digamma", -1], 3], "ValueError: psi_eval(): simple pole")).toBe(
      false,
    );
    expect(bothDecline("sage", 7, ["Mod", 7, 9], "ZeroDivisionError: Integer modulo by zero")).toBe(false);
  });

  it("ours declines and Sage raises a TypeError: stays an error", () => {
    expect(
      bothDecline(
        "sage",
        ["Round", "x"],
        ["Round", "x"],
        "TypeError: type UnsignedInfinity doesn't define __round__ method",
      ),
    ).toBe(false);
    expect(bothDecline("sage", "NaN", ["Min"], "TimeoutError: over 60 s")).toBe(false);
  });

  it("ours declines and the other system answers a value: unchanged", () => {
    expect(bothDecline("wolfram", ["Mean", ["List"]], ["Mean", ["List"]], "5/2")).toBe(false);
    expect(bothDecline("wolfram", "NaN", ["Mean", ["List"]], "Mean[{}]")).toBe(false);
  });

  it("Wolfram's ComplexInfinity is a value: against ours unevaluated, NaN or an Error it stays a disagreement", () => {
    expect(bothDecline("wolfram", ["Quotient", 3, 0], ["Quotient", 3, 0], "ComplexInfinity")).toBe(false);
    expect(bothDecline("wolfram", "NaN", ["Cot", 0], "ComplexInfinity")).toBe(false);
    expect(bothDecline("wolfram", ["Error", "'x'"], ["Cot", 0], "ComplexInfinity")).toBe(false);
    expect(bothDecline("wolfram", ["Error", "'x'"], ["Cot", 0], "Indeterminate")).toBe(true);
  });
});
