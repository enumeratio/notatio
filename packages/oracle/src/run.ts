// Batch-evaluate emitted source in each external system.
//
// One process per batch, not one per expression: starting a Wolfram kernel or a Sage session
// costs seconds, and there are hundreds of expressions. Batches run one at a time and each
// item is time-capped (and memory-capped, in Wolfram, the Python family and Julia), so one runaway
// example can neither take the machine down nor lose the rest of the scan. Each runner
// returns results positionally, with a per-item error rather than a failed batch.
//
// Every kernel also runs under the process-group watchdog (bounded.ts), the ceiling for the
// kernels with no per-item cap of their own (Lean).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Bounds, memoryCapMb, runBounded, withFile, wolframFileArgs } from "@notatio/utils/bounded";
import { SAGE_GROUPS } from "./sage-groups.ts";
import { sageStatsPython } from "./sage-stats.ts";
import type { System } from "./systems.ts";
/** Sources per kernel process. */
const BATCH = 40;
/** Seconds one item may run before it counts as an error, unless a run says otherwise (`RunOptions`). */
export const ITEM_SECONDS = 30;
/** Seconds a Python kernel may print nothing before the supervisor kills it: twice the item cap.
 * SIGALRM only lands between bytecodes, so a C-level call (a huge integer power) outlives the cap. */
const stallSeconds = (itemSeconds: number): number => 2 * itemSeconds;
/** Resident bytes a kernel may reach before the item it is on counts as an error. */
const MAX_BYTES = 1024 ** 3;

export type Result =
  | {
      readonly value: string;
      readonly display?: string;
      readonly numeric?: string;
      /** Wolfram only, for an arbitrary-precision value: the digits Wolfram displays -- its
       * `N[x, d]` keeps every digit it computed (`0.125` at precision 2) and rounds only when
       * it prints, so this is the line that says how it rounds. */
      readonly shown?: string;
      /** Wolfram only: `TeXForm` of the input as written (held) and of the value. */
      readonly tex?: { readonly input: string; readonly output: string };
    }
  | { readonly error: string };

// A time cap cannot stop C code (PARI) that only grows, and a thread inside the kernel cannot
// run while that code holds the GIL. So a supervisor outside it polls the kernel's process
// group, kills it past a byte limit -- or, given a stall limit, once no line has come for that
// many seconds since the first -- and names the item it was on (the one after the last
// printed, or the one a kernel announced it began); runIn resumes the batch after that. Arguments: bytes, stall seconds (0: none),
// then the kernel's command line; a leading `--pty` runs it on a pseudo-terminal, for a kernel (Lean)
// that block-buffers a pipe and would show no progress until it exits.
export const SUPERVISOR = `
import os, re, signal, subprocess, sys, threading, time
limit = int(sys.argv[1])
stall = int(sys.argv[2])
argv = sys.argv[3:]
if argv[0] == "--pty":
    import pty
    master, slave = pty.openpty()
    kernel = subprocess.Popen(argv[1:], stdout=slave, stderr=subprocess.STDOUT, start_new_session=True)
    os.close(slave)
    class Lines:
        def __iter__(self):
            buf = b""
            while True:
                try:
                    data = os.read(master, 65536)
                except OSError:
                    data = b""
                if not data:
                    break
                buf += data
                *done, buf = buf.split(b"\\n")
                for line in done:
                    yield line.decode(errors="replace").rstrip("\\r") + "\\n"
    stream = Lines()
else:
    kernel = subprocess.Popen(argv, stdout=subprocess.PIPE, text=True, start_new_session=True)
    stream = kernel.stdout
killed = None
progress = None
def watch():
    global killed
    while kernel.poll() is None:
        table = subprocess.run(["ps", "-A", "-o", "pgid=,rss="], capture_output=True, text=True).stdout
        rss = sum(int(r) for g, r in (row.split() for row in table.splitlines()) if int(g) == kernel.pid)
        if rss * 1024 > limit:
            killed = "MemoryError: over %d MiB" % (limit // 2**20)
        elif stall and progress is not None and time.time() - progress > stall:
            killed = "TimeoutError: over %d s" % stall
        if killed:
            os.killpg(kernel.pid, signal.SIGKILL)
            return
        time.sleep(0.1)
threading.Thread(target=watch, daemon=True).start()
last = 0
for line in stream:
    progress = time.time()
    done = re.match(r"<<(\\d+)(-?)", line)
    if done:
        # A "<<n->>" line says item n has begun: n - 1 are behind it, answered or not.
        last = int(done.group(1)) - (1 if done.group(2) else 0)
    sys.stdout.write(line)
    sys.stdout.flush()
kernel.wait()
if killed:
    print("<<%d>>!!%s" % (last + 1, killed), flush=True)
elif kernel.returncode in (137, -9):
    # SIGKILL from outside: macOS reclaiming memory faster than the poll. Same as a poll kill.
    print("<<%d>>!!MemoryError: over %d MiB" % (last + 1, limit // 2**20), flush=True)
elif kernel.returncode != 0:
    print("<<%d>>!!KernelDied: exit %d" % (last + 1, kernel.returncode), flush=True)
`;

/** Items a kernel never reached; `runIn` resumes after the last answered one, so no bisect. */
const noOutput = (count: number): Result[] => Array.from({ length: count }, () => ({ error: "no output" }));

/** Errors that stand for a whole batch lost to the watchdog (memory or time), which a single
 * item plausibly caused. A bad exit or a missing binary is systemic and is never tagged. */
const BATCH_FAILURES = new WeakSet<object>();

