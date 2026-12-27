import { type Bounds, runBounded, runWolframKernel } from "@notatio/utils/bounded";

/** What one wolframscript run amounts to. A kernel that never answered (the license caps concurrent
 * kernels, or has lapsed) is unavailable, not a wrong answer. */
export type KernelRun = { stdout: string | null; stderr?: string | null; error?: Error; timedOut?: boolean };

const KERNEL_REFUSED =
  /connection closed by wolframkernel|kernel limit|too many kernels|could not (?:start|launch|connect)|no (?:available )?kernels?|licen[cs]e|activat|password/i;

export function kernelUnavailable(run: KernelRun): boolean {
  if (run.timedOut || run.error) return true;
  if (!run.stdout?.trim()) return true;
  return KERNEL_REFUSED.test(run.stdout) || KERNEL_REFUSED.test(run.stderr ?? "");
}

/** Thrown rather than returned: a kernel that cannot answer has no per-item errors and no records. */
export class WolframUnavailable extends Error {
  override readonly name = "WolframUnavailable";
  constructor(detail: string) {
    super(`Wolfram kernel unavailable: ${detail.trim().slice(0, 200) || "no output"}`);
  }
}

const PROBE = 'Print["kernel ", 6*7]';
const PROBE_SECONDS = 120;

/** Throws unless a kernel evaluates a probe now. Only the computed line counts: a working kernel
 * may print a licence warning beside it, and an unusable one may exit 0 with a message. */
export async function requireWolframKernel(): Promise<void> {
  let detail: string;
  try {
    const run = await runBounded("wolframscript", ["-code", PROBE], { timeoutMs: PROBE_SECONDS * 1000 });
    if (run.killed === undefined && run.stdout.includes("kernel 42")) return;
    detail = run.killed === undefined ? run.stdout.trim() || run.stderr : `probe killed (${run.killed})`;
  } catch (error) {
    detail = String(error);
  }
  throw new WolframUnavailable(detail);
}

/** For a run that printed no answer: throws if `said` is a refusal, or a probe gets none either.
 * Returns if the kernel works, so the failure was the program's own. */
export async function requireKernelAfterSilence(said: string): Promise<void> {
  if (KERNEL_REFUSED.test(said)) throw new WolframUnavailable(said);
  await requireWolframKernel();
}

/** `runWolframKernel` for a script that writes what it reads: probes first, and throws, so
 * nothing is written, unless the output holds a line `answer` matches. */
export async function readFromWolfram(program: string, answer: RegExp, bounds: Bounds = {}): Promise<string> {
  await requireWolframKernel();
  const out = await runWolframKernel(program, bounds);
  if (answer.test(out)) return out;
  await requireKernelAfterSilence(out);
  throw new Error(`Wolfram printed no answer: ${out.trim().slice(0, 200) || "no output"}`);
}
