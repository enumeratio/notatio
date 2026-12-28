// A `ComplexPlot3D`'s `RegionFunction` as the page reads it: the margin of the point and the value, or what was
// not read, said, with no margin, so the surface is drawn whole.

import { expect, test, vi } from "vite-plus/test";

// The margins as the page's kernel hands them over, canonical.
const CANONICAL: Record<string, unknown> = {
  "1 - abs(z)": ["Add", ["Negate", ["Abs", "z"]], 1],
  "min(abs(q) - 1, 2 - abs(q))": ["Min", ["Add", ["Abs", "q"], -1], ["Add", ["Negate", ["Abs", "q"]], 2]],
  "_r - abs(z)": ["Add", ["Negate", ["Abs", "z"]], "_r"],
  "3 - PrimeCount(Re(z))": ["Add", ["Negate", ["PrimeCount", ["Real", "z"]]], 3],
};
vi.mock("../src/plot-kernel.ts", () => ({
  canonicalOf: async (text: string) => {
    if (!(text in CANONICAL)) throw new Error(`no reading of ${text}`);
    return CANONICAL[text];
  },
  bindWildcards: (json: unknown, bindings: Record<string, number> | undefined) =>
    JSON.parse(JSON.stringify(json), (_, v) =>
      typeof v === "string" && v.startsWith("_") ? bindings?.[v.slice(1)] : v,
    ),
}));

// The surface loads the frontend lazily, about a second cold. Loaded here, the first test does not pay for it.
const [{ complexRegionOfSettings }] = await Promise.all([
  import("../src/complex-surface.ts"),
  import("@notatio/frontend"),
]);

test("a region of the point is its margin, positive inside", async () => {
  const { margin, issues } = await complexRegionOfSettings({ "region-function": "1 - abs(z)" }, undefined);
  expect(issues).toEqual([]);
  expect(margin!([0.5, 0], [9, 9])).toBeCloseTo(0.5);
  expect(margin!([3, 4], [0, 0])).toBeCloseTo(-4);
});

test("a Function's second parameter is the value, and a wildcard takes its binding", async () => {
  const band = await complexRegionOfSettings(
    { "region-function": "min(abs(q) - 1, 2 - abs(q))", "region-function-vars": "p,q", var: "w" },
    undefined,
  );
  expect(band.margin!([9, 9], [1.5, 0])).toBeCloseTo(0.5);
  expect(band.margin!([0, 0], [0, 3])).toBeCloseTo(-1);
  const bound = await complexRegionOfSettings({ "region-function": "_r - abs(z)" }, { r: 2 });
  expect(bound.margin!([1, 0], [0, 0])).toBeCloseTo(1);
});

test("no region is no margin and no issue; one not read is said, with no margin", async () => {
  expect(await complexRegionOfSettings({}, undefined)).toEqual({ issues: [] });
  expect(await complexRegionOfSettings({ "region-function": "3 - PrimeCount(Re(z))" }, undefined)).toEqual({
    issues: ["RegionFunction: no complex lowering for 3 - PrimeCount(Re(z))"],
  });
  expect(await complexRegionOfSettings({ "region-function": "nonsense" }, undefined)).toEqual({
    issues: ["RegionFunction: no reading of nonsense"],
  });
});
