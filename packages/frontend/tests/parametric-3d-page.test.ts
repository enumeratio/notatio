// The sources a surface plan hands the page to compile, taken through the page's compile path: the worker
// kernel (`startSessionWorker` with `NOTEBOOK_KERNEL`, run in this process as `kernel-ce0187.test.ts` does).
// A generated name outside ASCII (`θ`) printed or parsed differently on the page than in Node and compiled
// as a string, so a plan's sources are ASCII, and each Revolution form (pair and plain) compiles to
// three samplers there.

import { startSessionWorker, type EvaluateResponse } from "@notatio/evaluation/session-worker-core";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { NOTEBOOK_KERNEL } from "../src/kernel-host.ts";
import type { CompiledPlot } from "../src/plot-compile.ts";
import { loadCompiled, surfacePlanOf } from "../src/plot-sample.ts";
import { graphics3dOfText } from "../src/symbols.ts";

interface Scope {
  onmessage: ((event: { data: unknown }) => void) | null;
}

afterEach(() => vi.unstubAllGlobals());

async function session(): Promise<(request: object) => Promise<EvaluateResponse>> {
  const waiting = new Map<number, (response: EvaluateResponse) => void>();
  let connected: () => void = () => {};
  const ready = new Promise<void>((resolve) => (connected = resolve));
  vi.stubGlobal("postMessage", (message: EvaluateResponse | { kind: "connected" }) => {
    if (message.kind === "connected") connected();
    else if (message.kind === "result") waiting.get((message as EvaluateResponse).id)?.(message as EvaluateResponse);
  });
  startSessionWorker(undefined, { catalogue: [], ...NOTEBOOK_KERNEL });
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

const CALLS: readonly (readonly [string, string])[] = [
  ["RevolutionPlot3D", "RevolutionPlot3D(t^2, (t, 0, 1.5))"],
  ["RevolutionPlot3D", "RevolutionPlot3D((1 + Sin(2*t)/3 + t/6, t), (t, 0, 3))"],
  ["RevolutionPlot3D", "RevolutionPlot3D((1/Cosh(t), t - Tanh(t)), (t, 0, 3))"],
  ["RevolutionPlot3D", "RevolutionPlot3D((1/t, t), (t, 1, 5))"],
  ["RevolutionPlot3D", "RevolutionPlot3D(Cos(t), (t, 0, 2), (a, 0, 3*Pi/2))"],
  ["SphericalPlot3D", "SphericalPlot3D(1, t, p)"],
  ["SphericalPlot3D", "SphericalPlot3D(1 + Sin(4*t)*Sin(3*p)/6, (t, 0, Pi), (p, 0, 2*Pi))"],
];

const GREEK: readonly (readonly [string, string])[] = [
  ["SphericalPlot3D", "SphericalPlot3D(1, (θ, 0, Pi), (φ, 0, 2*Pi))"],
  ["RevolutionPlot3D", "RevolutionPlot3D(Sin(t), (t, 0, Pi), (θ, 0, 2*Pi))"],
];

test.each(GREEK)("%s: %s keeps the user's Greek names through the page's kernel", async (head, text) => {
  const plan = surfacePlanOf(head, graphics3dOfText(text)!.settings);
  const source = plan.sources[0]!;
  const ask = await session();
  const answer = await ask({
    source: { text: source, format: "epsil" },
    compile: { target: "javascript", each: true },
  });
  expect({ source, ok: answer.ok, error: answer.error }).toEqual({ source, ok: true, error: undefined });
  const compiled = answer.compiled as CompiledPlot;
  expect(compiled.items.map((item) => item.code !== undefined)).toEqual([true, true, true]);
});

test.each(CALLS)("%s: %s has an ASCII source the page's kernel compiles to three samplers", async (head, text) => {
  const plan = surfacePlanOf(head, graphics3dOfText(text)!.settings);
  const source = plan.sources[0]!;
  expect(source).toMatch(/^[\n\x20-\x7e]*$/);
  const ask = await session();
  const answer = await ask({
    source: { text: source, format: "epsil" },
    compile: { target: "javascript", each: true },
  });
  expect(answer.ok).toBe(true);
  const compiled = answer.compiled as CompiledPlot;
  expect(compiled.items.map((item) => item.code !== undefined)).toEqual([true, true, true]);
  // And they sample to numbers over the parameters.
  const loaded = loadCompiled(compiled);
  const [u, v] = plan.variables(loaded);
  const scope = loaded.scope();
  scope[u] = 1.2;
  scope[v] = 0.7;
  expect(loaded.samplers.map((sample) => Number.isFinite(sample(scope)))).toEqual([true, true, true]);
});
