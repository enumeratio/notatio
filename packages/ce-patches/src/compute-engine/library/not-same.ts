import { isSymbol, type Expression, type ComputeEngine } from "@cortex-js/compute-engine";
import type { LibraryRecord } from "../../patch.ts";

// NotSame(a, b, ...): True when no two operands are identical (Wolfram's UnsameQ), so
// NotSame(a, b) is Not(Same(a, b)). Every pair is compared, where Same compares adjacent
// operands. Each pair goes through whichever Same the engine has, so both compare alike.
export function notSameLibrary(ce: ComputeEngine): LibraryRecord {
  return {
    NotSame: {
      signature: "(any, any*) -> boolean",
      evaluate: (ops: readonly Expression[]): Expression | undefined => {
        let undecided = false;
        for (let i = 0; i < ops.length; i++) {
          for (let j = i + 1; j < ops.length; j++) {
            const same = ce.function("Same", [ops[i]!, ops[j]!]).evaluate();
            if (isSymbol(same, "True")) return ce.False;
            if (!isSymbol(same, "False")) undecided = true;
          }
        }
        return undecided ? undefined : ce.True;
      },
    },
  };
}
