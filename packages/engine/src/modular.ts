// `Mod(f(args), m)` computed modulo m, without ever building f(args).
//
// compute-engine reads an operator's `evaluateMod` handler (0.204.4): `Mod(x, m)` for an exact integer
// `m >= 2` asks the operator of `x` for the residue before `x` is evaluated, `PowerMod` asks it for its base,
// and `Add`, `Multiply`, `Negate`, `Subtract` and `Power` (an exact positive integer exponent) answer through
// `context.mod`, so `Mod(2·F(n) + 1, p)` stays modular throughout. A rational operand, a float, `.N()`, a modulus
// below 2 and a non-integer modulus keep their values (`Mod(1/3, 7)` is 1/3, not the inverse 5).
//
// A kernel is `(args, m) => residue | undefined` over exactly-evaluated integer arguments and a modulus `>= 2`;
// `undefined` declines to the ordinary evaluation. It is attached to the head as an extension (`extendHead`),
// which keeps every other field of the definition, and a later `wrapOperator` on the head keeps it too.
import type { Engine, Expr } from "./facade.ts";
import { extendHead } from "./extend.ts";
import { bigIntegerAt } from "./index.ts";

/** A residue of `head(...args)` modulo `modulus` (>= 2), in [0, modulus); `undefined` declines. */
export type ModularKernel = (args: readonly bigint[], modulus: bigint) => bigint | undefined;

/** The number of integer arguments a kernel takes, or "variadic" for any number of them. */
export type ModularArity = number | "variadic";

/**
 * Let `Mod(head(a₁, …, aₙ), m)` compute modulo `m` through `kernel`, for `arity` integer
 * arguments (any number of them for "variadic"). Declines (so the ordinary evaluation runs) for a non-integer
 * argument, a kernel that answers `undefined`, and a call of another arity.
 */
export function registerModularKernel(ce: Engine, head: string, kernel: ModularKernel, arity: ModularArity = 1): void {
  extendHead(ce, head, {
    evaluateMod: (ops: readonly Expr[], modulus: bigint) => {
      if (arity !== "variadic" && ops.length !== arity) return undefined;
      const args: bigint[] = [];
      for (const op of ops) {
        const value = bigIntegerAt(op.evaluate());
        if (value === undefined) return undefined;
        args.push(value);
      }
      return kernel(args, modulus);
    },
  });
}
