import { expect, test } from "vite-plus/test";
import { chartSvg } from "../src/chart.ts";
import { complexSurfaceBox, hueColor, hueOf, type ComplexSurface } from "../src/complex-plot-3d.ts";
import { gradientUniform, MAX_STOPS, portraitShader } from "../src/complex-plot.ts";
import { contourSvg } from "../src/contour.ts";
import { densitySvg } from "../src/densityplot.ts";
import { GRADIENTS, gradientNamed, rgbToOklab, hexToRgb, sampleGradient } from "../src/palettes.ts";
import { barChart3dBox, curveBox, meshBox, scatterBox, surfaceBox } from "../src/graphics-3d-box.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { discreteName, gradientName, onPage, plotPalette } from "../src/plot-color.ts";
import { linePlotSvg } from "../src/plot.ts";
import { renderDiagram } from "../src/diagram.ts";
import { renderPlot } from "../src/plot-box.ts";
import { torusSquareBox } from "../src/torussquare.ts";
import { vectorPlotBox } from "../src/vectorplot.ts";

const grid = (n: number, f: (x: number, y: number) => number): number[][] =>
  Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => f(i / (n - 1), j / (n - 1))));
const xs = [0, 1, 2, 3];
const ramp = grid(4, (x, y) => x + y);
const line = [0, 1, 2, 3].map((x) => ({ x, y: x * x }));

test("names are read without regard to case, and fall back to the defaults", () => {
  expect(gradientName(" Magma ")).toBe("magma");
  expect(gradientName("nonesuch")).toBe("viridis");
  expect(gradientName("nonesuch", "phase")).toBe("phase");
  expect(gradientName(undefined, "phase")).toBe("phase");
  expect(discreteName("SET1")).toBe("set1");
  expect(discreteName("nonesuch")).toBe("tableau10");
  expect(plotPalette().discrete.name).toBe("tableau10");
  expect(plotPalette({ reverse: true }).reversed).toBe(true);
});

// Each renderer: the gradient and the reverse flag change the output, an unknown name is the default.
const continuous: Record<string, (o: { gradient?: string; reverse?: boolean }) => string> = {
  // A plot clips to a random id per call.
  plot: (o) => linePlotSvg(line, { colorBy: "y", ...o }).replace(/nplot-\w+/g, ""),
  array: (o) => chartSvg("array", ramp, o),
  density: (o) => densitySvg(ramp, xs, xs, o),
  contourFilled: (o) => contourSvg(ramp, xs, xs, { filled: true, ...o }),
  contourLines: (o) => contourSvg(ramp, xs, xs, o),
  vector: (o) => renderPlot(vectorPlotBox((x, y) => [-y, x], -1, 1, -1, 1, o) as never).svg,
  surface: (o) => graphics3dSvg(surfaceBox([ramp], xs, xs, { axes: false, ...o })),
  barChart3d: (o) => graphics3dSvg(barChart3dBox(ramp, o)),
  mesh: (o) => graphics3dSvg(meshBox(ramp, o)),
  scatter: (o) =>
    graphics3dSvg(
      scatterBox(
        [
          [0, 0, 0],
          [1, 1, 1],
        ],
        o,
      ),
    ),
  curve: (o) =>
    graphics3dSvg(
      curveBox(
        Array.from({ length: 64 }, (_, k) => [Math.cos(k / 10), Math.sin(k / 10), k / 64] as const),
        o,
      ),
    ),
};

for (const [name, draw] of Object.entries(continuous)) {
  test(`${name}: the gradient and its reversal are choices`, () => {
    const plain = draw({});
    const magma = draw({ gradient: "magma" });
    expect(magma).not.toBe(plain);
    expect(draw({ gradient: "MAGMA" })).toBe(magma);
    expect(draw({ gradient: "magma", reverse: true })).not.toBe(magma);
    if (name !== "curve") expect(draw({ gradient: "nonesuch" })).toBe(plain);
  });
}

test("a curve in space colors along a cyclic rainbow unless told otherwise", () => {
  const points = Array.from({ length: 64 }, (_, k) => [Math.cos(k / 10), Math.sin(k / 10), k / 64] as const);
  expect(graphics3dSvg(curveBox(points))).toContain(`stroke="${onPage(sampleGradient(gradientNamed("sinebow"), 0))}"`);
  expect(graphics3dSvg(curveBox(points, { gradient: "viridis" }))).toContain(`stroke="${onPage("#440154")}"`);
});

