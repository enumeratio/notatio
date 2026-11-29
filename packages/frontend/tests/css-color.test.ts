import { expect, test } from "vite-plus/test";
import { resolveColor } from "../src/css-color.ts";
import { hexToRgb, rgbToHex, sampleGradient, gradientNamed } from "../src/palettes.ts";
import { onPage } from "../src/plot-color.ts";

const env = {
  variable: (name: string) => ({ "--notatio-fg": "#102030", "--chain": "var(--notatio-fg)" })[name],
  current: "rgb(10, 20, 30)",
};

test("hex, rgb() and names are read", () => {
  expect(resolveColor("#336699", env)).toEqual([51, 102, 153, 1]);
  expect(resolveColor("#369", env)).toEqual([51, 102, 153, 1]);
  expect(resolveColor("#33669980", env)![3]).toBeCloseTo(128 / 255, 6);
  expect(resolveColor("rgb(1, 2, 3)", env)).toEqual([1, 2, 3, 1]);
  expect(resolveColor("rgb(1 2 3 / 50%)", env)).toEqual([1, 2, 3, 0.5]);
  expect(resolveColor("white", env)).toEqual([255, 255, 255, 1]);
  expect(resolveColor("chartreuse", env)).toBeUndefined();
});

test("var() takes the page's value, then its fallback, and currentColor the text color", () => {
  expect(resolveColor("var(--notatio-fg, red)", env)).toEqual([16, 32, 48, 1]);
  expect(resolveColor("var(--chain)", env)).toEqual([16, 32, 48, 1]);
  expect(resolveColor("var(--missing, #fff)", env)).toEqual([255, 255, 255, 1]);
  expect(resolveColor("var(--missing)", env)).toBeUndefined();
  expect(resolveColor("var(--notatio-fg, currentColor)", { variable: () => undefined, current: "#000" })).toEqual([
    0, 0, 0, 1,
  ]);
  expect(resolveColor("currentColor", env)).toEqual([10, 20, 30, 1]);
});

test("color-mix() in sRGB weights its colors, the rest being the other's", () => {
  expect(resolveColor("color-mix(in srgb, #ff0000 75%, #000000)", env)).toEqual([191.25, 0, 0, 1]);
  expect(resolveColor("color-mix(in srgb, #ff0000, #0000ff)", env)).toEqual([127.5, 0, 127.5, 1]);
  const thin = resolveColor("color-mix(in srgb, #ffffff 40%, #ffffff 20%)", env)!;
  expect(thin[3]).toBeCloseTo(0.6, 9);
});

test("the mix that keeps a gradient mark legible reads as the page draws it", () => {
  const base = sampleGradient(gradientNamed("viridis"), 0);
  const [r, g, b] = resolveColor(onPage(base), env)!;
  const own = hexToRgb(base).map((c) => c * 255);
  // 78% of the gradient's own color, the rest the foreground (in OKLab, so near a linear mix of the two).
  const fg = [16, 32, 48];
  [r!, g!, b!].forEach((v, k) => {
    const lo = Math.min(own[k]!, fg[k]!) - 8;
    const hi = Math.max(own[k]!, fg[k]!) + 8;
    expect(v).toBeGreaterThanOrEqual(lo);
    expect(v).toBeLessThanOrEqual(hi);
  });
  expect(rgbToHex([r! / 255, g! / 255, b! / 255])).toMatch(/^#[\da-f]{6}$/);
});

test("a form it does not read answers undefined, and a cycle ends", () => {
  expect(resolveColor("color-mix(in hsl, red, blue)", env)).toBeUndefined();
  expect(resolveColor("light-dark(#fff, #000)", env)).toBeUndefined();
  expect(resolveColor("var(--loop)", { variable: () => "var(--loop)", current: "" })).toBeUndefined();
});
