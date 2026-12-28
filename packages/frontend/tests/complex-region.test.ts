// A portrait's `RegionFunction`: the margin of a predicate of the point and the value, masked by the shader and
// by the CPU portrait alike. Inside is where the margin is positive; zero and NaN are outside.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { MAX_SLOTS } from "@notatio/ce-patches/glsl-complex";
import { expect, test } from "vite-plus/test";
import { complexFunction, complexMargin } from "../src/complex-eval.ts";
import { complexPlotBox } from "../src/complex-plot-box.ts";
import { portraitShader } from "../src/complex-plot.ts";
import { complexRegionOf, PORTRAIT_VALUE, regionGLSL } from "../src/complex-region.ts";
import { regionMarginOf } from "../src/field-margin.ts";
import { gradientNamed } from "../src/palettes.ts";
import {
  gradientRamp,
  type PortraitHooks,
  type PortraitRegion,
  type PortraitSettings,
  portraitPixel,
  renderPortrait,
} from "../src/portrait-cpu.ts";
import { complexPlotSettingsOf, optionIssuesOf, renderingOf } from "../src/symbols.ts";

const ce = new ComputeEngine();

/** A predicate's region over `z`, its margin canonical as the page's kernel hands it over. */
function regionOf(predicate: unknown, variable = "z") {
  const read = regionMarginOf("ComplexPlot", predicate)!;
  return complexRegionOf(ce.box(read.margin as never).json, variable, read.params);
}

const DISK = ["Less", ["Abs", "z"], 1];
const ANNULUS_OF_VALUE = ["LessEqual", 1, ["Abs", "f"], 2];

test("a predicate of the point is one gap that reads no value", () => {
  const region = regionOf(DISK);
  expect(region.usesValue).toBe(false);
  expect(region.tree.op).toBe("gap");
  expect(complexMargin(region)!([0.5, 0], [0, 0])).toBeCloseTo(0.5);
});

test("a chain is the least of its gaps, and `f` is the value", () => {
  const region = regionOf(ANNULUS_OF_VALUE);
  expect(region.usesValue).toBe(true);
  expect(region.tree).toMatchObject({ op: "min", parts: [{ op: "gap" }, { op: "gap" }] });
  expect(JSON.stringify(region.tree)).toContain(PORTRAIT_VALUE);
  const margin = complexMargin(region)!;
  expect(margin([9, 9], [0, 1.5])).toBeCloseTo(0.5);
  expect(margin([9, 9], [3, 0])).toBeCloseTo(-1);
});

test("a Function's parameters are the point and the value, by position", () => {
  const written = regionOf(["Function", ["And", ["Less", ["Abs", "p"], 1], ["Greater", ["Re", "q"], 0]], "p", "q"]);
  const margin = complexMargin(written)!;
  expect(written.usesValue).toBe(true);
  expect(margin([0.5, 0], [2, 0])).toBeCloseTo(0.5);
  expect(margin([0.5, 0], [-2, 0])).toBeCloseTo(-2);
  // A Function of the point alone reads no value, and its `f` is no name of the plot's.
  expect(regionOf(["Function", DISK, "z"]).usesValue).toBe(false);
  expect(complexMargin(regionOf(["Function", ANNULUS_OF_VALUE, "z"]))).toBeUndefined();
});

test("the plot's own variable shadows `f`", () => {
  const region = regionOf(["Less", ["Abs", "f"], 1], "f");
  expect(region.usesValue).toBe(false);
  expect(complexMargin(region, "f")!([0.25, 0], [9, 9])).toBeCloseTo(0.75);
});

test("Or is the greatest gap and Not the negation", () => {
  const margin = complexMargin(regionOf(["Not", ["Or", DISK, ["Greater", ["Im", "z"], 0]]]))!;
  expect(margin([0, -2], [0, 0])).toBeCloseTo(1);
  expect(margin([0, 2], [0, 0])).toBeLessThan(0);
  expect(margin([0.5, -0.1], [0, 0])).toBeLessThan(0);
});