test("series take the discrete scheme, one color each", () => {
  const two = [{ points: line }, { points: line.map((p) => ({ x: p.x, y: -p.y })) }];
  expect(linePlotSvg(two)).toContain('stroke="#4e79a7"');
  expect(linePlotSvg(two, { discrete: "set1" })).toContain('stroke="#e41a1c"');
  expect(linePlotSvg(two, { discrete: "set1" })).toContain('stroke="#377eb8"');
  expect(chartSvg("bar", [1, 2, 3], { discrete: "set1" })).toContain('fill="#e41a1c"');
  expect(chartSvg("pie", [1, 2, 3], { discrete: "set1" })).toContain("#4daf4a");
  expect(
    chartSvg(
      "box",
      [
        [1, 2, 3],
        [2, 3, 4],
      ],
      { discrete: "set1" },
    ),
  ).toContain("#377eb8");
  expect(renderDiagram(torusSquareBox(2, 3, { discrete: "set1" }) as never)).toContain("#377eb8");
  expect(renderDiagram(torusSquareBox(2, 3) as never)).toContain("#f28e2c");
  const surfaces = graphics3dSvg(
    surfaceBox([ramp, ramp.map((r) => r.map((v) => 6 - v))], xs, xs, { axes: false, discrete: "set1" }),
  );
  expect(surfaces).toContain("#e41a1c");
  expect(surfaces).toContain("#377eb8");
});

test("a lone surface takes the gradient; several keep a color each", () => {
  // The base colors under the light's shade.
  const bases = (svg: string) =>
    new Set([...svg.matchAll(/fill="color-mix\(in srgb, (#[0-9a-f]{6}) \d+%/g)].map((m) => m[1]));
  expect(bases(graphics3dSvg(surfaceBox([ramp], xs, xs, { axes: false }))).size).toBeGreaterThan(2);
  expect(graphics3dSvg(surfaceBox([ramp, ramp], xs, xs, { axes: false }))).toContain("in srgb");
});

test("the argument of a complex surface is colored on the phase wheel by default", () => {
  expect(hueColor(0)).toBe("#ff0000");
  expect(hueColor(0.5)).toMatch(/^#00f[c-f]ff$/); // cyan, to the table's 1/255
  expect(hueColor(Number.NaN)).toBe("hsl(0 0% 55%)");
  const surface: ComplexSurface = {
    heights: [
      [1, 1],
      [1, 1],
    ],
    hues: [
      [0, 0],
      [0, 0],
    ],
    res: [
      [1, 1],
      [1, 1],
    ],
    ims: [
      [0, 0],
      [0, 0],
    ],
    xs: [0, 1],
    ys: [0, 1],
  };
  expect(graphics3dSvg(complexSurfaceBox(surface, { axes: false }))).toContain("in srgb, #ff0000 ");
  expect(graphics3dSvg(complexSurfaceBox(surface, { axes: false, gradient: "sinebow" }))).toContain(
    "in srgb, #ff4040 ",
  );
});

// ── The GLSL domain coloring ──────────────────────────────────────────────────────────────

test("the portrait and the complex surface agree: arg/2π along the gradient, red at arg 0", () => {
  expect(portraitShader("z")).toContain("fract(argOf(polar.xy) * 0.15915494);");
  expect(hueOf([1, 0])).toBe(0);
  expect(sampleGradient(gradientNamed("phase"), hueOf([1, 0]))).toBe("#ff0000");
});

test("every gradient fits the shader's stop table, in the space it blends in", () => {
  for (const g of GRADIENTS) {
    expect(g.stops.length).toBeLessThanOrEqual(MAX_STOPS);
    const u = gradientUniform(g);
    expect(u.length).toBe(MAX_STOPS * 4 + 4);
    expect(Array.from(u.slice(MAX_STOPS * 4))).toEqual([
      g.stops.length,
      g.space === "oklab" ? 1 : 0,
      g.cyclic ? 1 : 0,
      0,
    ]);
    const first = g.space === "oklab" ? rgbToOklab(hexToRgb(g.stops[0]!.color)) : hexToRgb(g.stops[0]!.color);
    first.forEach((v, i) => expect(u[i]).toBeCloseTo(v, 5));
    expect(u[3]).toBe(g.stops[0]!.at);
  }
  expect(gradientUniform(gradientNamed("phase"))[MAX_STOPS * 4 + 1]).toBe(0);
});

test("a portrait resets the kernels' uncertainty flag per pixel and hatches a value they decline (S#5)", () => {
  const shader = portraitShader("hurwitz(prm.p[0].xy, z)");
  const reset = shader.indexOf("uncertain = 0.0;");
  const value = shader.indexOf("vec3 polar = ");
  const hatch = shader.indexOf("if (uncertain > 0.5)");
  expect(reset).toBeGreaterThan(-1);
  expect(reset).toBeLessThan(value);
  expect(hatch).toBeGreaterThan(value);
  // A declined pixel returns before it is colored.
  expect(hatch).toBeLessThan(shader.indexOf("float logMag = polar.z;"));
});
