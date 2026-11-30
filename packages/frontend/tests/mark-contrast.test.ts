// A mark colored from a gradient keeps contrast with the page (Speculative-Plotting §12): the box
// holds the gradient's own color and says it is a value on the gradient; the page's drawer mixes
// it toward the foreground; areas and a series' own color are left as they are.

import { type BoxNode } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { chartBox, renderChart } from "../src/chart.ts";
import { contourPlotBox } from "../src/contour.ts";
import { plotBox, plotItems, renderPlot } from "../src/plot-box.ts";
import { BAR_BANDS, COLOR_SCALE, MARK_COLOR_SHARE, onPage } from "../src/plot-color.ts";
import { vectorPlotBox } from "../src/vectorplot.ts";

const HEX = /^#[0-9a-f]{6}$/i;
const MIXED = /color-mix\(in oklab, #[0-9a-f]{6} \d+%, var\(--notatio-fg, currentColor\)\)/gi;
const looks = (box: unknown): Record<string, unknown>[] => plotItems(box as BoxNode).map((i) => i.look);
const boxColors = (box: unknown): string[] => JSON.stringify(box).match(/#[0-9a-f]{6}|color-mix/gi) ?? [];

test("the mix keeps a fixed share of the color and takes the rest from the page's foreground", () => {
  expect(onPage("#440154")).toBe(`color-mix(in oklab, #440154 ${MARK_COLOR_SHARE}%, var(--notatio-fg, currentColor))`);
});

test("a vector plot's box keeps the gradient's own colors and marks them; the page draws them mixed", () => {
  const box = vectorPlotBox((x, y) => [-y, x], -2, 2, -2, 2, { n: 4 });
  expect(looks(box).every((look) => look[COLOR_SCALE] === true)).toBe(true);
  expect(looks(box).every((look) => HEX.test(String(look["FaceForm"])))).toBe(true);
  expect(boxColors(box)).not.toContain("color-mix");
  const svg = renderPlot(box as BoxNode).svg;
  expect(svg.match(MIXED)?.length).toBeGreaterThanOrEqual(16);
});

test("streamlines are marked too, and a field drawn in one color is not", () => {
  const stream = vectorPlotBox((x, y) => [-y, x], -2, 2, -2, 2, { n: 3, type: "stream" });
  expect(looks(stream).every((look) => look[COLOR_SCALE] === true)).toBe(true);
  const plain = vectorPlotBox((x, y) => [-y, x], -2, 2, -2, 2, { n: 3, uncolored: true });
  expect(looks(plain).some((look) => COLOR_SCALE in look)).toBe(false);
  expect(renderPlot(plain as BoxNode).svg).not.toMatch(MIXED);
});

const bowl = Array.from({ length: 12 }, (_, j) =>
  Array.from({ length: 12 }, (_, i) => (i - 5.5) ** 2 + (j - 5.5) ** 2),
);
const axis = Array.from({ length: 12 }, (_, i) => i);

test("unfilled contour lines are marks; filled bands are areas and stay the gradient's own", () => {
  const lines = contourPlotBox(bowl, axis, axis, {});
  expect(looks(lines).some((look) => look[COLOR_SCALE] === true)).toBe(true);
  expect(renderPlot(lines as BoxNode).svg).toMatch(MIXED);
  const filled = contourPlotBox(bowl, axis, axis, { filled: true });
  expect(looks(filled).some((look) => look[COLOR_SCALE] === true)).toBe(false);
});

test("a curve colored by ColorFunction is mixed segment by segment; a plain series is its own color", () => {
  const points = Array.from({ length: 9 }, (_, i) => ({ x: i, y: i * i }));
  const colored = plotBox([{ points, style: "line" }], { colorBy: "y" });
  expect(renderPlot(colored as BoxNode).svg.match(MIXED)?.length).toBeGreaterThanOrEqual(8);
  const plain = plotBox([{ points, style: "line" }], {});
  expect(renderPlot(plain as BoxNode).svg).not.toMatch(MIXED);
  expect(looks(plain).some((look) => COLOR_SCALE in look)).toBe(false);
});

test("bars colored from a gradient are mixed; bars in their places' colors are not", () => {
  const graded = chartBox("bar", [1, 4, 6, 4, 1], { gradient: "Magma" });
  expect(renderChart(graded as BoxNode)).toMatch(MIXED);
  expect(boxColors(graded)).not.toContain("color-mix");
  // A bar at the gradient's end may still be the page's color, so each is bounded in the foreground.
  expect(
    renderChart(graded as BoxNode).match(/stroke="var\(--notatio-fg, currentColor\)" stroke-width="0.75"/g),
  ).toHaveLength(5);
  const plain = chartBox("bar", [1, 4, 6, 4, 1], {});
  expect(renderChart(plain as BoxNode)).not.toMatch(MIXED);
  expect(renderChart(plain as BoxNode)).not.toMatch(/stroke-width="0.75"/);
});

const BAR = /"BarLegend"/;

test("a color bar beside marks is drawn in their mixed colors; beside an area it is the gradient's own", () => {
  const arrows = vectorPlotBox((x, y) => [-y, x], -2, 2, -2, 2, { n: 4, legend: true });
  const plain = vectorPlotBox((x, y) => [-y, x], -2, 2, -2, 2, { n: 4 });
  expect(JSON.stringify(arrows)).toMatch(BAR);
  expect(boxColors(arrows)).not.toContain("color-mix");
  // The bar adds a band per color, each mixed as the arrows are.
  const mixed = (box: unknown): number => renderPlot(box as BoxNode).svg.match(MIXED)?.length ?? 0;
  expect(mixed(arrows) - mixed(plain)).toBe(BAR_BANDS);

  const lines = contourPlotBox(bowl, axis, axis, { legend: true });
  expect(mixed(lines) - mixed(contourPlotBox(bowl, axis, axis, {}))).toBe(BAR_BANDS);

  const filled = contourPlotBox(bowl, axis, axis, { filled: true, legend: true });
  expect(JSON.stringify(filled)).toMatch(BAR);
  expect(renderPlot(filled as BoxNode).svg).not.toMatch(MIXED);
});

test("a field drawn in one color has no bar to show", () => {
  const plain = vectorPlotBox((x, y) => [-y, x], -2, 2, -2, 2, { n: 4, uncolored: true, legend: true });
  expect(JSON.stringify(plain)).not.toMatch(BAR);
});
