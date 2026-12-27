import { beforeEach, expect, test, vi } from "vite-plus/test";
import { WolframUnavailable } from "../src/kernel-availability.ts";
import { runIn } from "../src/run.ts";
import { fetchWolframData, wolframDataNames } from "../src/wolfram-data.ts";

type Run = { stdout: string; stderr: string; code: number; peakMb: number };

const { runBounded } = vi.hoisted(() => ({ runBounded: vi.fn<(...args: unknown[]) => Promise<Run>>() }));
vi.mock("@notatio/utils/bounded", async (original) => ({
  ...(await original<typeof import("@notatio/utils/bounded")>()),
  runBounded,
}));

const run = (stdout: string, code = 0, stderr = ""): Run => ({ stdout, stderr, code, peakMb: 1 });
beforeEach(() => void runBounded.mockReset());

const SILENT: readonly [string, Run][] = [
  ["empty output", run("")],
  ["a licence message", run("Your Wolfram Engine license has expired.\n")],
  ["an activation message", run("The Wolfram Engine is not activated.\n")],
  ["a password prompt", run("Please enter your password:\n")],
  ["a bad exit", run("", 1, "cannot open kernel")],
];

for (const [name, answer] of SILENT) {
  test(`${name} stops a Wolfram scan and a data fetch`, async () => {
    runBounded.mockResolvedValue(answer);
    for (const system of ["wolfram", "combinatorica"] as const) {
      await expect(runIn(system, ["1", "2"])).rejects.toThrow(WolframUnavailable);
    }
    await expect(wolframDataNames("language")).rejects.toThrow("Wolfram kernel unavailable");
    await expect(fetchWolframData("language", ["Sin"])).rejects.toThrow(WolframUnavailable);
  });
}

test("a missing wolframscript is unavailable", async () => {
  runBounded.mockRejectedValue(new Error("spawn wolframscript ENOENT"));
  await expect(runIn("wolfram", ["1"])).rejects.toThrow(WolframUnavailable);
});

test("a batch a working kernel dies on stays a per-item error", async () => {
  runBounded.mockResolvedValueOnce(run("", 1, "crash")).mockResolvedValueOnce(run("kernel 42\n"));
  const [result] = await runIn("wolfram", ["1"]);
  expect(result).toEqual({ error: "wolframscript: exit 1: crash" });
});

test("a working kernel that prints no records is an error, not an empty fetch", async () => {
  runBounded.mockResolvedValueOnce(run("")).mockResolvedValueOnce(run("kernel 42\n"));
  await expect(fetchWolframData("language", ["Sin"])).rejects.toThrow("returned no records");
});

test("an answered batch is not probed", async () => {
  runBounded.mockResolvedValue(run("<<1>>2\n"));
  expect(await runIn("wolfram", ["1+1"])).toEqual([{ value: "2" }]);
  expect(runBounded).toHaveBeenCalledTimes(1);
});
