// A `ComplexPlot3D` samples on the GPU unless its settings say `gpu="false"`, and on the CPU where the GPU gives
// nothing. The settings are as `Gpu` lowers (frontend's `gpu-option.test.ts`): absent, `true`, `false` or a grid side.

import { beforeEach, expect, test, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  available: true,
  sides: [] as number[],
}));

vi.mock("@notatio/frontend/core", async (original) => ({
  ...(await original<object>()),
  evalComplexGridGPU: async (_emitted: unknown, _variable: string, xs: readonly number[], ys: readonly number[]) => {
    mocks.sides.push(xs.length);
    return mocks.available ? new Float32Array(xs.length * ys.length * 2).fill(1) : undefined;
  },
}));
vi.mock("../src/plot-kernel.ts", () => ({
  canonicalOf: async () => ["Square", "z"],
  bindWildcards: (json: unknown) => json,
}));

// The surface loads the frontend lazily, about a second cold. Loaded here, the first test does not pay for it.
const [{ sampleComplexSettings }] = await Promise.all([
  import("../src/complex-surface.ts"),
  import("@notatio/frontend"),
]);

const settingsOf = (gpu: string | undefined): Record<string, string> => ({
  value: "z^2",
  var: "z",
  domain: "-1,1,-1,1",
  samples: "8",
  ...(gpu !== undefined && { gpu }),
});

beforeEach(() => {
  mocks.available = true;
  mocks.sides = [];
});

test("gpu=false samples on the CPU and never asks the GPU", async () => {
  const sampled = await sampleComplexSettings(settingsOf("false"), undefined);
  expect(sampled?.gpu).toBe(false);
  expect(mocks.sides).toEqual([]);
});

test.each([[undefined], ["true"]])("gpu=%s samples on the GPU, on the Samples grid", async (gpu) => {
  const sampled = await sampleComplexSettings(settingsOf(gpu), undefined);
  expect(sampled?.gpu).toBe(true);
  expect(mocks.sides).toEqual([8]);
});

test("gpu=n is the GPU's grid side", async () => {
  expect((await sampleComplexSettings(settingsOf("16"), undefined))?.gpu).toBe(true);
  expect(mocks.sides).toEqual([16]);
});

test("gpu=true falls back to the CPU where the GPU gives nothing", async () => {
  mocks.available = false;
  const sampled = await sampleComplexSettings(settingsOf("true"), undefined);
  expect(sampled?.gpu).toBe(false);
  expect(mocks.sides).toEqual([8]);
});