test("the shader's margin is over the gaps, its literals in the slots after the expression's", () => {
  const glsl = regionGLSL(regionOf(ANNULUS_OF_VALUE), "z", 3)!;
  expect(glsl.gaps).toEqual([
    `((cabs(${PORTRAIT_VALUE}) + prm.p[3].xy)).x`,
    `((cneg(cabs(${PORTRAIT_VALUE})) + prm.p[4].xy)).x`,
  ]);
  expect(glsl.code).toBe("min(regionGap0, regionGap1)");
  expect(glsl.literals).toEqual([
    [-1, 0],
    [2, 0],
  ]);
  expect(glsl.usesValue).toBe(true);
  expect(regionGLSL(regionOf(["Not", DISK]), "z", 0)!.shape).not.toBe(regionGLSL(regionOf(DISK), "z", 0)!.shape);
});

test("a region of the point masks before the value is evaluated", () => {
  const code = "csin(z)";
  const source = portraitShader(code, "plain", regionGLSL(regionOf(DISK), "z", 0));
  const mask = "if (!(regionGap0 > 0.0) || regionGap0 != regionGap0) { fragColor = vec4(0.0); return; }";
  expect(source).toContain("float regionGap0 = ((cneg(cabs(z)) + prm.p[0].xy)).x;");
  expect(source).toContain(mask);
  expect(source.indexOf(mask)).toBeLessThan(source.indexOf(`vec3 polar = clogPolar(${code});`));
  expect(source.indexOf(mask)).toBeGreaterThan(source.indexOf("uncertain = 0.0;"));
});

test("a region of the value masks once the value is known, and leaves an unvouched value to its hatch", () => {
  const source = portraitShader("csin(z)", "plain", regionGLSL(regionOf(ANNULUS_OF_VALUE), "z", 0));
  const value = `vec2 ${PORTRAIT_VALUE} = csin(z);`;
  const mask =
    "if (!(min(regionGap0, regionGap1) > 0.0) || regionGap0 != regionGap0 || regionGap1 != regionGap1) { fragColor = vec4(0.0); return; }";
  expect(source).toContain(value);
  expect(source).toContain("if (uncertain < 0.5) {");
  expect(source.indexOf(value)).toBeLessThan(source.indexOf(mask));
  expect(source.indexOf(mask)).toBeLessThan(source.indexOf(`vec3 polar = clogPolar(${PORTRAIT_VALUE});`));
});

test("a portrait with no region is the shader it was", () => {
  const source = portraitShader("csin(z)");
  expect(source).toContain("  vec3 polar = clogPolar(csin(z));\n");
  expect(source).not.toContain("regionGap");
  expect(source).not.toContain(PORTRAIT_VALUE);
  expect(portraitShader("csin(z)", "plain", undefined)).toBe(source);
});

test("a region with no shader is still read on the CPU", () => {
  // More literals than the shader has slots.
  const many = ["And", ...Array.from({ length: MAX_SLOTS + 1 }, (_, k) => ["Less", ["Re", "z"], k + 2])];
  const region = regionOf(many);
  expect(regionGLSL(region, "z", 0)).toBeUndefined();
  expect(complexMargin(region)!([1.5, 0], [0, 0])).toBeCloseTo(0.5);
  // A head with no complex lowering on either route.
  const unread = regionOf(["Less", ["PrimeCount", ["Re", "z"]], 3]);
  expect(regionGLSL(unread, "z", 0)).toBeUndefined();
  expect(complexMargin(unread)).toBeUndefined();
});

const cpuRegion = (predicate: unknown): PortraitRegion => {
  const region = regionOf(predicate);
  return { margin: complexMargin(region)!, usesValue: region.usesValue };
};

const settings = (over: Partial<PortraitSettings> = {}): PortraitSettings => ({
  f: complexFunction(["Sin", "z"])!,
  view: { center: [0, 0], extent: 4, mask: 0 },
  width: 16,
  height: 16,
  ramp: gradientRamp(gradientNamed("phase")),
  ...over,
});

test("the CPU portrait draws nothing outside the region, and never evaluates there", () => {
  let evaluated = 0;
  const s = settings({
    f: (z) => {
      evaluated++;
      return z;
    },
    region: cpuRegion(DISK),
  });
  expect(portraitPixel(s, 0, 0)).toBeUndefined();
  expect(evaluated).toBe(0);
  expect(portraitPixel(s, 8, 8)).toEqual(portraitPixel(settings({ f: (z) => z }), 8, 8));
  expect(evaluated).toBe(1);
});

