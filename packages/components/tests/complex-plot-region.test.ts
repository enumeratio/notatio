// @vitest-environment happy-dom
// A portrait's `RegionFunction`: the shader takes the region where it lowers, the CPU where the shader does not,
// and a region neither reads is said on the element while the portrait is drawn whole.

import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  gpu: true,
  setExpression: undefined as unknown as ReturnType<typeof vi.fn<(...a: unknown[]) => unknown>>,
  renderPortrait: undefined as unknown as ReturnType<typeof vi.fn<(...a: unknown[]) => unknown>>,
}));

vi.mock("@notatio/frontend/core", async (original) => ({
  ...(await original<object>()),
  getGpu: async () => (mocks.gpu ? {} : null),
  ComplexPlotRenderer: {
    create: () => ({
      setGradient() {},
      setExpression: (...a: unknown[]) => mocks.setExpression(...a),
      render() {},
    }),
  },
  renderPortrait: async (...a: unknown[]) => {
    mocks.renderPortrait(...a);
    return { step: 1, complete: true };
  },
}));
// The margins as the page's kernel hands them over, canonical.
const CANONICAL: Record<string, unknown> = {
  "Sin(z)": ["Sin", "z"],
  "1 - abs(z)": ["Add", ["Negate", ["Abs", "z"]], 1],
  "min(abs(q) - 1, 2 - abs(q))": ["Min", ["Add", ["Abs", "q"], -1], ["Add", ["Negate", ["Abs", "q"]], 2]],
  // Mandelbrot with no step count lowers on the CPU alone; PrimeCount on neither route.
  "1 - abs(Mandelbrot(z))": ["Add", ["Negate", ["Abs", ["Mandelbrot", "z"]]], 1],
  "3 - PrimeCount(Re(z))": ["Add", ["Negate", ["PrimeCount", ["Real", "z"]]], 3],
};
vi.mock("../src/plot-kernel.ts", () => ({
  canonicalOf: async (text: string) => {
    if (!(text in CANONICAL)) throw new Error(`no reading of ${text}`);
    return CANONICAL[text];
  },
  bindWildcards: (json: unknown) => json,
}));

// The CPU route's evaluator is loaded on first use. Loaded here, that first load is not raced by a test's wait.
beforeAll(async () => {
  await Promise.all([import("../src/notatio-complex-plot.ts"), import("@notatio/frontend")]);
  // happy-dom has no 2-D canvas: the CPU route needs only somewhere to put its pixels.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData() {}, clearRect() {} } as never);
  vi.stubGlobal(
    "ImageData",
    class {
      readonly data: Uint8ClampedArray;
      readonly width: number;
      readonly height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
});

afterEach(() => document.body.replaceChildren());

/** A portrait of `Sin(z)` with `attrs`, once it has drawn: on the GPU (the renderer has its expression) or on the CPU. */
async function mount(attrs: Record<string, string>) {
  mocks.setExpression = vi.fn(() => "rebuilt");
  mocks.renderPortrait = vi.fn();
  const el = document.createElement("notatio-complex-plot") as HTMLElement & { updateComplete: Promise<unknown> };
  el.setAttribute("value", "Sin(z)");
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.append(el);
  await vi.waitFor(() => {
    expect(mocks.setExpression.mock.calls.length + mocks.renderPortrait.mock.calls.length).toBeGreaterThan(0);
  });
  await el.updateComplete;
  return el;
}

const cpuShown = (el: Element): boolean => {
  const cpu = el.querySelector<HTMLElement>('canvas[data-drawn="cpu"]');
  return cpu !== null && cpu.style.display !== "none";
};

test("a region the shader lowers goes to the renderer, its literals after the expression's", async () => {
  mocks.gpu = true;
  const el = await mount({ "region-function": "1 - abs(z)" });
  const [, region] = mocks.setExpression.mock.lastCall as [
    unknown,
    { gaps: string[]; code: string; usesValue: boolean },
  ];
  expect(region.gaps).toEqual(["((cneg(cabs(z)) + prm.p[0].xy)).x"]);
  expect(region.code).toBe("regionGap0");
  expect(region.usesValue).toBe(false);
  expect(cpuShown(el)).toBe(false);
  expect(el.hasAttribute("data-option-issues")).toBe(false);
});

test("a Function's second parameter is the value", async () => {
  mocks.gpu = true;
  await mount({ "region-function": "min(abs(q) - 1, 2 - abs(q))", "region-function-vars": "p,q" });
  const [, region] = mocks.setExpression.mock.lastCall as [unknown, { code: string; usesValue: boolean }];
  expect(region.code).toBe("min(regionGap0, regionGap1)");
  expect(region.usesValue).toBe(true);
});

test("a region with no shader draws on the CPU, masked", async () => {
  mocks.gpu = true;
  const el = await mount({ "region-function": "1 - abs(Mandelbrot(z))" });
  expect(mocks.setExpression).not.toHaveBeenCalled();
  expect(cpuShown(el)).toBe(true);
  const [settings] = mocks.renderPortrait.mock.lastCall as [{ region?: { usesValue: boolean } }];
  expect(settings.region).toMatchObject({ usesValue: false });
  expect(el.hasAttribute("data-option-issues")).toBe(false);
});

test("without WebGL2 the CPU masks by the region", async () => {
  mocks.gpu = false;
  const el = await mount({ "region-function": "1 - abs(z)" });
  expect(cpuShown(el)).toBe(true);
  const [settings] = mocks.renderPortrait.mock.lastCall as [{ region?: { margin: (...a: unknown[]) => number } }];
  expect(settings.region!.margin([0.25, 0], [0, 0])).toBeCloseTo(0.75);
});

test("a region neither route reads is said, and the portrait drawn whole on the GPU", async () => {
  mocks.gpu = true;
  const el = await mount({ "region-function": "3 - PrimeCount(Re(z))" });
  expect(el.getAttribute("data-option-issues")).toBe("RegionFunction: no complex lowering for 3 - PrimeCount(Re(z))");
  expect(mocks.setExpression).toHaveBeenCalledTimes(1);
  expect((mocks.setExpression.mock.lastCall as unknown[])[1]).toBeUndefined();
  expect(cpuShown(el)).toBe(false);
});

test("what the lowering could not read is said with the element's own", async () => {
  mocks.gpu = false;
  const el = await mount({ "option-issues": "RegionFunction -> x: not read", "region-function": "nonsense" });
  expect(el.getAttribute("data-option-issues")).toBe(
    "RegionFunction -> x: not read; RegionFunction: no reading of nonsense",
  );
  const [settings] = mocks.renderPortrait.mock.lastCall as [{ region?: unknown }];
  expect(settings.region).toBeUndefined();
});
