// Ask the other systems which of our heads they already have.
//
// The Wolfram column in the provenance data used to be read off the transpiler's `HEADS`
// map, and that was misleading: `HEADS` lists RENAMES only. `HurwitzZeta`, `LerchPhi` and
// `PowerModList` are absent from it not because Wolfram lacks them but because the name is
// already right and `toWolfram` passes it through. Reading absence as "no equivalent" got
// the answer backwards on exactly the heads we most want to upstream.
//
// So ask the systems instead of guessing from our own tables:
//
//   Wolfram   `Names["System`" <> name]` — is it a built-in symbol?
//   SymPy     does the module expose a callable of that name, or its snake_case form?
//   mpmath    the same, over the arbitrary-precision numerics we already validate against.
//
// This one DOES need external kernels, so it is never part of `vp test`. It refreshes the
// committed snapshot `src/coverage-data.ts`, which collect-provenance.ts folds into the built
// provenance data.
//
//   vp node packages/reference/scripts/collect-coverage.ts
//
// On numpy and Sage, since the question keeps coming up: numpy is a compile TARGET for
// numeric evaluation, not an oracle — it has no zeta at all, and `scipy.special.zeta` is
// the Hurwitz function restricted to real s > 1. Sage bundles mpmath and SymPy, so a Sage lane would subsume both,
// at the cost of a much heavier dependency for no extra coverage. We call mpmath directly.

import { writeFormatted } from "@notatio/entry/node";
import { readFromWolfram } from "@notatio/oracle";
import { runKernel } from "@notatio/utils/bounded";
import { referenceEntries } from "../src/node.ts";

const names = referenceEntries().map((entry) => entry.name);

/** Which names Wolfram knows as built-in System` symbols. */
async function askWolfram(heads: readonly string[]): Promise<Set<string>> {
  // A Wolfram list is {a, b, …} — a JSON array would parse as Part and quietly return one
  // match instead of the real answer, which is exactly what it did the first time.
  const list = `{${heads.map((head) => `"${head}"`).join(", ")}}`;
  const code = `Print["heads=", StringRiffle[Select[${list}, Length[Names["System\`" <> #]] > 0 &], ","]]`;
  // No answer throws: an empty column would overwrite the snapshot with a hole.
  const out = await readFromWolfram(code, /^heads=/m, { timeoutMs: 120_000 });
  return new Set(/^heads=(.*)$/m.exec(out)![1]!.trim().split(",").filter(Boolean));
}

/** Which names SymPy and mpmath expose, under our spelling or its snake_case form. */
async function askPython(heads: readonly string[]): Promise<{ sympy: Set<string>; mpmath: Set<string> }> {
  const program = `
import json, sys
names = json.loads(sys.stdin.read())
out = {}
for module in ("sympy", "mpmath"):
    m = __import__(module)
    found = []
    for name in names:
        snake = "".join("_" + c.lower() if c.isupper() and i else c.lower()
                        for i, c in enumerate(name))
        for candidate in (name, name[0].lower() + name[1:], snake, name.lower()):
            if callable(getattr(m, candidate, None)):
                found.append(name)
                break
    out[module] = found
print(json.dumps(out))
`;
  const out = await runKernel("python3", ["-c", program], { input: JSON.stringify(heads), timeoutMs: 120_000 });
  const parsed = JSON.parse(out) as { sympy: string[]; mpmath: string[] };
  return { sympy: new Set(parsed.sympy), mpmath: new Set(parsed.mpmath) };
}

const wolfram = await askWolfram(names);
const { sympy, mpmath } = await askPython(names);

// The kernels answer by NAME, so a head that merely shares a spelling reads as covered. These
// share one but mean something else: Wolfram's Area/Perimeter take a region and Depth an
// expression, ours are FindStat statistics on Dyck paths, partitions and permutations.
for (const head of ["Area", "Depth", "Perimeter"]) wolfram.delete(head);

const found = { wolfram, sympy, mpmath };
const coverage: Record<string, string[]> = {};
for (const name of names.toSorted()) {
  const systems = Object.entries(found)
    .filter(([, has]) => has.has(name))
    .map(([system]) => system);
  if (systems.length > 0) coverage[name] = systems;
}
await writeFormatted(
  new URL("../src/coverage-data.ts", import.meta.url),
  `// External snapshot, committed: which other systems expose a function of each head's name,
// asked of the kernels by scripts/collect-coverage.ts (wolframscript, SymPy, mpmath). A head
// absent here has none. scripts/collect-provenance.ts folds it into the built provenance data.
//
//   vp node packages/reference/scripts/collect-coverage.ts

export const coverage: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(coverage, null, 2)};
`,
);

const report = (label: string, found: Set<string>): string => `${label} ${found.size}/${names.length}`;
process.stdout.write(`${report("wolfram", wolfram)}  ${report("sympy", sympy)}  ${report("mpmath", mpmath)}\n`);
process.stdout.write(
  `heads no system has: ${names.filter((n) => !wolfram.has(n) && !sympy.has(n) && !mpmath.has(n)).length}\n`,
);