/** `count` results that all carry a batch-level failure; a watchdog kill is tagged for `runIn` to bisect. */
export const failAll = (count: number, reason: string): Result[] =>
  Array.from({ length: count }, () => {
    const result = { error: reason };
    if (/killed \((memory|timeout)/.test(reason)) BATCH_FAILURES.add(result);
    return result;
  });

/** A directory beside this package (a Julia environment, the Lake project). */
const local = (name: string): string => fileURLToPath(new URL(`../${name}`, import.meta.url));

/** Run one batch: its transcript, or the reason there is none. A kernel that dies mid-batch
 * still leaves the items it finished, and runIn resumes after them. */
async function transcript(
  command: string,
  args: readonly string[],
  bounds: Bounds = {},
): Promise<{ out: string } | { reason: string }> {
  try {
    const run = await runBounded(command, args, { timeoutMs: 900_000, ...bounds });
    if (run.stdout !== "" || (run.killed === undefined && run.code === 0)) return { out: run.stdout };
    const why =
      run.killed === undefined
        ? `exit ${run.code}: ${run.stderr.slice(0, 120)}`
        : `killed (${run.killed}, peak ${run.peakMb} MB)`;
    return { reason: `${command}: ${why}` };
  } catch (error) {
    return { reason: `${command}: ${String(error).slice(0, 120)}` };
  }
}

/** Wolfram: evaluate each source once, printing its `FullForm` — uniform `Head[args]` that
 * `fromWolfram` parses, so the answer can be compared structurally rather than as text —
 * the `FullForm` of its `N` on a `#`-marked line as `numeric`, Wolfram's own number for an
 * exact value like `Zeta[3]`, its `InputForm` on a `|`-marked line as `display`, for a
 * reader, and `TeXForm` of the held input and of the value on `^`/`$` lines as `tex`, so
 * notation can be compared with ours (newlines, which `TeXForm` puts in arrays, folded to
 * spaces). An arbitrary-precision value (a finite `Precision`, which a machine number and an
 * exact value don't have) also prints the digits Wolfram displays for it on a `~` line, as
 * `shown`: `NumberForm` with no exponent, so a small number stays on one line. Each source
 * is handed to `ToExpression` as a string: a syntax error then yields `$Failed` for that
 * item instead of aborting the batch, which used to silently zero every item after the
 * first bad one. A `TestObject` keeps only its outcome fields: the rest (timestamps, IDs,
 * timings, memory) change every run and would rewrite its implementations row on every scan. */
/** The Wolfram source for one batch scan, as a pure string build — split out from `runWolfram`
 * so its shape (the `Module`-scoped loop counter, below) can be asserted on without a kernel.
 *
 * `Do`'s iterator is NOT lexically scoped the way `Module`'s locals are: it is a plain global
 * symbol (`Global\`i`, say) that the loop temporarily assigns 1..n to, visible to anything
 * that reads that same symbol — including a batched item's own `ToExpression`'d source, if it
 * happens to reference a bare symbol under the same name. Found the hard way: a compute-engine
 * symbol literally named `i_1` (ours, not the imaginary unit) transpiles to `Subscript[i, 1]`,
 * and when that item landed at loop position 5, `i` read back as `5` instead of the free
 * symbol — corrupting that one item's output. `Module[{k}, Do[..., {k, 1, n}]]` renames the
 * counter to a Module-local `k$nnn` gensym, a name no transpiled source can ever spell, so no
 * batched item's own bare symbol — `i`, `k`, or anything else — can collide with it again. */
export function wolframBatchCode(
  sources: readonly string[],
  itemSeconds: number = ITEM_SECONDS,
  preamble: string = "",
): string {
  // The program file is read as UTF-8, so this escape is optional; a non-ASCII character goes in
  // as Wolfram's own escape (`\:2211`, or `\|01f600` past the BMP), keeping the program ASCII.
  const escaped = (source: string): string =>
    JSON.stringify(source).replace(/\P{ASCII}/gu, (ch) => {
      const code = ch.codePointAt(0) as number;
      return code > 0xffff ? `\\|${code.toString(16).padStart(6, "0")}` : `\\:${code.toString(16).padStart(4, "0")}`;
    });
  const list = sources.map(escaped).join(", ");
  const stable = `/. TestObject[a_Association] :> TestObject[KeyTake[a, {"Outcome", "Input", "ExpectedOutput", "ActualOutput"}]]`;
  // Held, `Rational[7, 2]` is a call, not the number, and prints as `\text{Rational}[7,2]`;
  // rewritten as the division and sum it stands for, it prints as written.
  const tex = `tex[x_] := StringReplace[ToString[Quiet[TeXForm[x]]], "\\n" -> " "]; atoms = {Rational -> Divide, Complex[0, 1] :> I, Complex[a_, 1] :> a + I, Complex[0, b_] :> b I, Complex[a_, b_] :> a + b I};`;
  return `${preamble}${tex} Module[{k}, Do[Module[{v = Quiet[MemoryConstrained[TimeConstrained[ToExpression[{${list}}[[k]]], ${itemSeconds}, $Aborted], ${MAX_BYTES}, $Aborted]] ${stable}}, Print["<<", k, ">>", ToString[FullForm[v]]]; Print["<<", k, "#>>", ToString[FullForm[Quiet[TimeConstrained[N[v], ${itemSeconds}, v]]]]]; Print["<<", k, "|>>", ToString[InputForm[v]]]; If[NumberQ[Precision[v]], Print["<<", k, "~>>", ToString[NumberForm[v, ExponentFunction -> (Null &)]]]]; Print["<<", k, "^>>", tex[ToExpression[{${list}}[[k]], InputForm, HoldForm] /. atoms]]; Print["<<", k, "$>>", tex[v]]], {k, 1, ${sources.length}}]]`;
}

/** Combinatorica goes in before anything else runs: it puts its own names ahead of `System`'s (41 of
 * them are System names), which is why it gets a process of its own. Items reach the kernel as
 * strings for `ToExpression`, so their unqualified names resolve against the loaded package. */
const COMBINATORICA_PREAMBLE = 'Quiet[Needs["Combinatorica`"]]; ';

async function runWolfram(sources: readonly string[], itemSeconds: number, preamble: string = ""): Promise<Result[]> {
  // The program holds every source twice, so a batch of long ones passes Linux's 128 KiB limit
  // on one argument (spawn E2BIG); the kernel reads it from a file instead.
  const code = wolframBatchCode(sources, itemSeconds, preamble);
  const run = await withFile("batch.wl", code, (file) =>
    transcript("wolframscript", wolframFileArgs(file), {
      timeoutMs: Math.max(600_000, itemSeconds * 20_000),
    }),
  );
  return "out" in run ? collectWolfram(run.out, sources.length) : failAll(sources.length, run.reason);
}

/** The Python source for one batch scan, as a pure string build — split out from `runPython`
 * so its shape (the per-item namespace, below) can be asserted on without a kernel.
 *
 * `for i, src in enumerate(sources)` at module level used to make `i` and `src` plain globals —
 * the same bug class #352 fixed for Wolfram's `Do` loop (wolframBatchCode): a batched item's
 * own bare name (a symbol literally named `i`, or a walrus target it assigns) landed in that
 * same shared namespace, visible to, and overwritable by, every item after it. Each item now
 * evaluates in its own copy (`_enumeratio_ns`) of a base namespace snapshotted right after the
 * preamble runs (`_enumeratio_base_ns`, before the loop's own bookkeeping names exist), so an
 * item's `eval`/`sage_eval` can neither read the loop's names nor leak one of its own into a
 * later item. */
export function pythonBatchCode(
  sources: readonly string[],
  preamble: string,
  evalExpr: (src: string, ns: string) => string = (src, ns) => `eval(${src}, ${ns})`,
  valueOf?: string,
  itemSeconds: number = ITEM_SECONDS,
): string {
  // With `valueOf`, the value line is that helper's rendering (compared) and a second
  // `|`-marked line carries the kernel's own form (displayed), as for Wolfram.
  const print = valueOf
    ? `v = ${evalExpr("_enumeratio_src", "_enumeratio_ns")}
        print("<<%d>>%s" % (_enumeratio_i + 1, ${valueOf}(v)), flush=True)
        print("<<%d|>>%s" % (_enumeratio_i + 1, str(v)), flush=True)`
    : `print("<<%d>>%s" % (_enumeratio_i + 1, str(${evalExpr("_enumeratio_src", "_enumeratio_ns")})), flush=True)`;
  return `${preamble}
_enumeratio_base_ns = dict(globals())
import json, signal, sys
print("<<0>>", flush=True)
def _timeout(signum, frame):
    raise TimeoutError("over ${itemSeconds}s")
signal.signal(signal.SIGALRM, _timeout)
_enumeratio_sources = json.loads(${JSON.stringify(JSON.stringify(sources))})
for _enumeratio_i, _enumeratio_src in enumerate(_enumeratio_sources):
    signal.alarm(${itemSeconds})
    _enumeratio_ns = dict(_enumeratio_base_ns)
    try:
        ${print}
    except BaseException as exc:
        # An allocation that fails raises a bare MemoryError; say what the supervisor says when it kills for memory.
        why = str(exc)[:100] or ("over ${MAX_BYTES / 2 ** 20} MiB" if isinstance(exc, MemoryError) else "")
        print("<<%d>>!!%s" % (_enumeratio_i + 1, type(exc).__name__ + ": " + why), flush=True)
    finally:
        signal.alarm(0)
`;
}

/** SymPy / mpmath / Sage all evaluate Python, differing only in the preamble, binary and
 * evaluator. Sage's own preparser (which turns an integer division like `2/3` into an exact
 * `Rational`, not a float) only runs on the program Sage is handed (a .sage file), not on a string
 * passed to plain `eval()` at runtime — so a Sage source has to be `preparse`d first,
 * or every `/` an emit template writes silently becomes a float. */
async function runPython(
  sources: readonly string[],
  binary: string,
  preamble: string,
  file: string,
  evalExpr?: (src: string, ns: string) => string,
  valueOf?: string,
  itemSeconds: number = ITEM_SECONDS,
): Promise<Result[]> {
  const program = pythonBatchCode(sources, preamble, evalExpr, valueOf, itemSeconds);
  // The program goes through a file: one argument tops out at 128 KiB on Linux (spawn E2BIG).
  const run = await withFile(file, program, (path) =>
    transcript("python3", ["-c", SUPERVISOR, String(MAX_BYTES), String(stallSeconds(itemSeconds)), binary, path]),
  );
  if (!("out" in run)) return failAll(sources.length, run.reason);
  return valueOf ? collectWolfram(run.out, sources.length) : collect(run.out, sources.length);
}

/** A Julia environment next to this package: `oscar/` for Oscar, `julia/` for Nemo +
 * Combinatorics.jl. Rationals print as floats so they compare numerically, as ours do; a
 * complex value prints in Python's `(a+bj)` spelling so compare.ts's existing Python-complex
 * parser (parsePython) reads it too, instead of Julia's own `a + bim`, which it does not. */
async function runJulia(
  sources: readonly string[],
  project: string,
  using: string,
  /** A Julia file of helpers the environment's emit templates call. */
  preamble: string | undefined,
  itemSeconds: number,
): Promise<Result[]> {
  // A JSON string is a Julia string literal once `$` stops interpolating.
  const list = sources.map((source) => JSON.stringify(source).replace(/\$/g, "\\$")).join(",\n");
  const program = `${juliaHeader(using, preamble)}
println("<<0>>"); flush(stdout)
for (i, src) in enumerate([${list}])
    try
        println("<<", i, ">>", oracle_eval(src))
    catch e
        println("<<", i, ">>!!", first(replace(sprint(showerror, e), '\\n' => ' '), 100))
    end
    flush(stdout)
end
`;
  // Julia has no per-item caps of its own, so the supervisor holds each item to its time and
  // memory (below the watchdog's cap), naming a runaway on its own rather than losing the
  // batch; `<<0>>` starts the clock once the packages have loaded.
  const limit = Math.floor(memoryCapMb() * 0.9) * 2 ** 20;
  const stall = String(stallSeconds(itemSeconds));
  const run = await withFile("batch.jl", program, (file) =>
    transcript("python3", ["-c", SUPERVISOR, String(limit), stall, "julia", ...juliaFlags(project), file]),
  );
  return "out" in run ? collect(run.out, sources.length) : failAll(sources.length, run.reason);
}

/** The lines every Julia program starts with: the packages, and how a value prints for the scan. */
const juliaHeader = (using: string, preamble?: string): string => `using ${using}
show_oracle(x) = string(x)
show_oracle(x::Rational) = string(Float64(x))
show_oracle(x::QQFieldElem) = string(Float64(x))
show_oracle(x::AbstractVector) = "[" * join(map(show_oracle, x), ", ") * "]"
show_oracle(x::Complex) = "(" * string(real(x)) * (imag(x) < 0 ? "-" : "+") * string(abs(imag(x))) * "j)"
${preamble === undefined ? "" : `include(${JSON.stringify(preamble)})`}
@isdefined(oracle_eval) || (oracle_eval(src) = show_oracle(Core.eval(Main, Meta.parse(src))))`;

/** Single-threaded, with the GC told to stay under three quarters of the cap. */
export const juliaFlags = (project: string): string[] => [
  `--project=${local(project)}`,
  "--startup-file=no",
  "--threads=1",
  `--heap-size-hint=${Math.floor(memoryCapMb() * 0.75)}M`,
];

/** The Mathlib modules the `mathlib4` mapping rows reach. All of Mathlib would be simpler, but
 * it costs several GB resident, and the umbrella module is not always in the cache. */
const LEAN_IMPORTS = [
  "Mathlib.Combinatorics.Additive.Energy",
  "Mathlib.Combinatorics.Derangements.Finite",
  "Mathlib.Combinatorics.Enumerative.Bell",
  "Mathlib.Combinatorics.Enumerative.Catalan.Basic",
  "Mathlib.Combinatorics.Enumerative.Composition",
  "Mathlib.Combinatorics.Enumerative.Partition.Basic",
  "Mathlib.Combinatorics.Enumerative.Stirling",
  "Mathlib.Data.Int.GCD",
  "Mathlib.Data.Int.Interval",
  "Mathlib.Data.List.Lex",
  "Mathlib.Data.Multiset.Sort",
  "Mathlib.Data.Nat.Choose.Basic",
  "Mathlib.Data.Nat.Choose.Multinomial",
  "Mathlib.Data.Nat.Digits.Defs",
  "Mathlib.Data.Nat.Factorial.Basic",
  "Mathlib.Data.Nat.Factorial.DoubleFactorial",
  "Mathlib.Data.Nat.Factors",
  "Mathlib.Data.Nat.Fib.Basic",
  "Mathlib.Data.Nat.Prime.Basic",
  "Mathlib.Data.Nat.Squarefree",
  "Mathlib.Data.Nat.Totient",
  "Mathlib.Data.Rat.Defs",
  "Mathlib.GroupTheory.Perm.Cycle.Type",
  "Mathlib.NumberTheory.ArithmeticFunction.Carmichael",
  "Mathlib.NumberTheory.ArithmeticFunction.Liouville",
  "Mathlib.NumberTheory.ArithmeticFunction.Misc",
  "Mathlib.NumberTheory.ArithmeticFunction.Moebius",
  "Mathlib.NumberTheory.Bernoulli",
  "Mathlib.NumberTheory.Divisors",
  "Mathlib.NumberTheory.LegendreSymbol.JacobiSymbol",
  "Mathlib.NumberTheory.PrimeCounting",
];

/** The Lean file for one batch: the imports, a `<<0>>` that starts the supervisor's clock once
 * Mathlib has loaded, then per source a `<<n->>` begin line and its `#eval`. An item that fails
 * to elaborate prints no `<<n>>`, so without the begin line a kill would land on the successor
 * of the last item that answered, however many failed items sit before the real culprit.
 * `header` is the line count before the first begin line; see `leanItemAt`. */
export function leanBatchCode(sources: readonly string[]): { code: string; header: number } {
  const imports = [...LEAN_IMPORTS.map((module) => `import ${module}`), "open Nat"];
  const lines = sources.flatMap((source, i) => [
    `#eval IO.println "<<${i + 1}->>"`,
    `#eval IO.println ("<<${i + 1}>>" ++ toString (${source}))`,
  ]);
  const start = '#eval IO.println "<<0>>"';
  return { code: [...imports, start, ...lines, ""].join("\n"), header: imports.length + 1 };
}

/** The 0-based item a Lean message at `line` (1-based) belongs to, given `leanBatchCode`'s `header`. */
export const leanItemAt = (line: number, header: number): number => Math.floor((line - header - 1) / 2);

/** Lean: one `#eval` per line of a file importing Mathlib, elaborated in the `lean/` Lake
 * project. Lean reports an error per command, by line, so a bad item costs only itself. The
 * supervisor (as for Julia) kills one that runs past the stall limit -- a naive
 * `Nat.stirlingFirst 50 2` otherwise holds the whole scan -- and `runIn` resumes after the
 * last answered item. */
async function runLean(sources: readonly string[], itemSeconds: number): Promise<Result[]> {
  const { code, header } = leanBatchCode(sources);
  const cap = memoryCapMb();
  const run = await withFile("Batch.lean", code, (file) =>
    transcript(
      "python3",
      [
        "-c",
        SUPERVISOR,
        String(cap * 2 ** 20),
        String(stallSeconds(itemSeconds)),
        "--pty",
        "lake",
        "env",
        "lean",
        `--memory=${cap}`,
        "--threads=1",
        file,
      ],
      { cwd: local("lean"), memoryMb: cap },
    ),
  );
  if (!("out" in run)) return failAll(sources.length, run.reason);
  const results = collect(run.out, sources.length);
  for (const match of run.out.matchAll(/:(\d+):\d+: error(?:\([^)]*\))?: (.*)/g)) {
    const index = leanItemAt(Number(match[1]), header);
    if (index >= 0 && index < sources.length && !("value" in results[index]!)) {
      results[index] = { error: (match[2] as string).slice(0, 100) };
    }
  }
  return results;
}

const RUST_HEADER = ["#![allow(unused_parens, unused_imports)]", "use enumeratio_oracle::*;"];

/** Rust: every item of the batch as one closure in `rust/src/bin/batch.rs`, built against the
 * `rust/` crate's library (its adapters) and run. A panic costs its own item (`item` catches it); a compile
 * error would cost the whole batch, so an item rustc rejects is answered with its error and
 * the rest rebuilt without it. */
async function runRust(sources: readonly string[]): Promise<Result[]> {
  const crate = local("rust");
  const header = [...RUST_HEADER, "fn main() {"];
  const results: Result[] = noOutput(sources.length);
  const live = new Set(sources.map((_, i) => i));
  for (let attempt = 0; attempt < sources.length + 1 && live.size > 0; attempt++) {
    const order = [...live];
    const lines = order.map((i) => `    item(${i + 1}, || ${sources[i]});`);
    mkdirSync(join(crate, "src", "bin"), { recursive: true });
    writeFileSync(join(crate, "src", "bin", "batch.rs"), [...header, ...lines, "}", ""].join("\n"));
    const build = await runBounded("cargo", ["build", "--quiet", "--message-format=short"], {
      cwd: crate,
      timeoutMs: 900_000,
    });
    if (build.killed !== undefined) return failAll(sources.length, `cargo: killed (${build.killed})`);
    if (build.code !== 0) {
      const rejected = new Map<number, string>();
      for (const match of build.stderr.matchAll(/src\/bin\/batch\.rs:(\d+):\d+: error(?:\[\w+\])?: (.*)/g)) {
        const at = order[Number(match[1]) - header.length - 1];
        if (at !== undefined && !rejected.has(at)) rejected.set(at, `compile: ${(match[2] as string).slice(0, 90)}`);
      }
      if (rejected.size === 0) return failAll(sources.length, `cargo: ${build.stderr.slice(0, 120)}`);
      for (const [i, error] of rejected) {
        results[i] = { error };
        live.delete(i);
      }
      continue;
    }
    const run = await transcript(join(crate, "target", "debug", "batch"), [], {});
    if (!("out" in run)) return failAll(sources.length, run.reason);
    const got = collect(run.out, sources.length);
    for (const i of live) results[i] = got[i] as Result;
    break;
  }
  return results;
}

/** Pull `<<n>>value` lines out of a transcript, tolerating anything else the kernel prints. */
function collect(output: string, count: number): Result[] {
  const results: Result[] = noOutput(count);
  // Split on bare CR too: Oscar's banner leaves one before the first item.
  for (const line of output.split(/\r\n|\r|\n/)) {
    const match = /^<<(\d+)>>(.*)$/.exec(line);
    if (match === null) continue;
    const index = Number(match[1]) - 1;
    const body = match[2] as string;
    if (index >= 0 && index < count) {
      results[index] =
        body.startsWith("!!") || body.trim() === "$Failed" || body.trim() === "$Aborted"
          ? { error: body.startsWith("!!") ? body.slice(2) : body.trim() }
          : { value: body.trim() };
    }
  }
  return results;
}

/** Like `collect`, plus the `<<n|>>` `InputForm` line as each value result's `display`,
 * the `<<n#>>` line as its `numeric`, and the `<<n^>>` / `<<n$>>` `TeXForm` lines as `tex`. */