test("zero and NaN are outside", () => {
  const at = (margin: number) => settings({ region: { margin: () => margin, usesValue: false } });
  expect(portraitPixel(at(0), 8, 8)).toBeUndefined();
  expect(portraitPixel(at(Number.NaN), 8, 8)).toBeUndefined();
  expect(portraitPixel(at(1e-9), 8, 8)).toBeDefined();
  // A gap that is NaN keeps the point out, whatever the other gaps are.
  const nowhere = ["Subtract", ["Ln", ["Subtract", "z", "z"]], ["Ln", ["Subtract", "z", "z"]]];
  const either = complexMargin({
    tree: {
      op: "max",
      parts: [
        { op: "gap", json: 1 },
        { op: "gap", json: nowhere },
      ],
    },
    usesValue: false,
  })!;
  expect(either([1, 0], [0, 0])).toBeNaN();
});

test("a region of the value is read at the value", () => {
  const s = settings({ f: (z) => z, region: cpuRegion(ANNULUS_OF_VALUE) });
  // Pixel centers at 0.125 and 1.375 from the origin on the real axis, and the corner past 2.
  expect(portraitPixel(s, 8, 8)).toBeUndefined();
  expect(portraitPixel(s, 13, 8)).toBeDefined();
  expect(portraitPixel(s, 0, 0)).toBeUndefined();
});

test("a rendered portrait is clear outside the region", async () => {
  const s = settings({ region: cpuRegion(DISK) });
  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  const hooks: PortraitHooks = {
    paint: () => {},
    yieldToEventLoop: async () => {},
    cancelled: () => false,
    now: () => 0,
  };
  expect((await renderPortrait(s, rgba, hooks)).complete).toBe(true);
  const alphaAt = (x: number, y: number): number => rgba[(y * 16 + x) * 4 + 3]!;
  expect(alphaAt(0, 0)).toBe(0);
  expect(alphaAt(15, 15)).toBe(0);
  expect(alphaAt(8, 8)).toBe(255);
});

test("the raster box leaves the cells outside the region clear", () => {
  const box = complexPlotBox((z) => z, { resolution: 8, extent: 4, region: cpuRegion(DISK) });
  const colors = (JSON.stringify(box).match(/"Colors":(\[\[.*?\]\])/) ?? [])[1];
  const rows = JSON.parse(colors!) as string[][];
  expect(rows[0]![0]).toBe("");
  expect(rows[4]![4]).toMatch(/^#[0-9a-f]{6}$/);
  expect(rows.flat().filter((cell) => cell === "").length).toBeGreaterThan(32);
});

const PLOT = ["ComplexPlot", ["Sin", "z"], ["Tuple", "z", ["Complex", -2, -2], ["Complex", 2, 2]]];

test("RegionFunction lowers to its margin, and a Function's parameters to their names", () => {
  expect(complexPlotSettingsOf([...PLOT, ["Rule", "RegionFunction", DISK]] as never)).toMatchObject({
    "region-function": "1 - abs(z)",
  });
  const named = complexPlotSettingsOf([
    ...PLOT,
    ["Rule", "RegionFunction", ["Function", ANNULUS_OF_VALUE, "p", "f"]],
  ] as never)!;
  expect(named["region-function-vars"]).toBe("p,f");
  expect(optionIssuesOf([...PLOT, ["Rule", "RegionFunction", DISK]] as never)).toEqual([]);
});

test("a predicate with no margin is reported, on the settings and to the element", () => {
  const unread = [...PLOT, ["Rule", "RegionFunction", ["Element", "z", "Integers"]]];
  const [issue] = optionIssuesOf(unread as never);
  expect(issue).toContain("RegionFunction ->");
  expect(complexPlotSettingsOf(unread as never)!["region-function"]).toBeUndefined();
  expect(renderingOf(unread as never)!.attributes["option-issues"]).toBe(issue);
  // More parameters than the point and the value.
  const three = [...PLOT, ["Rule", "RegionFunction", ["Function", DISK, "z", "f", "g"]]];
  expect(optionIssuesOf(three as never)).toHaveLength(1);
});
