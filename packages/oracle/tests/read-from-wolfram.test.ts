import { beforeEach, expect, test, vi } from "vite-plus/test";
import { readFromWolfram, WolframUnavailable } from "../src/kernel-availability.ts";

type Run = { stdout: string; stderr: string; code: number; peakMb: number };

const { runBounded, runWolframKernel } = vi.hoisted(() => ({
  runBounded: vi.fn<(...args: unknown[]) => Promise<Run>>(),
  runWolframKernel: vi.fn<(...args: unknown[]) => Promise<string>>(),
}));
vi.mock("@notatio/utils/bounded", () => ({ runBounded, runWolframKernel }));

const probe = (stdout: string): Run => ({ stdout, stderr: "", code: 0, peakMb: 1 });
const ANSWER = /^heads=/m;
beforeEach(() => {
  runBounded.mockReset();
  runWolframKernel.mockReset();
});

test.each(["", "Your Wolfram Engine license has expired.\n"])("a probe answering %j runs no program", async (said) => {
  runBounded.mockResolvedValue(probe(said));
  await expect(readFromWolfram("1", ANSWER)).rejects.toThrow(WolframUnavailable);
  expect(runWolframKernel).not.toHaveBeenCalled();
});

test.each(["", "Your Wolfram Engine license has expired.\n"])("a program answering %j is not read", async (said) => {
  runBounded.mockResolvedValueOnce(probe("kernel 42\n")).mockResolvedValue(probe(said));
  runWolframKernel.mockResolvedValue(said);
  await expect(readFromWolfram("1", ANSWER)).rejects.toThrow(WolframUnavailable);
});

test("a working kernel's silent program is its own failure", async () => {
  runBounded.mockResolvedValue(probe("kernel 42\n"));
  runWolframKernel.mockResolvedValue("");
  await expect(readFromWolfram("1", ANSWER)).rejects.toThrow("printed no answer");
});

test("an answer comes back, licence names and all", async () => {
  runBounded.mockResolvedValue(probe("kernel 42\n"));
  runWolframKernel.mockResolvedValue("heads=LicenseEntitlementObject\n");
  expect(await readFromWolfram("1", ANSWER)).toBe("heads=LicenseEntitlementObject\n");
});
