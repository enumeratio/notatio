// A cell over a Greek variable on the page's route: the site's kernel reads a request through a library
// registry, which hands a symbol outside ASCII on as `{ sym }`, so every reader of its input takes both spellings.

import type { ComputeEngine } from "@cortex-js/compute-engine";
import { startSessionWorker, type EvaluateResponse } from "@notatio/evaluation/session-worker-core";
import type { Registry } from "@notatio/manifest";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { NOTEBOOK_KERNEL } from "../src/kernel-host.ts";
import type { CompiledPlot } from "../src/plot-compile.ts";

interface Scope {
  onmessage?: (event: { data: unknown }) => void;
}

afterEach(() => vi.unstubAllGlobals());

const NO_LIBRARIES: Registry<ComputeEngine> = { resolve: () => undefined };

async function session(): Promise<(request: object) => Promise<EvaluateResponse>> {
  const waiting = new Map<number, (response: EvaluateResponse) => void>();
  let connected: () => void = () => {};
  const ready = new Promise<void>((resolve) => (connected = resolve));
  vi.stubGlobal("postMessage", (message: { kind?: string }) => {
    if (message.kind === "connected") connected();
    else if (message.kind === "result") waiting.get((message as EvaluateResponse).id)?.(message as EvaluateResponse);
  });
  startSessionWorker(undefined, { catalogue: [], libraries: NO_LIBRARIES, ...NOTEBOOK_KERNEL });
  const scope = globalThis as unknown as Scope;
  scope.onmessage?.({ data: {} });
  await ready;
  let next = 0;
  return (request) =>
    new Promise((resolve) => {
      const id = ++next;
      waiting.set(id, resolve);
      scope.onmessage?.({ data: { id, ...request } });
    });
}

const cell = (text: string) => ({ source: { text, format: "epsil" }, session: "nb" });

test("θ := 2 binds in the notebook's scope, and θ + 1 reads it", async () => {
  const ask = await session();
  const bound = await ask(cell("θ := 2"));
  expect({ ok: bound.ok, error: bound.error }).toEqual({ ok: true, error: undefined });
  const read = await ask(cell("θ + 1"));
  expect(read.json).toBe(3);
  // The name is claimed in the notebook's own scope, so another notebook doesn't see it.
  const other = await ask({ source: { text: "θ + 1", format: "epsil" }, session: "other" });
  expect(other.json).not.toBe(3);
});

test("Sum and Table over θ", async () => {
  const ask = await session();
  expect((await ask(cell("Sum(θ^2, (θ, 1, 3))"))).json).toBe(14);
  // Table is lazy: its answer is the recipe, the same one an ASCII name gives.
  const greek = (await ask(cell("Table(θ, (θ, 1, 3))"))).json;
  const ascii = (await ask(cell("Table(x, (x, 1, 3))"))).json;
  expect(JSON.stringify(greek).replaceAll("θ", "x").replaceAll('{"sym":"x"}', '"x"')).toBe(
    JSON.stringify(ascii).replaceAll('{"sym":"x"}', '"x"'),
  );
});

test("a plot of sin(θ) over θ compiles to code", async () => {
  const ask = await session();
  const answer = await ask({
    source: { text: "Sin(θ)", format: "epsil" },
    compile: { target: "javascript", each: true },
  });
  expect(answer.ok).toBe(true);
  const compiled = answer.compiled as CompiledPlot;
  expect(compiled.items.map((item) => item.code !== undefined)).toEqual([true]);
  expect(compiled.unknowns).toEqual(["θ"]);
});
