import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";

// A reference page must not scroll sideways at phone width because one In line is wider than the
// column (BL-638). The layout itself needs a browser; this holds the rules that make it hold.
const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const rule = (css: string, selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
};

test("a typeset In line scrolls in its own box and may shrink below its content", () => {
  const body = rule(read("../src/styles.ts"), "notatio-in .notatio-static");
  expect(body).toContain("overflow-x: auto");
  expect(body).toContain("min-width: 0");
  expect(rule(read("../src/styles.ts"), "notatio-in")).toContain("min-width: 0");
});

test("a control's slotted readout scrolls in its own box instead of widening the page (BL-655)", () => {
  const css = read("../src/styles.ts");
  expect(rule(css, "notatio-manipulate")).toContain("min-width: 0");
  const readout = rule(css, "notatio-manipulate > dynamic-box,\ndynamic-box[display]");
  for (const part of ["min-width: 0", "max-width: 100%", "overflow-x: auto"]) expect(readout).toContain(part);
  expect(rule(css, "notatio-manipulate > dynamic-box:not([display])")).toContain("display: block");
});

test("the reference page's prerendered In and Out share a column that can shrink", () => {
  const page = read("../../../web/.vitepress/theme/components/ReferencePage.vue");
  expect(rule(page, ".ref-prerendered")).toContain("minmax(0, 1fr)");
  const cell = rule(page, ".ref-prerendered > span:not(.ref-io-label)");
  expect(cell).toContain("overflow-x: auto");
  expect(cell).toContain("min-width: 0");
});

test("an example's row of other systems wraps instead of widening the page (BL-658)", () => {
  expect(rule(read("../src/styles.ts"), ".notatio-aside")).toContain("min-width: 0");
  const tabs = rule(read("../../../web/.vitepress/theme/components/ExampleAlternatives.vue"), ".alt-tabs");
  expect(tabs).toContain("flex-wrap: wrap");
  expect(tabs).toContain("min-width: 0");
  const css = read("../src/styles.ts");
  expect(rule(css, ".notatio-row > notatio-out")).toContain("min-width: 0");
  expect(rule(css, "notatio-out .notatio-line > .notatio-render")).toContain("min-width: 0");
  expect(rule(read("../../../web/.vitepress/theme/components/AboutPanel.vue"), ".about")).toContain("overflow-x: auto");
  // A long implementation source (a path or a call) breaks anywhere rather than widen the page.
  expect(rule(read("../../../web/.vitepress/theme/components/ReferencePage.vue"), ".ref-impl-source")).toContain(
    "overflow-wrap: anywhere",
  );
  // Only a typeset value scrolls; a drawing keeps its overflow for its controls.
  expect(rule(css, "notatio-out .notatio-line > .notatio-render:has(> form-box)")).toContain("overflow-x: auto");
});