export function collectWolfram(output: string, count: number): Result[] {
  const results = collect(output, count);
  const tex = new Map<number, { input: string; output: string }>();
  for (const line of output.split("\n")) {
    const match = /^<<(\d+)([|#^$~])>>(.*)$/.exec(line);
    if (match === null) continue;
    const index = Number(match[1]) - 1;
    const result = results[index];
    if (index < 0 || index >= count || result === undefined || !("value" in result)) continue;
    const text = (match[3] as string).trim();
    const marker = match[2];
    if (marker === "^" || marker === "$") {
      const pair = tex.get(index) ?? { input: "", output: "" };
      pair[marker === "^" ? "input" : "output"] = text;
      tex.set(index, pair);
    } else {
      const field = marker === "|" ? "display" : marker === "~" ? "shown" : "numeric";
      results[index] = { ...result, [field]: text };
    }
  }
  for (const [index, pair] of tex) {
    const result = results[index];
    if (result !== undefined && "value" in result) results[index] = { ...result, tex: pair };
  }
  return results;
}

// Whether the kernel's value `a` is the call ours holds, `held` being ours' source text (never
// evaluated, or a kernel that computes where ours holds would agree with itself). Equal as Python
// expressions, so spacing, redundant parentheses, a symbol's constructor, a helper's prefix and Sage's sgn for sign don't matter; else the
// marker that sends the row to the plain comparison.
const HELD_ALIKE = `
def enumeratio_held_alike(a, held):
    import ast, re
    def parsed(text):
        text = re.sub(r'(?:Symbol|SR\\.var)\\("([A-Za-z_0-9]+)"\\)', r'\\1', text)
        text = re.sub(r'\\bsgn\\(', 'sign(', text.replace("enumeratio_", ""))
        try:
            tree = ast.parse(text.strip(), mode="eval")
        except SyntaxError:
            return " ".join(text.split())
        # SymPy prints x % 2 held as Mod(x, 2).
        class Mod(ast.NodeTransformer):
            def visit_BinOp(self, node):
                self.generic_visit(node)
                if isinstance(node.op, ast.Mod):
                    return ast.Call(func=ast.Name(id="Mod", ctx=ast.Load()), args=[node.left, node.right], keywords=[])
                return node
        return ast.dump(Mod().visit(tree))
    return True if parsed(str(a)) == parsed(held) else "NotNumeric"
`;

// Pure-Python integers for SymPy's `ZZ`, so an answer cannot move with whether gmpy2 is installed (it picks
// `mpz` over `int`, which differ for a negative modulus). Set before SymPy is first imported.
const SYMPY_IMPORT = `import os as _os
_os.environ["SYMPY_GROUND_TYPES"] = "python"
from sympy import *`;

// SymPy helpers: `stirling`, `digits`, `Permutation` and `crt` live outside `from sympy import *`, and an identity is decided by
// simplifying the difference, then numerically — `bool(Eq(…))` refuses anything it can't
// settle syntactically.
export const SYMPY_PREAMBLE = `
from sympy.functions.combinatorial.numbers import stirling
from sympy.ntheory.digits import digits
from sympy.combinatorics import Permutation
from sympy.ntheory.modular import crt

${HELD_ALIKE}
# A sum or product over integer bounds formed term by term, for a summand SymPy checks as it builds it
# (stirling(4, k)): the index is an Integer in each term. An empty range is the identity, as ours.
def enumeratio_summation(f, a, b):
    return Add(*[f(Integer(k)) for k in range(a, b + 1)])

def enumeratio_product(f, a, b):
    return Mul(*[f(Integer(k)) for k in range(a, b + 1)])

# How close a numeric identity must hold: 1e-20, loosened to the digits of the least precise float in it,
# since two 15-digit literals (0.3 + 0.7) can't be told apart from 1 any closer than that.
def _enumeratio_tolerance(*xs):
    digits = [f._prec * 0.30103 for x in xs for f in sympify(x).atoms(Float)]
    return 10.0 ** -min(20, min(digits) - 3) if digits else 1e-20

def enumeratio_equal(a, b):
    try:
        d = a - b
        if simplify(d) == 0:
            return True
        # What simplify can't prove, 30 digits can still settle for a numeric identity.
        if d.is_number:
            return bool(abs(N(d, 30)) < _enumeratio_tolerance(a, b))
        return False
    except (TypeError, ValueError, AttributeError):
        return a == b

# Max/Min of a (possibly nested) list: Wolfram's Max/Min flatten every list argument into
# one pool, which SymPy's own Max/Min do not — handed a raw list they raise, since each of
# their *args must sympify to a comparable scalar, not a Python list.
def _enumeratio_flatten(x):
    if isinstance(x, (list, tuple)):
        out = []
        for e in x:
            out.extend(_enumeratio_flatten(e))
        return out
    return [x]

def enumeratio_max(*args):
    return Max(*_enumeratio_flatten(list(args)))

def enumeratio_min(*args):
    return Min(*_enumeratio_flatten(list(args)))

# Whether a and b, both possibly carrying a free symbol, are the same value — for
# symbolic.ts's symbolicAgreementSource. simplify(a - b) proves agreement outright when it
# can; failing that, trials is 3 (theirs, ours) pairs at fixed rational substitutions
# (already-evaluated, since symbolic.ts substitutes and re-emits before this call), skipped
# (None) where a trial's substitution didn't emit. None back means neither route decided.
def enumeratio_symbolic_agree(a, b, trials):
    # Lists agree element by element: False if any pair is, True only if every pair is.
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return False
        verdicts = []
        for i in range(len(a)):
            sub = []
            for trial in trials:
                try:
                    sub.append(None if trial is None else (trial[0][i], trial[1][i]))
                except (TypeError, IndexError):
                    sub.append(None)
            verdicts.append(enumeratio_symbolic_agree(a[i], b[i], sub))
        if any(v is False for v in verdicts):
            return False
        return True if all(v is True for v in verdicts) else None
    try:
        d = simplify(a - b)
        if d == 0:
            return True
        if getattr(d, "free_symbols", None) == set() and getattr(d, "is_number", False):
            return bool(abs(N(d, 30)) < 1e-20)
    except (TypeError, ValueError, AttributeError):
        pass
    results = []
    for trial in trials:
        if trial is None:
            continue
        ta, tb = trial
        try:
            # Each side alone: evalf of the difference chases cancellation to its own digits (about 7 s a
            # trial for LerchPhi vs PolyLog at s < 0), which put the item over its cap on slower machines.
            va, vb = complex(N(ta, 30)), complex(N(tb, 30))
        except (TypeError, ValueError, AttributeError):
            continue
        # Relative to the larger value, as agreementBound reads it, so a tiny value is held to its own digits.
        results.append(abs(va - vb) <= 1e-9 * max(abs(va), abs(vb)))
    return all(results) if results else None

# Whether a coefficient (or the derivative of a difference) is zero: True or False when it is decided (by
# simplify, or at fixed rational points for the symbols left in it), None when it can't be.
def _enumeratio_vanishes(d):
    d = sympify(d)
    if simplify(d) == 0:
        return True
    if d.is_number:
        return bool(abs(N(d, 30)) < 1e-20)
    symbols = sorted(d.free_symbols, key=str)
    seen = []
    for shift in range(3):
        at = {s: Rational(*[(7, 3), (-11, 5), (13, 4), (-17, 6), (19, 8)][(i + shift) % 5]) for i, s in enumerate(symbols)}
        try:
            seen.append(abs(complex(N(d.subs(at), 30))) < 1e-9)
        except (TypeError, ValueError, ZeroDivisionError):
            continue
    return all(seen) if seen else None

# series(f, x, x0, n) as {power of t: (exponent, coefficient)}, t the distance from x0 (1/x at infinity); None
# when it is not a power series in t (a log is taken as a coefficient of its power, so Puiseux and log terms read).
# Zero has no terms.
def _enumeratio_power_series(expr, x, x0, t):
    expr = expand(sympify(expr).subs(x, 1 / t if x0 == oo else x0 + t))
    found = {}
    if expr == 0:
        return found
    for term in Add.make_args(expr):
        coefficient, power = term.as_independent(t, as_Add=False)
        shape = power.subs(log(t), 1)
        if shape == 1:
            exponent = S.Zero
        else:
            base, exponent = shape.as_base_exp()
            if base != t:
                return None
        found[power] = (exponent, found.get(power, (exponent, S.Zero))[1] + coefficient)
    return found

# Whether two such expansions have the same coefficient in every power below cut: one verdict per power
# either has there (none when neither has a term below it).
def _enumeratio_compare_series(a, b, cut):
    verdicts = []
    for key in set(a) | set(b):
        exponent = (a.get(key) or b[key])[0]
        if exponent < cut:
            verdicts.append(_enumeratio_vanishes(a.get(key, (0, S.Zero))[1] - b.get(key, (0, S.Zero))[1]))
    return verdicts

# Whether SymPy's series (O-term and all) and our polynomial, whose own O-term claims ours_order (None when it has
# none), agree in every power below the least of the requested order cap and the O-terms' orders: what both
# claim. True when they do, False when a coefficient differs, None when the expansions aren't comparable or
# nothing was compared (ours claiming no terms agrees with nothing).
# Without an O-term on either side the cap alone bounds a fractional-power (Puiseux) series.
# theirs_below is a thunk for the same series approached from below (None at infinity): SymPy's default is from
# above, where Wolfram's Series is two-sided (series(sqrt(x**2), x, 0, 3) is x here and -x from below), so an
# expansion that differs between the sides, or that SymPy can't take from below, is not comparable.
def enumeratio_series_agree(theirs, ours, x, x0, cap, ours_order, theirs_below=None):
    try:
        x0 = sympify(x0)
        if x0.is_infinite and x0 != oo:
            return None
        t = Dummy("t", positive=True)
        orders = [sympify(cap)]
        if ours_order is not None:
            orders.append(sympify(ours_order))
        expansions = [sympify(theirs)]
        if theirs_below is not None and x0 != oo:
            expansions.append(sympify(theirs_below()))
        for expansion in expansions:
            remainder = expansion.getO()
            if remainder is not None:
                orders.append(next(iter(_enumeratio_power_series(remainder.expr, x, x0, t).values()))[0])
        cut = min(orders)
        parts = [_enumeratio_power_series(expansion.removeO(), x, x0, t) for expansion in expansions]
        b = _enumeratio_power_series(sympify(ours), x, x0, t)
        if b is None or any(part is None for part in parts):
            return None
        if len(parts) > 1 and any(v is not True for v in _enumeratio_compare_series(parts[0], parts[1], cut)):
            return None
        verdicts = _enumeratio_compare_series(parts[0], b, cut)
        if any(v is False for v in verdicts):
            return False
        return True if verdicts and all(v is True for v in verdicts) else None
    except (TypeError, ValueError, AttributeError, NotImplementedError, StopIteration):
        return None

# Whether two antiderivatives of the same function agree: the derivative of their difference in each variable of
# integration (one iterated integral's, differentiated in turn) vanishes, and the difference itself is the same
# at real points of both signs. The derivative alone would call x**2/2 + sign(x), + Heaviside(x) or atan(x) against
# -atan(1/x) the same antiderivative; a constant that depends on the side of a branch point or a jump is no
# constant, so those are None (log(x) against log(-x) legitimately differ that way). The variable is real, as ours
# is: Abs and sign differentiate. A variable that is in neither answer decides nothing.
def enumeratio_antiderivative_agree(a, b, variables):
    try:
        a, b = sympify(a), sympify(b)
        free = a.free_symbols | b.free_symbols
        if not variables or any(v not in free for v in variables):
            return None
        d = a - b
        for v in variables:
            r = Dummy(v.name, real=True)
            d = diff(d.subs(v, r), r)
        decided = _enumeratio_vanishes(d)
        if decided is not True:
            return decided
        points = [Rational(-13, 4), Rational(-7, 3), Rational(-1, 2), Rational(1, 2), Rational(7, 3), Rational(13, 4)]
        others = sorted(free - set(variables), key=str)
        values = []
        signs = set()
        for k in range(len(points)):
            at = {v: points[(k + 2 * i) % len(points)] for i, v in enumerate(variables)}
            at.update({s: Rational(*[(7, 3), (13, 4), (19, 8), (5, 7)][i % 4]) for i, s in enumerate(others)})
            try:
                value = complex(N((a - b).subs(at), 30))
            except (TypeError, ValueError, ZeroDivisionError, OverflowError):
                continue
            if value == value and abs(value) != float("inf"):
                values.append(value)
                signs.add(at[variables[0]] > 0)
        # Constant across both signs of the first variable, at two points or more: anything less is undecided.
        if len(values) < 2 or len(signs) < 2:
            return None
        if any(abs(v - values[0]) > 1e-9 * (1 + abs(values[0])) for v in values):
            return None
        return True
    except (TypeError, ValueError, AttributeError, NotImplementedError):
        return None
`;

// How SymPy and mpmath print a value for the scan: an exact integer or rational as it is, any
// other number (a SymPy closed form, an mpf, an mpc) as a Python float or complex literal —
// what parsePython reads — and anything else as the kernel prints it.
// Arithmetic over lists, element by element, as compute-engine and Wolfram do; the emitted
// call carries the scalar operation as a lambda. Lists of different lengths raise.
const PY_BROADCAST = `
def enumeratio_broadcast(f, *args):
    lists = [a for a in args if isinstance(a, list)]
    if not lists:
        return f(*args)
    if any(len(a) != len(lists[0]) for a in lists):
        raise ValueError("lists of different lengths")
    return [enumeratio_broadcast(f, *[a[i] if isinstance(a, list) else a for a in args]) for i in range(len(lists[0]))]
`;

const PY_VALUE = `
import sys
# An exact power like 2**1000000 prints in full: the default 4300-digit cap on int-to-str raises.
if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(0)

def enumeratio_value(x):
    if isinstance(x, list):
        return "[" + ", ".join(enumeratio_value(e) for e in x) + "]"
    # A tuple of numbers reads element by element, so a closed form (-1 - 2*I) is one a scan can compare.
    if isinstance(x, tuple) and not any(isinstance(e, str) for e in x):
        return "(" + ", ".join(enumeratio_value(e) for e in x) + ("," if len(x) == 1 else "") + ")"
    if isinstance(x, (bool, int, str, tuple)) or x is None:
        return str(x)
    # A residue of GF(n) keeps its modulus, as ours does and as Sage's printer below does.
    if type(x).__name__.startswith("ModularInteger"):
        return "ResidueClass(%s, %s)" % (x.val, x.mod)
    try:
        import sympy
        # An interval is its endpoints, as structural.ts reads ours.
        if isinstance(x, sympy.AccumBounds):
            return "(" + enumeratio_value(x.min) + ", " + enumeratio_value(x.max) + ")"
        if isinstance(x, sympy.Basic):
            if x.is_Rational:
                return str(x)
            if not x.is_number:
                return str(x)
            x = x.evalf(30)
    except ImportError:
        pass
    try:
        import sympy
        named = {sympy.zoo: "ComplexInfinity", sympy.oo: "PositiveInfinity", -sympy.oo: "NegativeInfinity", sympy.nan: "NaN"}
        if isinstance(x, sympy.Basic) and x in named:
            return named[x]
    except ImportError:
        pass
    try:
        z = complex(x)
    except (TypeError, ValueError, OverflowError):
        return str(x)
    import math
    # Non-finite values by the names ours uses.
    if math.isnan(z.real) or math.isnan(z.imag):
        return "NaN"
    if math.isinf(z.real) and z.imag == 0:
        # A finite value past the double range (gamma(200.5)) keeps its own digits.
        text = str(x)
        if "inf" not in text.lower() and text.strip("-") != "oo":
            return text
        return "PositiveInfinity" if z.real > 0 else "NegativeInfinity"
    if z.imag == 0:
        return repr(z.real)
    if math.isinf(z.real) or math.isinf(z.imag):
        # A finite complex past the double range (an mpc with a 1e361 part) keeps its own digits.
        try:
            re_, im_ = (x.real, x.imag) if hasattr(x, "imag") else x.as_real_imag()
        except (AttributeError, TypeError, ValueError):
            return "(" + repr(z.real) + ("+" if z.imag >= 0 else "-") + repr(abs(z.imag)) + "j)"
        texts = [str(re_), str(abs(im_))]
        if not any("inf" in t.lower() or t == "oo" for t in texts):
            return "(" + texts[0] + ("+" if im_ >= 0 else "-") + texts[1] + "j)"
    return "(" + repr(z.real) + ("+" if z.imag >= 0 else "-") + repr(abs(z.imag)) + "j)"
`;

/**
 * What a Sage program starts from, stated so it does not depend on the launcher: `sage.all` is
 * what `sage -c` evaluates in under `sage.cli` (a pip install) and, with `x` added, what the
 * classic script's `sage.all_cmdline` gives (the official image). Without the explicit `x`, a
 * pip install leaves `x` undefined and the image defines it.
 */
const SAGE_IMPORTS = `from sage.all import *
from sage.calculus.predefined import x
from sage.misc.sage_eval import sage_eval
from sage.repl.preparse import preparse`;

// Sage helpers for emits with no one-liner. The diagram algebras live over ZZ[delta], so a
// product that closes a loop comes back with its power of delta, printed (like an Oscar
// group-algebra element) as a basis → coefficient map for compareCombination. PowerModList(a, s/r, m): `Zmod(m)(a)` has no
// fractional-power method, so the root and the power split by hand. PrimitiveRootList(n):
// `primitive_root` gives one root, so walk its powers coprime to phi(n). And the value a
// scan compares: a closed form (`1/2*sqrt(2)`, `pi^2/6`) as its number, exact rationals and
// integers as they are.
const SAGE_PREAMBLE = `
def enumeratio_primitive_root_list(n):
    try:
        g = primitive_root(n)
    except ValueError:
        return []
    phi = euler_phi(n)
    return sorted(int(power_mod(g, k, n)) for k in range(1, phi + 1) if gcd(k, phi) == 1)

${HELD_ALIKE}
# Sage's binomial wants m or x - m an integer; otherwise it is the Gamma ratio, as ours is.
def enumeratio_binomial(x, m):
    try:
        return binomial(x, m)
    except TypeError:
        # A pole of Gamma(x + 1) over finite Gamma factors: a complex infinity, as ours.
        try:
            if ZZ(x + 1) <= 0:
                return unsigned_infinity
        except (TypeError, ValueError):
            pass
        return gamma(x + 1) / (gamma(m + 1) * gamma(x - m + 1))

# A Gaussian integer a + bi (b != 0) written as a symbolic-ring number has no gcd, divisors or
# factorization there; ZZ[I] does. Anything that is not an exact Gaussian integer comes back
# unchanged.
def enumeratio_gi(x):
    try:
        re, im = x.real(), x.imag()
        if im != 0:
            return GaussianIntegers()([ZZ(re), ZZ(im)])
    except (AttributeError, TypeError, ValueError):
        pass
    return x

def _enumeratio_is_gi(x):
    return hasattr(x, "parent") and x.parent() is GaussianIntegers()

# Gaussian integers are defined up to a unit; compute-engine and Wolfram write each in the first
# quadrant (Re > 0, Im >= 0), and so do these. The unit that took g there comes back with it.
def _enumeratio_first_quadrant(g):
    G = GaussianIntegers()
    if g == 0:
        return g, G(1)
    for k in range(4):
        u = G([0, 1]) ** k
        h = g * u
        if h.real() > 0 and h.imag() >= 0:
            return h, u
    return g, G(1)

# A Gaussian result in the first quadrant; any other value as it is.
def _enumeratio_associate(g):
    return _enumeratio_first_quadrant(g)[0] if _enumeratio_is_gi(g) else g

# Sage defines no \`%\` on ZZ[I] or on the symbolic ring. Mod is a - b * floor(a / b); over ZZ[I]
# the quotient is rounded to the nearest Gaussian integer, ties to even, as Round does.
def _enumeratio_round_half_even(x):
    n = floor(x)
    d = x - n
    return n + 1 if d > 1 / 2 or (d == 1 / 2 and n % 2 == 1) else n

def _enumeratio_mod(a, b):
    a, b = enumeratio_gi(a), enumeratio_gi(b)
    if _enumeratio_is_gi(a) or _enumeratio_is_gi(b):
        G = GaussianIntegers()
        a, b = G(a), G(b)
        z = a / b
        return a - G([_enumeratio_round_half_even(z.real()), _enumeratio_round_half_even(z.imag())]) * b
    # Sage has no remainder on the symbolic ring, and none is made up here: its own TypeError stands.
    if not (_enumeratio_is_numeric(a) and _enumeratio_is_numeric(b)):
        return a % b
    # Only integers take the integer \`%\`: for 4.0 it is centered, where Mod is a - b * floor(a / b).
    if isinstance(a, (Integer, int)) and isinstance(b, (Integer, int)):
        return a % b
    return a - b * floor(a / b)

def enumeratio_mod(a, b):
    return enumeratio_broadcast(_enumeratio_mod, a, b)

# Sage has no floor on ZZ[I] or its fraction field. Quotient of Gaussian integers is the exact quotient rounded to the
# nearest Gaussian integer in each part, ties to even (as Mod's), and floor(a / b) for anything else.
def enumeratio_quotient(a, b):
    a, b = enumeratio_gi(a), enumeratio_gi(b)
    if _enumeratio_is_gi(a) or _enumeratio_is_gi(b):
        G = GaussianIntegers()
        z = G(a) / G(b)
        return G([_enumeratio_round_half_even(z.real()), _enumeratio_round_half_even(z.imag())])
    return floor(a / b)

# A sum or product over integer bounds, as the symbolic sum of f at a symbol where Sage can form it, and else term by
# term (bernoulli(k) raises for a symbol k, an integer one included). An empty range is the identity, as ours.
def enumeratio_summation(f, a, b):
    k = SR.var("_enumeratio_k")
    try:
        return sum(f(k), k, a, b)
    except (TypeError, ValueError, RuntimeError, NotImplementedError):
        return sum([f(Integer(i)) for i in range(a, b + 1)], Integer(0))

def enumeratio_product(f, a, b):
    k = SR.var("_enumeratio_k")
    try:
        return product(f(k), k, a, b)
    except (TypeError, ValueError, RuntimeError, NotImplementedError):
        return prod([f(Integer(i)) for i in range(a, b + 1)], Integer(1))

# The continuations of the integer sequences to real and complex arguments, as the head's records state them (gamma and
# cos(pi x) forms); an integer argument is Sage's own function.
def _enumeratio_is_integral(x):
    return x in ZZ

def enumeratio_fibonacci(x):
    if _enumeratio_is_integral(x):
        return fibonacci(x)
    phi = (1 + sqrt(SR(5))) / 2
    return (phi ** x - cos(pi * x) * phi ** (-x)) / sqrt(SR(5))

def enumeratio_lucas(x):
    if _enumeratio_is_integral(x):
        return lucas_number2(x, 1, -1)
    phi = (1 + sqrt(SR(5))) / 2
    return phi ** x + cos(pi * x) * phi ** (-x)

def enumeratio_catalan(x):
    if _enumeratio_is_integral(x):
        return catalan_number(x)
    return gamma(2 * x + 1) / (gamma(x + 1) * gamma(x + 2))

def enumeratio_subfactorial(x):
    if _enumeratio_is_integral(x):
        return subfactorial(x)
    return gamma(x + 1, -1) / e

def enumeratio_double_factorial(x):
    if _enumeratio_is_integral(x):
        return Integer(x).multifactorial(2)
    return 2 ** (x / 2 + (1 - cos(pi * x)) / 4) * pi ** ((cos(pi * x) - 1) / 4) * gamma(x / 2 + 1)

# The smallest prime above x, whatever x is: above floor(x) (Sage's next_prime takes an integer).
def enumeratio_next_prime(x):
    return next_prime(floor(x))

# The valuation of an integer at a prime or integer; over the Gaussian integers where either is one.
def enumeratio_valuation(a, p):
    a, p = enumeratio_gi(a), enumeratio_gi(p)
    if _enumeratio_is_gi(a) or _enumeratio_is_gi(p):
        G = GaussianIntegers()
        return G(a).valuation(G(p))
    return Integer(a).valuation(p)

# The value of a continued fraction [a0; a1, ...]: the nested fraction, where the terms are symbols too; a last entry
# that is a list is the repeating period, and the value is the fixed point of the period's Moebius map (the root of its
# quadratic that the partial convergents approach).
def enumeratio_continued_fraction_value(terms):
    if isinstance(terms[-1], list):
        head, period = terms[:-1], terms[-1]
        y = SR.var("_enumeratio_y")
        tail = y
        for a in reversed(period):
            tail = a + 1 / tail
        roots = solve(y == tail, y)
        # The attracting fixed point: where iterating the period's map from 1 settles.
        approach = RealField(200)(1)
        for _ in range(400):
            approach = RealField(200)(tail.subs({y: approach}))
        value = min((r.rhs() for r in roots), key=lambda r: abs(N(r, 200) - approach))
        for a in reversed(head):
            value = a + 1 / value
        return value.simplify_full()
    value = terms[-1]
    for a in reversed(terms[:-1]):
        value = a + 1 / value
    return value

# sigma(n, k) sums d^k over the divisors d of n; for a negative k Sage's sigma raises, and the sum is sigma(n, -k) / n^-k.
def enumeratio_sigma(n, k):
    if k in ZZ:
        return sigma(n, -k) / n ** (-k) if k < 0 else sigma(n, k)
    # Sage's sigma takes an integer order: at any other (a rational, a symbol) it is the sum over the divisors.
    return sum([SR(d) ** k for d in divisors(n)])

# Mean, Median and Total of a matrix (a list of equal-length lists) are taken down the columns, at any depth, as ours is.
def _enumeratio_columns(f, x):
    if isinstance(x, list) and x and all(isinstance(row, list) for row in x):
        if any(len(row) != len(x[0]) for row in x):
            raise ValueError("rows of different lengths")
        return [_enumeratio_columns(f, [row[i] for row in x]) for i in range(len(x[0]))]
    return f(x)

def enumeratio_mean(x):
    return _enumeratio_columns(mean, x)

def enumeratio_median(x):
    return _enumeratio_columns(median, x)

def enumeratio_total(x):
    return _enumeratio_columns(sum, x)

# is_squarefree takes a number or a polynomial, not a symbolic expression: one is read as a polynomial over QQ in its
# variables.
def enumeratio_is_squarefree(x):
    try:
        return is_squarefree(x)
    except (TypeError, AttributeError, NotImplementedError):
        return SR(x).polynomial(QQ).is_squarefree()

# FromDigits(digits, base): a string is read in the base (0-9, then a-z), and a pair (digits, e) is the RealDigits form,
# the digits 0.d1 d2 ... times base^e.
def enumeratio_from_digits(digits, base=10):
    if isinstance(digits, str):
        return Integer(digits, base)
    if len(digits) == 2 and isinstance(digits[0], list):
        digits, e = digits
        return sum(d * base ** k for k, d in enumerate(reversed(digits))) * Integer(base) ** (e - len(digits))
    return sum(d * base ** k for k, d in enumerate(reversed(digits)))

# A path over the listed vertices, or over 1..n.
def enumeratio_path_graph(n):
    if isinstance(n, list):
        return Graph([n, list(zip(n, n[1:]))], format="vertices_and_edges")
    return enumeratio_graph(graphs.PathGraph(n))

# ChineseRemainder of residue classes: the class modulo the lcm, where the system is solvable (CRT raises where not).
def enumeratio_crt(a, b):
    m, n = a.modulus(), b.modulus()
    return Mod(CRT(a.lift(), b.lift(), m, n), lcm(m, n))

# IntegerPart truncates toward 0, each part of a complex number on its own: floor of a non-negative part, ceil of a negative.
def _enumeratio_truncate(t):
    return floor(t) if t >= 0 else ceil(t)

def enumeratio_integer_part(x):
    try:
        z = CC(x)
    except (TypeError, ValueError):
        z = None
    if z is not None and z.imag() != 0:
        return _enumeratio_truncate(SR(x).real_part()) + I * _enumeratio_truncate(SR(x).imag_part())
    return _enumeratio_truncate(x)

def _enumeratio_gcd(a, b):
    return _enumeratio_associate(gcd(enumeratio_gi(a), enumeratio_gi(b)))

def enumeratio_gcd(a, b):
    return enumeratio_broadcast(_enumeratio_gcd, a, b)

# lcm has no ZZ[I] method: a * b / gcd(a, b).
def _enumeratio_lcm(a, b):
    a, b = enumeratio_gi(a), enumeratio_gi(b)
    G = GaussianIntegers()
    if _enumeratio_is_gi(a) or _enumeratio_is_gi(b):
        a, b = G(a), G(b)
        return G(0) if a == 0 or b == 0 else _enumeratio_associate(G(a * b / gcd(a, b)))
    return lcm(a, b)

def enumeratio_lcm(a, b):
    return enumeratio_broadcast(_enumeratio_lcm, a, b)

# Divisors over ZZ[I]: each in the first quadrant, once, in order of real part then imaginary part.
def _enumeratio_divisors(n):
    n = enumeratio_gi(n)
    if not _enumeratio_is_gi(n):
        return divisors(n)
    G = GaussianIntegers()
    found = {_enumeratio_associate(G(d)) for d in divisors(n)}
    return sorted(found, key=lambda d: (d.real(), d.imag()))

def enumeratio_divisors(n):
    return enumeratio_broadcast(_enumeratio_divisors, n)

# FactorInteger lists the unit first when it is not 1 (-1 over ZZ; -1, i or -i over ZZ[I]); the
# primes of ZZ[I] sit in the first quadrant, by norm and then real part. 1 and 0 are their own factor.
def _enumeratio_factor_integer(n):
    n = enumeratio_gi(n)
    if n == 1 or n == 0:
        return [(n, 1)]
    f = factor(n)
    if not _enumeratio_is_gi(n):
        unit = f.unit()
        return ([(unit, 1)] if unit != 1 else []) + [(p, e) for p, e in f]
    unit, primes = f.unit(), []
    for p, e in f:
        q, w = _enumeratio_first_quadrant(p)
        unit = unit * w.inverse_of_unit() ** e
        primes.append((q, e))
    primes.sort(key=lambda t: (t[0].norm(), t[0].real()))
    return ([(unit, 1)] if unit != 1 else []) + primes

def enumeratio_factor_integer(n):
    return enumeratio_broadcast(_enumeratio_factor_integer, n)

# The residue Wolfram answers for an inverse modulo m: the parts in [0, m) (the sign of m) when m
# is real, else the remainder of the nearest-quotient division.
def _enumeratio_inverse_mod(a, m):
    a, m = enumeratio_gi(a), enumeratio_gi(m)
    if not (_enumeratio_is_gi(a) or _enumeratio_is_gi(m)):
        return inverse_mod(a, m) % m
    G = GaussianIntegers()
    a, m = G(a), G(m)
    r = G(inverse_mod(a, m))
    if m.imag() == 0:
        k = ZZ(m.real())
        return G([ZZ(r.real()) % k, ZZ(r.imag()) % k])
    return _enumeratio_mod(r, m)

def enumeratio_inverse_mod(a, m):
    return enumeratio_broadcast(_enumeratio_inverse_mod, a, m)

# a^e mod m by squaring, over ZZ[I] where Sage has no power_mod: a negative exponent inverts first.
# Wolfram's residue is in the sign of m (as \`%\` is), so an exponent of 0 gives 1 mod m.
def _enumeratio_power_mod(a, e, m):
    # A rational exponent s/r is the least root of x^r = a^s (the roots of enumeratio_power_mod_list), none when there is none.
    if isinstance(e, Rational) and e.denominator() != 1:
        roots = enumeratio_power_mod_list(a, e, m)
        if not roots:
            raise ValueError("no root of x^%s = %s^%s mod %s" % (e.denominator(), a, e.numerator(), m))
        return roots[0]
    a, m = enumeratio_gi(a), enumeratio_gi(m)
    if not (_enumeratio_is_gi(a) or _enumeratio_is_gi(m)):
        return power_mod(a, e, m) % m
    G = GaussianIntegers()
    a, m = G(a), G(m)
    if e < 0:
        a, e = G(_enumeratio_inverse_mod(a, m)), -e
    result, base = G(1), a
    while e > 0:
        if e % 2 == 1:
            result = G(_enumeratio_mod(result * base, m))
        base = G(_enumeratio_mod(base * base, m))
        e //= 2
    reduced = _enumeratio_mod(result, m)
    # A real residue reads like an integer's: into [0, m) in the sign of m, not centered.
    if reduced.imag() == 0 and m.imag() == 0:
        return ZZ(reduced.real()) % ZZ(m.real())
    return reduced

def enumeratio_power_mod(a, e, m):
    return enumeratio_broadcast(_enumeratio_power_mod, a, e, m)

# A number, not an expression in a variable or an unevaluated call of a function of its own (f(2)).
def _enumeratio_is_numeric(x):
    if hasattr(x, "variables") and x.variables():
        return False
    if hasattr(x, "operator"):
        from sage.symbolic.function import SymbolicFunction
        return not isinstance(x.operator(), SymbolicFunction) and all(_enumeratio_is_numeric(o) for o in x.operands())
    return True

# The bits of the least precise inexact number x holds (a float, an RR or CC element, a numeric
# leaf of an expression), or None for an exact value: an inexact operand has no more bits to give.
def _enumeratio_bits(x):
    from sage.rings.real_mpfr import RealNumber
    from sage.rings.complex_mpfr import ComplexNumber
    if isinstance(x, (float, complex)):
        return 53
    if isinstance(x, (RealNumber, ComplexNumber)):
        return x.prec()
    if not hasattr(x, "operands"):
        return None
    if x.is_numeric():
        return _enumeratio_bits(x.pyobject())
    found = [b for b in map(_enumeratio_bits, x.operands()) if b is not None]
    return min(found) if found else None

# N at the precision the value needs: Sage rounds an exact argument to 53 bits first, so cos(10^100)
# comes out wrong. Raise the precision until two evaluations agree to 2^-40; a symbolic expression
# stays as it is, as in Wolfram. The digit count only sets the starting precision, because the lanes
# compare numbers to a relative tolerance.
def _enumeratio_n(x, digits=None):
    if not _enumeratio_is_numeric(x):
        return x
    # {precision, accuracy}: the accuracy counts digits after the point, so a value of magnitude
    # 10^k has k + 1 + accuracy significant ones.
    accuracy = None
    if isinstance(digits, (list, tuple)):
        accuracy, digits = digits[1], None
    start = 53 if digits is None or digits <= 15 else int(digits * 3.33) + 20
    bits = _enumeratio_bits(x)
    if bits is not None:
        v = N(x, prec=min(start, bits))
        # Its digits are all it has, so asking for fewer does not round them away.
        digits = None
    else:
        previous = None
        for prec in (start, start * 8, start * 64):
            v = N(x, prec=prec)
            if previous is not None and abs(v - previous) <= abs(v) * 2 ** -40:
                break
            previous = v
    if accuracy is not None and v != 0:
        digits = max(int(accuracy + floor(log(abs(v), 10)) + 1), 1)
    return _enumeratio_digits(v, digits)

# A numeric value at the digits asked for (ties to even, as N does) or, with none, as a double: a
# value at thousands of bits would print in full.
def _enumeratio_digits(v, digits):
    def part(r):
        r = RealField(53)(r)
        return RealField(53)(r.str(digits=digits)) if digits is not None and digits <= 15 else r
    if hasattr(v, "imag") and v.imag() != 0:
        return ComplexField(53)(part(v.real()), part(v.imag()))
    return part(v.real() if hasattr(v, "real") else v)

def enumeratio_n(x, digits=None):
    return enumeratio_broadcast(lambda v: _enumeratio_n(v, digits), x)

# Equal as the identity ours checks: Sage's == compares forms (log(2) + log(3) == log(6) is False),
# so a difference it cannot reduce to 0 is sampled at three exact points (one positive, one negative,
# one complex) when it holds a variable, and never trusted to a simplifier that assumes reals
# (abs(x)^2 == x^2). Exact operands agree to a relative 2^-150 of their size (so exp(-200) != 0);
# an inexact operand (a float, or a float in an expression) to a relative 1e-12, as Wolfram's Equal does.
# A point where an operand is undefined is skipped; no point at all is an error, not a verdict.
def _enumeratio_at(v, point):
    return v.subs(point) if point and hasattr(v, "subs") else v

def _enumeratio_sample(j, i):
    t = QQ(8137) * i / 10000
    return [QQ(37) / 100 + t, -(QQ(19) / 10 + t), QQ(37) / 100 + t + (QQ(61) / 100 + t) * I][j]

def _enumeratio_equal(a, b):
    try:
        if bool(a == b):
            return True
    except (TypeError, ValueError):
        pass
    # Without a difference (an idele) == was the whole test.
    try:
        d = a - b
    except TypeError:
        return False
    names = d.variables() if hasattr(d, "variables") else ()
    if not names and hasattr(d, "simplify_full") and d.simplify_full() == 0:
        return True
    approximate = _enumeratio_bits(a) is not None or _enumeratio_bits(b) is not None
    agreed = []
    for j in range(3) if names else [0]:
        point = {v: _enumeratio_sample(j, i) for i, v in enumerate(names)}
        try:
            value = _enumeratio_at(d, point)
            if approximate:
                scale = max(abs(CC(_enumeratio_at(a, point))), abs(CC(_enumeratio_at(b, point))), 1e-300)
                agreed.append(abs(CC(value)) <= scale * 1e-12)
            else:
                C = ComplexField(300)
                scale = max(abs(C(N(_enumeratio_at(a, point), prec=300))), abs(C(N(_enumeratio_at(b, point), prec=300))))
                agreed.append(abs(C(N(value, prec=300))) <= scale * 2 ** -150)
        except (ArithmeticError, ValueError):
            continue
        except TypeError:
            # A difference with no variable and no numeric value (a profinite number): == was the whole test.
            if names:
                raise
            return False
    if not agreed:
        raise ValueError("no sample point could be evaluated")
    return all(agreed)

def enumeratio_equal(a, b):
    return _enumeratio_equal(a, b)

# Whether d, an expression in some variables, is zero: the simplifier proves it, else it vanishes at the sample
# points (True), or at one of them does not (False); None when no point could be evaluated. Sampled at 300 bits, a
# value vanishes when it is within 2^-150 of the size of the parts it is the difference of (2^-200 where they are
# zero), so a coefficient that is merely small is no zero. With real, the samples are real (the complex one would
# differentiate Abs and sign off the line).
def _enumeratio_vanishes(d, real=False, parts=()):
    d = SR(d)
    try:
        if bool(d.simplify_full() == 0):
            return True
    except (TypeError, ValueError, ArithmeticError):
        pass
    names = d.variables()
    C = ComplexField(300)
    seen = []
    for j in range(2 if real else 3):
        point = {v: _enumeratio_sample(j, i) for i, v in enumerate(names)}
        try:
            value = abs(C(N(_enumeratio_at(d, point), prec=300)))
            scale = max([abs(C(N(_enumeratio_at(SR(p), point), prec=300))) for p in parts] + [RealField(300)(0)])
        except (ArithmeticError, ValueError, TypeError):
            continue
        if not (value < 2 ** 1000 and scale < 2 ** 1000):
            continue
        seen.append(value <= (scale * 2 ** -150 if scale > 0 else 2 ** -200))
    return all(seen) if seen else None

# Whether two antiderivatives of the same function agree: the derivative of their difference in each variable of
# integration vanishes, and the difference itself is the same at real points of both signs, so a constant that
# depends on the side of a branch point or a jump is no constant (None), and so is a constancy not established at
# two points or more of both signs. A variable that is in neither answer decides nothing.
def enumeratio_antiderivative_agree(a, b, variables):
    try:
        a, b = SR(a), SR(b)
        free = set(a.variables()) | set(b.variables())
        if not variables or any(v not in free for v in variables):
            return None
        da, db = a, b
        for v in variables:
            da, db = diff(da, v), diff(db, v)
        decided = _enumeratio_vanishes(da - db, True, (da, db))
        if decided is not True:
            return decided
        points = [QQ(-13) / 4, QQ(-7) / 3, QQ(-1) / 2, QQ(1) / 2, QQ(7) / 3, QQ(13) / 4]
        others = sorted(free - set(variables), key=str)
        extras = [QQ(7) / 3, QQ(13) / 4, QQ(19) / 8, QQ(5) / 7]
        values = []
        signs = set()
        for k in range(len(points)):
            at = {v: points[(k + 2 * i) % len(points)] for i, v in enumerate(variables)}
            at.update({s: extras[i % 4] for i, s in enumerate(others)})
            try:
                value = complex(CC(_enumeratio_at(a - b, at)))
            except (ArithmeticError, ValueError, TypeError):
                continue
            if value == value and abs(value) != float("inf"):
                values.append(value)
                signs.add(at[variables[0]] > 0)
        if len(values) < 2 or len(signs) < 2:
            return None
        if any(abs(v - values[0]) > 1e-9 * (1 + abs(values[0])) for v in values):
            return None
        return True
    except (TypeError, ValueError, AttributeError):
        return None

def _enumeratio_at_infinity(x0):
    return bool(x0 == oo) or bool(x0 == -oo)

# The terms of expr in t = x - x0 (t = 1/x at infinity), as {power: coefficient}, or None when it is no sum of powers of t.
def _enumeratio_series_terms(expr, x, x0, t):
    try:
        e = SR(expr).subs({x: 1 / t if _enumeratio_at_infinity(x0) else x0 + t}).expand()
        return {QQ(p): c for c, p in e.coefficients(t, sparse=True)}
    except (TypeError, ValueError, AttributeError, ArithmeticError):
        return None

# The exponent of the Order term Sage's series ends in, in t = x - x0, or None.
def _enumeratio_series_order(series, x, x0, t):
    try:
        last = series.operands()[-1]
        if not str(last).startswith("Order("):
            return None
        terms = _enumeratio_series_terms(last.operands()[0], x, x0, t)
        return None if terms is None or len(terms) != 1 else next(iter(terms))
    except (TypeError, ValueError, AttributeError, ArithmeticError, IndexError):
        return None

# Whether Sage's polynomial stands for f near x0: at x0 +- 2^-40 (the other variables at fixed rationals) f and the
# polynomial differ by no more than 2^10 times the size of the polynomial and h^cut. Sage's series is silently wrong
# off an analytic function (sqrt(x), x^(3/2) come back 1 + O(x^n)); False there, None where nothing could be evaluated.
def _enumeratio_series_sound(f, polynomial, x, x0, cut):
    extras = [QQ(7) / 3, QQ(13) / 4, QQ(19) / 8, QQ(5) / 7]
    names = sorted((set(SR(f).variables()) | set(SR(polynomial).variables()) | set(SR(x0).variables())) - {x}, key=str)
    bits = max(300, int(40 * cut) + 200)
    C = ComplexField(bits)
    checked = []
    # At infinity h = 1/x, on the side of the sign of infinity.
    steps = (QQ(1) / 2 ** 40 if x0 == oo else -QQ(1) / 2 ** 40,) if _enumeratio_at_infinity(x0) else (QQ(1) / 2 ** 40, -QQ(1) / 2 ** 40)
    for h in steps:
        at = {s: extras[i % 4] for i, s in enumerate(names)}
        try:
            point = 1 / h if _enumeratio_at_infinity(x0) else SR(x0).subs(at) + h
            gap = abs(C(N(SR(f).subs(at).subs({x: point}), prec=bits)) - C(N(SR(polynomial).subs(at).subs({x: point}), prec=bits)))
            size = 1 + abs(C(N(SR(polynomial).subs(at).subs({x: point}), prec=bits)))
        except (ArithmeticError, ValueError, TypeError):
            continue
        if not (gap < 2 ** 1000):
            continue
        checked.append(gap <= 2 ** 10 * size * RealField(bits)(abs(h)) ** RealField(bits)(cut))
    return all(checked) if checked else None

# Series(f, x, x0, n): the terms through (x - x0)^n, and Sage's O-term one past. Sage's \`series\` has no expansion at
# infinity (the point is not a number to it): there f(1/t) is expanded at t = 0 and mapped back, and where Ginac cannot
# (a derivative at the pole of 1/t), Maxima's \`taylor\` answers for x > 0 (x0 = +oo) or x < 0 (x0 = -oo), which it asks
# to be assumed. A finite point Ginac cannot expand (a Laurent term in a log, a branch point) goes to \`taylor\` the same
# way. Where neither can, Sage's own error is the row's answer.
def enumeratio_series(f, x, x0, n):
    f, x0 = SR(f), SR(x0)
    n = int(n)
    first = None
    for attempt in range(2):
        try:
            if attempt == 0 and x0 in (oo, -oo):
                t = SR.var("_enumeratio_t")
                return f.subs({x: 1 / t}).series(t == 0, n + 1).subs({t: 1 / x})
            if attempt == 0:
                return f.series(x == x0, n + 1)
            if x0 not in (oo, -oo) and x0.is_infinity():
                break
            facts = [x > 0] if x0 == oo else [x < 0] if x0 == -oo else []
            for fact in facts:
                assume(fact)
            try:
                expansion = f.taylor(x, x0, n)
            finally:
                for fact in facts:
                    forget(fact)
            # Maxima answers a function it cannot expand with an expression that is no sum of powers (a rational
            # function of m, an unexpanded derivative); only a polynomial in t, through t^n, stands for a series.
            terms = _enumeratio_series_terms(expansion, x, x0, SR.var("_enumeratio_t"))
            if terms is None or any(SR(c).has(SR.var("_enumeratio_t")) or p > n for p, c in terms.items()):
                raise ValueError("taylor: no expansion in powers of the distance from the point")
            return expansion
        except (ValueError, RuntimeError, NotImplementedError, TypeError, ArithmeticError) as exc:
            first = first or exc
    raise first

# Whether Sage's series of f and our polynomial, whose own O-term claims ours_order (None when it has none), agree in
# every power below the least of Sage's own O-term and ours: what both claim. True when they do, False when a
# coefficient differs, None when the expansions aren't comparable or nothing was compared. Both must be sums of
# integer powers, and Sage's polynomial must stand for f (_enumeratio_series_sound). Sage's series is two-sided.
def enumeratio_series_agree(f, ours, x, x0, cap, ours_order):
    x0 = SR(x0)
    if x0.is_infinity() and not _enumeratio_at_infinity(x0):
        return None
    # Where Sage cannot expand at all, its own error is the row's answer.
    series = enumeratio_series(f, x, x0, cap - 1)
    try:
        t = SR.var("_enumeratio_t")
        # At infinity the expansion carries no O-term; it claims the terms before the order asked for.
        claimed = _enumeratio_series_order(series, x, x0, t)
        if claimed is None and (_enumeratio_at_infinity(x0) or "Order(" not in str(series)):
            claimed = QQ(cap)
        if claimed is None:
            return None
        cut = claimed if ours_order is None else min(claimed, QQ(ours_order))
        polynomial = series.truncate()
        a = _enumeratio_series_terms(polynomial, x, x0, t)
        b = _enumeratio_series_terms(ours, x, x0, t)
        if a is None or b is None or any(p.denominator() != 1 for p in set(a) | set(b)):
            return None
        if _enumeratio_series_sound(f, polynomial, x, x0, cut) is not True:
            return None
        compared = False
        undecided = False
        for p in sorted(set(a) | set(b)):
            if p >= cut:
                continue
            decided = _enumeratio_vanishes(a.get(p, 0) - b.get(p, 0), False, (a.get(p, 0), b.get(p, 0)))
            compared = True
            if decided is False:
                return False
            if decided is None:
                undecided = True
        return True if compared and not undecided else None
    except (TypeError, ValueError, AttributeError, NotImplementedError, ArithmeticError):
        return None

# A factorial passes an infinity through and threads over a list.
def enumeratio_factorial(n):
    return enumeratio_broadcast(lambda v: v if str(v) == "+Infinity" else factorial(v), n)

# Length counts operands: a string is an atom, a list its entries, a symbolic expression its .operands().
def enumeratio_length(x):
    if isinstance(x, str):
        return 0
    if hasattr(x, "__len__"):
        return len(x)
    if hasattr(x, "operands"):
        return len(x.operands())
    return 0

# Sign of a complex number is z / |z|, as in Wolfram; Sage leaves sgn(z) held.
def _enumeratio_sign(x):
    try:
        if _enumeratio_is_numeric(x) and x.imag() != 0:
            return x / abs(x)
    except (AttributeError, TypeError, ValueError):
        pass
    return sign(x)

def enumeratio_sign(x):
    return enumeratio_broadcast(_enumeratio_sign, x)

# Floor and Ceiling of a complex number act on its real and imaginary parts, as in Wolfram; an infinity or NaN
# passes through, where Sage raises.
def _enumeratio_round_parts(f, x):
    if str(x) in ("+Infinity", "-Infinity", "Infinity", "NaN"):
        return x
    try:
        if _enumeratio_is_numeric(x) and x.imag() != 0:
            return f(x.real()) + I * f(x.imag())
    except (AttributeError, TypeError, ValueError):
        pass
    return f(x)

def enumeratio_floor(x):
    return enumeratio_broadcast(lambda v: _enumeratio_round_parts(floor, v), x)

def enumeratio_ceil(x):
    return enumeratio_broadcast(lambda v: _enumeratio_round_parts(ceil, v), x)

# |z| is never negative: the unsigned infinity has the magnitude +Infinity.
def _enumeratio_abs(x):
    r = abs(x)
    return oo if str(r) == "Infinity" else r

def enumeratio_abs(x):
    return enumeratio_broadcast(_enumeratio_abs, x)

# The named statistics Sage computes with its own methods (sage-stats.ts), on the Sage object a carrier names.
def _enumeratio_binary_tree(x):
    return None if x == 0 else [_enumeratio_binary_tree(x[0]), _enumeratio_binary_tree(x[1])]

def _enumeratio_carrier(carrier, x):
    if carrier == "Permutation":
        return Permutation(x)
    if carrier == "IntegerPartition":
        return Partition(x)
    if carrier == "SetPartition":
        return SetPartition(x)
    if carrier == "DyckPath":
        return DyckWord(x)
    if carrier == "BinaryTree":
        return BinaryTree(_enumeratio_binary_tree(x))
    if carrier == "OrderedTree":
        return OrderedTree(x)
    raise ValueError("no Sage object for " + carrier)

${sageStatsPython()}

${SAGE_GROUPS}

# Sage numbers the vertices of its catalog graphs from 0 (or labels them with tuples or strings); ours are numbered from 1,
# in the order Sage sorts its own labels.
def enumeratio_graph(G):
    return G.relabel({v: i for i, v in enumerate(G.vertices(sort=True), 1)}, inplace=False)

def enumeratio_eulerian(n, k):
    from sage.combinat.combinat import eulerian_number
    return eulerian_number(n, k)

def enumeratio_q_factorial(n, q):
    from sage.combinat.q_analogues import q_factorial
    return q_factorial(n, q)

def enumeratio_q_pochhammer(a, q, n):
    from sage.combinat.q_analogues import q_pochhammer
    return q_pochhammer(n, a, q)

def enumeratio_stat(carrier, x, name):
    return _enumeratio_stats[(carrier, name)](_enumeratio_carrier(carrier, x))

enumeratio_ring = PolynomialRing(ZZ, "delta")
enumeratio_delta = enumeratio_ring.gen()

def _enumeratio_is_element(x):
    from sage.combinat.free_module import CombinatorialFreeModule
    return hasattr(x, "parent") and isinstance(x.parent(), CombinatorialFreeModule)

def _enumeratio_key(d):
    try:
        blocks = sorted(sorted(int(p) for p in b) for b in d)
    except TypeError:
        return str(d)
    return "Diagram({" + ",".join("{" + ",".join(map(str, b)) + "}" for b in blocks) + "})"

def _enumeratio_terms(x):
    terms = {}
    for d, c in x.monomial_coefficients().items():
        c = enumeratio_ring(c)
        for e, a in c.dict().items():
            terms[_enumeratio_key(d) + ("*delta^%d" % e if e else "")] = int(a)
    return terms

def enumeratio_diagram(blocks):
    k = max(abs(p) for b in blocks for p in b)
    return PartitionAlgebra(k, enumeratio_delta, enumeratio_ring)(blocks)

def enumeratio_element(x, A):
    if not _enumeratio_is_element(x):
        return x in A
    (d,) = x.monomial_coefficients().keys()
    keys = A.basis().keys()
    if all(len(b) == 2 and min(b) < 0 < max(b) for b in d) and "Symmetric" in type(A).__name__:
        top = {max(b): -min(b) for b in d}
        return Permutation([top[i] for i in sorted(top)]) in keys
    try:
        return SetPartition(list(d)) in keys
    except (TypeError, ValueError):
        return False

def enumeratio_partition_mobius(a, b):
    (da,), (db,) = a.monomial_coefficients().keys(), b.monomial_coefficients().keys()
    k = max(abs(p) for blk in da for p in blk)
    point = lambda p: p if p > 0 else k - p
    relabel = lambda d: SetPartition([[point(p) for p in blk] for blk in d])
    return posets.SetPartitions(2 * k).moebius_function(relabel(da), relabel(db))

# Adeles (Hertogh's package, github.com/mathehertogh/adeles): the is_* helpers Sage 10.9
# removed, revived the same way packages/symbols/arithmetic/adeles/scripts/collect-golden.py
# revives them, so ProfiniteNumber/Idele/Adele's mapped rows below can import and use it.
# Guarded: a Sage without the adeles package (a plain image, a local run) still runs
# every other mapped call; only the adeles rows would then error.
try:
    import sage.rings.number_field.number_field as _enumeratio_nf
    import sage.rings.number_field.number_field_element as _enumeratio_nfe
    import sage.rings.number_field.number_field_ideal as _enumeratio_nfi
    import sage.rings.quotient_ring as _enumeratio_qr
    from sage.rings.number_field.number_field_base import NumberField as _EnumeratioNumberField

    _enumeratio_nf.is_NumberField = lambda K: isinstance(K, _EnumeratioNumberField)
    _enumeratio_nfi.is_NumberFieldIdeal = lambda x: isinstance(x, _enumeratio_nfi.NumberFieldFractionalIdeal)
    _enumeratio_nfe.is_NumberFieldElement = lambda x: isinstance(x, _enumeratio_nfe.NumberFieldElement)
    _enumeratio_qr.is_QuotientRing = lambda x: isinstance(x, _enumeratio_qr.QuotientRing_generic)

    from adeles.all import Adeles, Ideles, Qhat  # noqa: E402
    from adeles.matrix import factor_GLQhat  # noqa: E402
except ImportError:
    pass

# Qhat/Idele/Adele are foreign objects with no str() that means what we mean -- these mirror
# collect-golden.py's own num()/profinite()/idele() conversions into our MathJSON shape, the
# same reason that script has them.
def _enumeratio_adic_int(n):
    n = int(n)
    return n if abs(n) < 2**53 else {"num": str(n)}

def _enumeratio_adic_num(x):
    x = QQ(x)
    if x.denominator() == 1:
        return _enumeratio_adic_int(x.numerator())
    return ["Rational", _enumeratio_adic_int(x.numerator()), _enumeratio_adic_int(x.denominator())]

def _enumeratio_profinite_json(z):
    if z.modulus() == 0:
        return _enumeratio_adic_num(z.value())
    return ["ProfiniteNumber", _enumeratio_adic_num(z.value()), _enumeratio_adic_num(z.modulus())]

def _enumeratio_idele_json(u):
    r = _enumeratio_adic_num(u.infinite_part()[0].center())
    if u.has_exact_finite_part():
        return ["Idele", r, _enumeratio_adic_num(u.finite_part())]
    # The units-list branch: an AdicNumeral per listed prime. AdicNumeral has no sage binding
    # (packages/symbols/arithmetic/numerals' own lane), so this branch only matters for a
    # RESULT we are printing back, never for emitting one of our own examples as sage source.
    scale, units = QQ(1), []
    for p in sorted(u.stored_primes()):
        c, n = u[p].center(), u[p].prec()
        v = c.valuation(p)
        scale *= QQ(p) ** v
        unit = c / QQ(p) ** v
        if n == Infinity:
            units.append(["AdicNumeral", int(p), _enumeratio_adic_num(unit)])
        elif n > (1 if p == 2 else 0):
            m = int(p) ** int(n)
            units.append(["AdicNumeral", int(p), int(mod(unit, m).lift()), int(n)])
    return ["Idele", r, _enumeratio_adic_num(scale), ["List", *units]]

def _enumeratio_adele_json(a):
    return ["Adele", _enumeratio_adic_num(a.infinite_part()[0].center()), _enumeratio_profinite_json(a.finite_part())]

# AdicNumeral(p, x): a profinite number x is known to the valuation of its modulus at p, so the p-adic
# carries that absolute precision; any other argument is the rational itself.
def enumeratio_adic_numeral(p, x):
    if _enumeratio_is_adeles_object(x) and hasattr(x, "modulus"):
        if x.modulus() != 0:
            return Qp(p, 60)(QQ(x.value()), absprec=QQ(x.modulus()).valuation(p))
        x = x.value()
    return Qp(p, 60)(QQ(x))

def _enumeratio_is_adeles_object(x):
    return getattr(type(x), "__module__", "").startswith("adeles.")

def _enumeratio_adeles_json(x):
    if hasattr(x, "has_exact_finite_part"):
        return _enumeratio_idele_json(x)
    if hasattr(x, "finite_part") and hasattr(x, "infinite_part"):
        return _enumeratio_adele_json(x)
    return _enumeratio_profinite_json(x)

# ProfiniteDecomposition(m, d): Hertogh's Algorithm 8.4, factor_GLQhat -- no one-liner since it
# needs the matrix built from $1's nested List first. Returns the JSON text directly (not a
# plain value) so enumeratio_value's fallthrough (a str it cannot interpret further) hands it
# back unchanged.
# A's entries are compared the way compute-engine's own leaf() (oracle-verdict.ts) reduces a
# bare Rational -- a decimal NUMBER, not a structured ["Rational", n, d] -- since the whole
# decomposition answer is one flat text comparison (compare.ts), not a per-leaf one; there is no
# tolerance step to paper over a quoted string or a stray ["Rational", ...] here. json.dumps on a
# plain int/float keeps the digits unquoted so they line up with show()'s String(x).
def _enumeratio_bare_num(x):
    import json
    x = QQ(x)
    return json.dumps(int(x)) if x.denominator() == 1 else repr(float(x))

def enumeratio_profinite_decomposition(rows, d):
    import json
    n = len(rows)
    M = matrix(Qhat, n, n, [rows[i][j] for i in range(n) for j in range(n)])
    A = factor_GLQhat(M, d)
    B = M * A.inverse().change_ring(Qhat)
    row = lambda cells: "[" + ", ".join(cells) + "]"
    b_text = row([row([json.dumps(_enumeratio_profinite_json(B[i, j])) for j in range(n)]) for i in range(n)])
    a_text = row([row([_enumeratio_bare_num(A[i, j]) for j in range(n)]) for i in range(n)])
    return row([b_text, a_text])

# A graph as the comparer reads ours (structural.ts reduceGraph): ["Graph", the vertices in order, the sorted edge keys],
# a key being the two endpoints as JSON, sorted and joined by "-" (undirected) or "a->b" (directed); parallel edges are
# one key. The tree is written as compact JSON, as ours is.
# Tuple labels (the vertices of a line graph are its edges) are numbered from 1 in the order Sage
# sorts them, as enumeratio_graph does.
def _enumeratio_graph_json(G):
    import json
    if any(isinstance(v, tuple) for v in G.vertices(sort=False)):
        G = enumeratio_graph(G)
    vertices = list(G.vertices(sort=False))
    key = lambda v: json.dumps(int(v) if isinstance(v, (int, Integer)) else str(v))
    vertices = sorted(vertices, key=lambda v: (0, int(v)) if isinstance(v, (int, Integer)) else (1, key(v)))
    keys = set()
    for a, b in ((e[0], e[1]) for e in G.edges(labels=False, sort=False)):
        keys.add(key(a) + "->" + key(b) if G.is_directed() else "-".join(sorted([key(a), key(b)])))
    return json.dumps(["Graph", [int(v) if isinstance(v, (int, Integer)) else str(v) for v in vertices], sorted(keys)], separators=(",", ":"))

def enumeratio_value(x):
    import json
    if _enumeratio_is_adeles_object(x):
        # A profinite number of modulus 0 is its rational, which ours reads as a number.
        if hasattr(x, "modulus") and not hasattr(x, "finite_part") and not hasattr(x, "has_exact_finite_part") and x.modulus() == 0:
            return str(QQ(x.value()))
        return json.dumps(_enumeratio_adeles_json(x))
    from sage.graphs.generic_graph import GenericGraph
    if isinstance(x, GenericGraph):
        return _enumeratio_graph_json(x)
    if isinstance(x, list) and x and all(_enumeratio_is_element(e) for e in x):
        return "combinations:" + json.dumps([_enumeratio_terms(e) for e in x])
    if _enumeratio_is_element(x):
        return "combination:" + json.dumps(_enumeratio_terms(x))
    if isinstance(x, list):
        return "[" + ", ".join(enumeratio_value(e) for e in x) + "]"
    if isinstance(x, tuple):
        return "(" + ", ".join(repr(e) if isinstance(e, str) else enumeratio_value(e) for e in x) + ("," if len(x) == 1 else "") + ")"
    if isinstance(x, (bool, int)):
        return str(x)
    # The infinities and NaN by the names ours uses, as PY_VALUE does for SymPy and mpmath: Sage
    # prints +oo as +Infinity and the unsigned infinity as Infinity, which text comparison
    # cannot line up with ours.
    named = {"+Infinity": "PositiveInfinity", "-Infinity": "NegativeInfinity", "Infinity": "ComplexInfinity", "NaN": "NaN"}
    if str(x) in named:
        return named[str(x)]
    # Nothing decided prints as nothing: CC(None) would be 0.0.
    if x is None:
        return "None"
    # A residue class keeps its modulus, as ours does; CC would turn it into a float.
    from sage.rings.finite_rings.integer_mod import IntegerMod_abstract
    if isinstance(x, IntegerMod_abstract):
        return "ResidueClass(%s, %s)" % (x.lift(), x.modulus())
    try:
        if x in QQ:
            return str(x)
        z = CC(x)
        if z.imag() == 0:
            re = float(z.real())
            # A held call that CC cannot evaluate (gamma(-oo)) is not a NaN: it stays as printed.
            if re != re and str(x) not in named:
                return str(x)
            if re != re or re in (float("inf"), float("-inf")):
                return named.get(str(x), "PositiveInfinity" if re > 0 else "NegativeInfinity" if re < 0 else "NaN")
            return repr(re)
        # A complex as a Python literal, which parsePython reads (as for SymPy and mpmath).
        re, im = float(z.real()), float(z.imag())
        return "(" + repr(re) + ("+" if im >= 0 else "-") + repr(abs(im)) + "j)"
    except Exception:
        return str(x)

# Sage builds the whole root list (x^2 = 0 mod 3^40 has 3^20 of them) and grows until its kernel
# is killed, so an upper bound on the count is checked first. Per prime power p^k, with
# b = p^v * u and u a unit mod p^(k - v): p^(k - ceil(k/d)) roots when v = k, none unless d
# divides v, else p^(v - v/d) times the d-th roots of u, at most gcd(d, phi(p^(k - v))) in the
# cyclic unit group (twice that at 2).
ROOTS_LISTED = 10**6

def _enumeratio_roots_bound(b, d, m):
    bound = 1
    for p, k in factor(m):
        r = Integer(b) % p**k
        v = k if r == 0 else r.valuation(p)
        if v == k:
            bound *= p**(k - ceil(k / d))
        elif v % d == 0:
            units = gcd(d, euler_phi(p**(k - v)))
            bound *= p**(v - v // d) * (2 * units if p == 2 else units)
        else:
            return 0
    return bound

def enumeratio_power_mod_list(a, s, m):
    s = QQ(s)
    base = Zmod(m)(a)
    try:
        b = base**s.numerator()
    except ZeroDivisionError:
        # x^d = a^-n with a not a unit: a^n * x^d = 1 has no solution.
        return []
    if m > 1 and _enumeratio_roots_bound(b.lift(), s.denominator(), m) > ROOTS_LISTED:
        raise ValueError("more than %d roots to list" % ROOTS_LISTED)
    return sorted(int(x) for x in b.nth_root(s.denominator(), all=True))

def _enumeratio_flatten(x):
    if isinstance(x, (list, tuple)):
        out = []
        for e in x:
            out.extend(_enumeratio_flatten(e))
        return out
    return [x]

def enumeratio_max(*args):
    return max(_enumeratio_flatten(list(args)))

def enumeratio_min(*args):
    return min(_enumeratio_flatten(list(args)))

# Sage's own version of the SymPy helper above (run.ts, SYMPY_PREAMBLE): simplify_full() of
# the difference proves agreement outright when it can, else the fixed-rational trials decide.
def enumeratio_symbolic_agree(a, b, trials):
    # Lists agree element by element: False if any pair is, True only if every pair is.
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return False
        verdicts = []
        for i in range(len(a)):
            sub = []
            for trial in trials:
                try:
                    sub.append(None if trial is None else (trial[0][i], trial[1][i]))
                except (TypeError, IndexError):
                    sub.append(None)
            verdicts.append(enumeratio_symbolic_agree(a[i], b[i], sub))
        if any(v is False for v in verdicts):
            return False
        return True if all(v is True for v in verdicts) else None
    # A list is never a scalar: a shape mismatch is a disagreement, not an undecided pair.
    if isinstance(a, list) != isinstance(b, list):
        return False
    try:
        d = (a - b).simplify_full()
        if bool(d == 0):
            return True
    except (TypeError, ValueError, AttributeError):
        pass
    results = []
    for trial in trials:
        if trial is None:
            continue
        ta, tb = trial
        try:
            va, vb = CC(ta), CC(tb)
        except (TypeError, ValueError):
            continue
        # Relative to the larger value, as agreementBound reads it, so a tiny value is held to its own digits.
        results.append(abs(va - vb) <= 1e-9 * max(abs(va), abs(vb)))
    return all(results) if results else None
`;

/** mpmath at 30 digits, plus `enumeratio_n(thunk, d)`: N(x, d) evaluates the thunk at d + 20 digits and answers the
 * value rounded to d, as text a scan compares digit for digit; and `enumeratio_hyperreg`, a regularized pFq
 * (divided by the gamma of each lower parameter) by its limit where a lower parameter is a pole. */
export const MPMATH_PREAMBLE = `from mpmath import *
mp.dps = 30
${PY_VALUE}
${PY_BROADCAST}
def enumeratio_pow(a, b):
    if isinstance(a, int) and isinstance(b, int) and b < 0:
        return mpmathify(a) ** b
    return a ** b

def enumeratio_round(x, d):
    if isinstance(x, list):
        return [enumeratio_round(e, d) for e in x]
    if isinstance(x, type(pi)):
        x = +x
    if isinstance(x, mpf) and isfinite(x):
        return nstr(x, d, strip_zeros=False)
    if isinstance(x, mpc) and isfinite(x.real) and isfinite(x.imag):
        return "(" + nstr(x.real, d, strip_zeros=False) + ("-" if x.imag < 0 else "+") + nstr(abs(x.imag), d, strip_zeros=False) + "j)"
    return x

# PolyLog and LerchPhi lose digits near |z| = 1 (Li_(1/2)(1 - 1e-12) at 30 and at 40 digits differ in the
# 20th), so a row there is ground truth only when a second, higher precision agrees with it to
# _enumeratio_convergence_digits significant digits of the whole value (a small part of a complex value is
# not held to its own digits). Otherwise the item raises Unconverged and the scan records no answer.
# Other heads are not evaluated twice.
_enumeratio_convergence_digits = 25
_enumeratio_convergence_extra_dps = 20
_enumeratio_checked_heads = ("polylog", "lerchphi")
_enumeratio_check = False

def _enumeratio_agree(a, b, digits):
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_enumeratio_agree(x, y, digits) for x, y in zip(a, b))
    if isinstance(a, (mpf, mpc)) and isinstance(b, (mpf, mpc)):
        if not (isfinite(a) and isfinite(b)):
            return True
        with workdps(max(mp.dps, digits) + 10):
            return abs(a - b) <= max(abs(a), abs(b)) * mpf(10) ** (-digits)
    return True

def enumeratio_checked(src, ns):
    global _enumeratio_check
    v = eval(src, ns)
    low = src.lower()
    if not any(h in low for h in _enumeratio_checked_heads):
        return v
    _enumeratio_check = True
    try:
        with workdps(mp.dps + _enumeratio_convergence_extra_dps):
            w = eval(src, dict(ns))
    finally:
        _enumeratio_check = False
    if not _enumeratio_agree(v, w, _enumeratio_convergence_digits):
        raise ArithmeticError("Unconverged: precisions " + str(mp.dps) + " and " + str(mp.dps + _enumeratio_convergence_extra_dps) + " differ before " + str(_enumeratio_convergence_digits) + " digits")
    return v

def enumeratio_n(thunk, d):
    if not isinstance(d, (int, float)):
        return thunk()
    d = int(d)
    with workdps(max(d, 15) + 20):
        v = thunk()
    if _enumeratio_check:
        with workdps(max(d, 15) + 40):
            w = thunk()
        if not _enumeratio_agree(v, w, d + 5):
            raise ArithmeticError("Unconverged: " + str(max(d, 15) + 20) + " and " + str(max(d, 15) + 40) + " digits differ before digit " + str(d + 5))
    with workdps(max(d, 15) + 20):
        return enumeratio_round(v, d)

# The whole expression at the precision of its widest nested N(x, d), so a bare constant beside it is not a double.
def enumeratio_at(thunk, d):
    with workdps(int(d) + 25):
        return thunk()

# N(x, d) below another call: the number rounded to d significant digits, not its text.
def enumeratio_nround(thunk, d):
    d = int(d)
    with workdps(max(d, 15) + 20):
        v = _enumeratio_force(thunk())
    return _enumeratio_nround(v, d)

# A bare constant (pi, e) is lazy: evaluate it at the working precision, not the caller's 53 bits.
def _enumeratio_force(v):
    if isinstance(v, list):
        return [_enumeratio_force(e) for e in v]
    return +v if isinstance(v, type(pi)) else v

def _enumeratio_nround(v, d):
    if isinstance(v, list):
        return [_enumeratio_nround(e, d) for e in v]
    with workdps(max(d, 15) + 5):
        if isinstance(v, mpf) and isfinite(v):
            return mpf(nstr(v, d, strip_zeros=False))
        if isinstance(v, mpc) and isfinite(v.real) and isfinite(v.imag):
            return mpc(nstr(v.real, d, strip_zeros=False), nstr(v.imag, d, strip_zeros=False))
    return v

# Inverse regularized Gamma/Beta by bisection on a log scale, so a root far below or above 1 (or a
# beta root within an epsilon of 1) keeps its relative digits: no start, no derivative, no cap that
# declines. A beta root is x = exp(-exp(t)) for s <= 1/2, else 1 - y with I_y(b, a) = 1 - s.
def _enumeratio_root(g):
    lo, hi = mpf(-1), mpf(1)
    glo, ghi = g(lo), g(hi)
    for _ in range(80):
        if (glo < 0) != (ghi < 0):
            break
        lo, hi = lo * 2, hi * 2
        glo, ghi = g(lo), g(hi)
    if (glo < 0) == (ghi < 0):
        raise ValueError("no root bracketed")
    for _ in range(int(mp.prec) + 200):
        mid = (lo + hi) / 2
        gm = g(mid)
        if (gm < 0) == (glo < 0):
            lo, glo = mid, gm
        else:
            hi = mid
        if hi - lo < mpf(2) ** (8 - mp.prec) * max(1, abs(lo)):
            break
    return (lo + hi) / 2

def enumeratio_inverse_gamma_regularized(a, s):
    a, s = mpf(a), mpf(s)
    if s == 0:
        return inf
    if s == 1:
        return mpf(0)
    if not 0 < s < 1:
        raise ValueError("s outside [0, 1]")
    if s <= mpf(1) / 2:
        return exp(_enumeratio_root(lambda u: log(gammainc(a, exp(u), inf, regularized=True)) - log(s)))
    return exp(_enumeratio_root(lambda u: log(gammainc(a, 0, exp(u), regularized=True)) - log(1 - s)))

def enumeratio_inverse_beta_regularized(s, a, b):
    s, a, b = mpf(s), mpf(a), mpf(b)
    if s == 0 or s == 1:
        return s
    if not 0 < s < 1:
        raise ValueError("s outside [0, 1]")
    if s <= mpf(1) / 2:
        return exp(-exp(_enumeratio_root(lambda t: log(betainc(a, b, 0, exp(-exp(t)), regularized=True)) - log(s))))
    return 1 - exp(-exp(_enumeratio_root(lambda t: log(betainc(b, a, 0, exp(-exp(t)), regularized=True)) - log(1 - s))))

# hypercomb cannot certify an exact zero, which z = 0 gives at a nonpositive-integer lower parameter
# (1 / Gamma vanishes there); at z = 0 the series is its first term, 1 / (Gamma(b1) ... Gamma(bq)).
def enumeratio_hyperreg(a, b, z):
    n = len(a)
    if mpmathify(z) == 0:
        return fprod(rgamma(x) for x in b)
    return hypercomb(lambda *p: [([], [], [], list(p[n:-1]), list(p[:n]), list(p[n:-1]), p[-1])], list(a) + list(b) + [z])

# mpmath's chebyt and chebyu sum a hypergeometric series that does not settle for a high degree (T_100000(2.5e-6),
# T_100000(2.5)) or at a value that is exactly 0 (U_2(1/2)). On a real x the closed form is exact, taken at digits
# for the angle's size: T_n = cos(n acos x), U_n = sin((n + 1) acos x) / sqrt(1 - x^2) inside [-1, 1], and
# T_n = cosh(n acosh x), U_n = sinh((n + 1) acosh x) / sqrt(x^2 - 1) past 1, with T_n(-x) = (-1)^n T_n(x).
def _enumeratio_chebyshev(second, n, x):
    try:
        return chebyu(n, x) if second else chebyt(n, x)
    except (ValueError, mp.NoConvergence):
        if n != int(n) or n < 0 or not isinstance(x, (int, float, mpf)) or not isfinite(x):
            raise
        n = int(n)
        with workdps(mp.dps + len(str(n)) + 20):
            x = mpmathify(x)
            sign = 1
            if x < -1:
                x, sign = -x, (-1) ** n
            if abs(x) == 1:
                return +(sign * ((n + 1) * x ** n if second else x ** n))
            if abs(x) < 1:
                angle = acos(x)
                return +(sin((n + 1) * angle) / sqrt(1 - x * x) if second else cos(n * angle))
            angle = acosh(x)
            return +(sign * (sinh((n + 1) * angle) / sqrt(x * x - 1) if second else cosh(n * angle)))

def enumeratio_chebyt(n, x):
    return _enumeratio_chebyshev(False, n, x)

def enumeratio_chebyu(n, x):
    return _enumeratio_chebyshev(True, n, x)

# mpmath's laguerre fails the same way where the polynomial is exactly zero (L_1(1)): its explicit sum, at extra digits.
def enumeratio_laguerre(n, a, x):
    try:
        return laguerre(n, a, x)
    except ValueError:
        if n != int(n) or n < 0:
            raise
        n = int(n)
        with workdps(mp.dps + 3 * n + 20):
            total = fsum(binomial(n + a, n - k) * (-mpmathify(x)) ** k / factorial(k) for k in range(n + 1))
        return +total
`;

export interface Prelude {
  readonly binary: string;
  readonly preamble: string;
  readonly evaluate?: (source: string) => string;
  readonly printer?: string;
  readonly project?: string;
}

/**
 * What a program for `system` has to start with so emitted sources mean what they mean in a
 * scan: imports, helpers and value printers. `evaluate` wraps a source string for the Python
 * family (Sage's preparser only runs through `sage_eval`); `printer` names the printer the scan
 * compares with. For the benchmark harnesses (`@notatio/bench`), which must run the same
 * sources the same way.
 */
export function preludeFor(system: System): Prelude {
  switch (system) {
    case "wolfram":
      return { binary: "wolframscript", preamble: "" };
    case "combinatorica":
      return { binary: "wolframscript", preamble: COMBINATORICA_PREAMBLE };
    case "sympy":
      return {
        binary: "python3",
        preamble: `${SYMPY_IMPORT}\n${SYMPY_PREAMBLE}\n${PY_VALUE}\n${PY_BROADCAST}`,
        printer: "enumeratio_value",
      };
    case "mpmath":
      return {
        binary: "python3",
        preamble: MPMATH_PREAMBLE,
        evaluate: (src) => `enumeratio_checked(${src}, globals())`,
        printer: "enumeratio_value",
      };
    case "sage":
      return {
        binary: "sage",
        preamble: `${SAGE_IMPORTS}\n${SAGE_PREAMBLE}\n${PY_BROADCAST}`,
        evaluate: (src) => `eval(preparse(${src}), globals())`,
        printer: "enumeratio_value",
      };
    case "oscar":
      return {
        binary: "julia",
        preamble: juliaHeader("Oscar", join(local("oscar"), "preamble.jl")),
        printer: "show_oracle",
        project: local("oscar"),
      };
    case "julia":
      return {
        binary: "julia",
        preamble: juliaHeader("Nemo, Combinatorics", join(local("julia"), "preamble.jl")),
        printer: "show_oracle",
        project: local("julia"),
      };
    case "mathlib4":
      return {
        binary: "lake",
        preamble: [...LEAN_IMPORTS.map((module) => `import ${module}`), "open Nat"].join("\n"),
      };
    case "rust":
      return { binary: "cargo", preamble: RUST_HEADER.join("\n"), project: local("rust") };
    default:
      throw new Error("unreachable: System is exhaustive above");
  }
}

export interface RunOptions {
  /** Epoch ms after which the items not yet started are answered `TimeoutError`, not run. */
  readonly deadline?: number;
  /** Seconds one item may run before it counts as an error (default `ITEM_SECONDS`). */
  readonly itemSeconds?: number;
  /** Runs one batch in place of the system's kernel; for tests. */
  readonly batchRunner?: (sources: readonly string[]) => Promise<Result[]>;
}

/** Extra kernel runs one batch may spend bisecting a whole-batch failure: a full bisect of
 * `BATCH` items with one poison item takes about 2 * log2(BATCH) = 12. Past the cap the
 * remaining chunk is reported failed as a whole. */
export const MAX_BISECT_RUNS = 24;

/** Bisect runs one whole `runIn` lane may spend, so a systemic failure that looks like a
 * watchdog kill can't cost `MAX_BISECT_RUNS` for every batch. */
export const MAX_LANE_BISECT_RUNS = 60;

const reasonOf = (r: Result | undefined): string | undefined => (r !== undefined && "error" in r ? r.error : undefined);

/** Run a batch; if the watchdog killed the kernel before it printed anything, run its halves
 * separately so only the chunk holding the culprit errors. A chunk of one is final. A head
 * half that fails entirely for the parent's own reason points at a systemic cause, and a head
 * that died partway leaves a tail `runIn` would discard: neither runs the tail. */
async function runBisecting(
  run: (sources: readonly string[]) => Promise<Result[]>,
  sources: readonly string[],
  budget: { runs: number; lane: { runs: number } },
  deadline: number | undefined,
): Promise<Result[]> {
  const results = await run(sources);
  const lost = sources.length > 1 && results.length > 0 && results.every((r) => BATCH_FAILURES.has(r));
  if (!lost || budget.runs < 2 || budget.lane.runs < 2 || (deadline !== undefined && Date.now() > deadline)) {
    return results;
  }
  budget.runs -= 2;
  budget.lane.runs -= 2;
  const mid = Math.ceil(sources.length / 2);
  const head = await runBisecting(run, sources.slice(0, mid), budget, deadline);
  const rest = sources.length - mid;
  if (head.some((r) => reasonOf(r) === "no output")) return [...head, ...noOutput(rest)];
  const parent = reasonOf(results[0]) as string;
  if (head.length > 1 && head.every((r) => reasonOf(r) === parent)) {
    return [...head, ...Array.from({ length: rest }, () => ({ error: parent }))];
  }
  const tail = await runBisecting(run, sources.slice(mid), budget, deadline);
  return [...head, ...tail];
}

/** Seconds between progress lines on stderr, so a stalled lane is visible in a CI log. */
const PROGRESS_SECONDS = 30;

export async function runIn(system: System, sources: readonly string[], options: RunOptions = {}): Promise<Result[]> {
  const results: Result[] = [];
  const lane = { runs: MAX_LANE_BISECT_RUNS };
  let start = 0;
  const began = Date.now();
  let reported = began;
  while (start < sources.length) {
    if (options.deadline !== undefined && Date.now() > options.deadline) {
      const spent = { error: "TimeoutError: lane budget spent" };
      while (results.length < sources.length) results.push(spent);
      break;
    }
    const itemSeconds = options.itemSeconds ?? ITEM_SECONDS;
    const run = options.batchRunner ?? ((chunk: readonly string[]) => runBatch(system, chunk, itemSeconds));
    const batch = await runBisecting(
      run,
      sources.slice(start, start + BATCH),
      { runs: MAX_BISECT_RUNS, lane },
      options.deadline,
    );
    // A kernel that died mid-batch leaves "no output" after the item that killed it.
    const lost = batch.findIndex((r) => "error" in r && r.error === "no output");
    // Nothing came back at all: count the first item as the culprit and move past it.
    const kept = lost === 0 ? [{ error: "kernel died before answering" }] : lost > 0 ? batch.slice(0, lost) : batch;
    results.push(...kept);
    start += kept.length;
    if (Date.now() - reported >= PROGRESS_SECONDS * 1000 || start >= sources.length) {
      reported = Date.now();
      process.stderr.write(`${system}: ${start}/${sources.length} (${Math.round((reported - began) / 1000)}s)\n`);
    }
  }
  return results;
}

function runBatch(system: System, sources: readonly string[], itemSeconds: number): Promise<Result[]> {
  switch (system) {
    case "wolfram":
      return runWolfram(sources, itemSeconds);
    case "combinatorica":
      return runWolfram(sources, itemSeconds, COMBINATORICA_PREAMBLE);
    case "sympy":
      return runPython(
        sources,
        "python3",
        `${SYMPY_IMPORT}\n${SYMPY_PREAMBLE}\n${PY_VALUE}\n${PY_BROADCAST}`,
        "batch.py",
        undefined,
        "enumeratio_value",
        itemSeconds,
      );
    case "mpmath":
      return runPython(
        sources,
        "python3",
        MPMATH_PREAMBLE,
        "batch.py",
        (src, ns) => `enumeratio_checked(${src}, ${ns})`,
        "enumeratio_value",
        itemSeconds,
      );
    case "sage":
      // A `.sage` file is preparsed as `sage -c` was. The preparsed source is evaluated
      // with the per-item ns as its globals (copied from the module globals snapshotted right
      // after the preamble runs): SAGE_PREAMBLE's helpers are visible, including inside a
      // lambda, which `sage_eval(locals=...)` hides them from, and the batch loop's own
      // bookkeeping names are not.
      return runPython(
        sources,
        "sage",
        `${SAGE_IMPORTS}\n${SAGE_PREAMBLE}\n${PY_BROADCAST}`,
        "batch.sage",
        (src, ns) => `eval(preparse(${src}), ${ns})`,
        "enumeratio_value",
        itemSeconds,
      );
    case "oscar":
      return runJulia(sources, "oscar", "Oscar", join(local("oscar"), "preamble.jl"), itemSeconds);
    case "julia":
      return runJulia(sources, "julia", "Nemo, Combinatorics", join(local("julia"), "preamble.jl"), itemSeconds);
    case "mathlib4":
      return runLean(sources, itemSeconds);
    case "rust":
      return runRust(sources);
    default:
      throw new Error("unreachable: System is exhaustive above");
  }
}
