// One test per story on a component's reference page: load the page, find the story's live
// render by its anchor, and check the custom element actually upgraded and drew something --
// not just that the page returned 200. Data-driven off stories-data.ts (packages/components/
// scripts/collect-stories.ts), so a new story or component picks up its own test for free.
//
// Run with: pnpm --filter @notatio/web run test:stories

import { fileURLToPath } from "node:url";
import type { MathJsonExpression } from "@cortex-js/compute-engine/epsil";
import type { Locator } from "@playwright/test";
import { STORIES_DATA } from "@notatio/components/stories-data";
import { DRAWING_SYMBOLS, renderingOf } from "@notatio/frontend/symbols";
import { collectComponents, headOfTag } from "@notatio/frontend/reflect";
import { expect, test } from "@playwright/test";

// The elements' sources, beside the package's manifest (they are what `collectComponents` reads).
const srcDir = fileURLToPath(new URL("./src/", import.meta.resolve("@notatio/components/package.json")));

// STORIES_DATA is keyed by the Vue/React wrapper name (`ComplexPlot3D`); the page route is the
// custom-element tag (`notatio-complex-plot-3d`) -- the same rule ComponentPage.vue's `wrapper`
// computed applies the other way.
// A head with stories and no element of its own (`Plot`) is drawn by the tag its symbol names.
const tagByName = new Map([
  ...DRAWING_SYMBOLS.map((s): [string, string] => [s.head, s.tag]),
  ...collectComponents(srcDir).map((c): [string, string] => [headOfTag(c.tag), c.tag]),
]);

// What "drew something" means, per tag -- most of these elements paint plain SVG into light
// DOM (`createRenderRoot` returns `this`); `notatio-collection-table` draws a `<table-view-box>`
// instead (zero, one or many per-row glyph SVGs, depending on the story's `glyph`), so its
// check is its own -- an actual DATA row (a row that is not `aria-busy`, which a placeholder
// row is until its block arrives), and no `.nct-error` or `.tvb-error` (a count or parse the
// table couldn't resolve). The table asks the kernel for its rows, so they may take a moment.
// `notatio-complex-plot` needs WebGL2, painting into a `<canvas>` rather than SVG, and
// reports its own "needs WebGL2" status in light DOM when there is no context -- a real
// condition in a headless/sandboxed runner, not a bug, so that case is *skipped* (with a
// reason) rather than failed. A tag with no entry here falls back to "at least one <svg>".
const RENDER_CHECKS: Readonly<Record<string, (el: Locator) => Promise<void>>> = {
  "notatio-collection-table": async (el) => {
    // A table asks the kernel for rows once it is near the viewport, and a story's hash link can
    // land short of it, so each try scrolls to it first. Measured on a busy build machine: rows
    // 12-30 s after the card is visible (the kernel declares its libraries first), and 31-50 s for
    // SymmetricGroup(20), SymmetricGroup(25) and Permutations(25), whose rows past 2^53 are
    // interpreted at about 0.12 s each. This is the most the test's own 180 s leaves after the
    // page load; a runner four times slower may still miss it on those three (BL-330).
    await expect(async () => {
      await el.scrollIntoViewIfNeeded();
      await expect(
        el.locator("table-view-box .tvb-row[role=row]:not([aria-busy]):not(.tvb-header)").first(),
      ).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 150_000 });
    await expect(el.locator(".nct-error, .tvb-error")).toHaveCount(0);
  },
  "notatio-complex-plot": async (el) => {
    const status = el.locator(".notatio-complex-plot-status");
    const canvas = el.locator("canvas");
    // `#init()` (notatio-complex-plot.ts) settles one way or the other -- a status
    // paragraph (no WebGL2 context) or an actually-painted frame -- give it time before
    // deciding which.
    await expect(async () => {
      const drew = await canvasHasContent(canvas);
      expect(drew || (await status.count()) > 0).toBe(true);
    }).toPass();
    test.skip((await status.count()) > 0, "WebGL2 unavailable in this browser -- see notatio-complex-plot-status");
    await expect(canvas).toBeVisible();
    expect(await canvasHasContent(canvas)).toBe(true);
  },
};

/** A canvas has painted something if it differs from a same-size blank one. */
function canvasHasContent(canvas: Locator): Promise<boolean> {
  return canvas.evaluate((c: HTMLCanvasElement) => {
    const blank = document.createElement("canvas");
    blank.width = c.width;
    blank.height = c.height;
    return c.toDataURL() !== blank.toDataURL();
  });
}

async function assertDrew(el: Locator, tag: string): Promise<void> {
  const check = RENDER_CHECKS[tag];
  if (check) {
    await check(el);
    return;
  }
  await expect(async () => expect(await el.locator("svg").count()).toBeGreaterThan(0)).toPass();
}

/** Whether a story's live render has drawn. An element is mounted, and visible by its toolbar, before it draws, so
 * its markup alone says nothing: a `graphics-box` says so itself (`data-drawn`), a figure in space names its backend
 * and counts its canvas's frames, a portrait on the CPU notes that it is done, and in every case there must be something
 * to look at -- a canvas on show with pixels, or an SVG with marks in it. */
function hasDrawn(target: Locator): Promise<boolean> {
  return target.evaluate((node) => {
    const marked = [...node.querySelectorAll("svg")].some(
      (svg) => svg.querySelector("path, line, polyline, polygon, circle, ellipse, rect, text, image") !== null,
    );
    const painted = [...node.querySelectorAll("canvas")].some((canvas) => {
      if (getComputedStyle(canvas).display === "none") return false;
      const blank = document.createElement("canvas");
      blank.width = canvas.width;
      blank.height = canvas.height;
      return canvas.toDataURL() !== blank.toDataURL();
    });
    if (node.localName === "graphics-box") return node.hasAttribute("data-drawn") && (marked || painted);
    if (node.localName === "graphics-3d-box") {
      const backend = node.getAttribute("data-backend");
      return backend === "webgl" ? node.hasAttribute("data-frames") && painted : backend !== null && marked;
    }
    // A portrait on the CPU is drawn coarse to fine, and says so under itself once it has stopped refining.
    const shown = [...node.querySelectorAll("canvas")].find((canvas) => getComputedStyle(canvas).display !== "none");
    if (shown?.getAttribute("data-drawn") === "cpu")
      return painted && node.querySelector(".notatio-complex-plot-note") !== null;
    return marked || painted;
  });
}

/** A story's live render, as a fingerprint that changes when the render does: the markup of its SVGs and the
 * pixels of the canvases it shows, and nothing else -- an attribute or a control that follows the slider is not the
 * drawing. Empty until `hasDrawn`. Used to prove a slider move actually reached the driven component. */
function fingerprintOf(target: Locator): Promise<string> {
  return target.evaluate((node) =>
    [
      ...[...node.querySelectorAll("svg")].map((svg) => svg.outerHTML),
      ...[...node.querySelectorAll("canvas")]
        .filter((canvas) => getComputedStyle(canvas).display !== "none")
        .map((canvas) => canvas.toDataURL()),
    ].join("\n"),
  );
}

/** Sets a slider the way a reader's drag does: the native input's value, then a real `input` event. */
function setSlider(slider: Locator, value: string): Promise<void> {
  return slider.evaluate((input: HTMLInputElement, next) => {
    input.value = next;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

for (const [name, stories] of Object.entries(STORIES_DATA)) {
  const tag = tagByName.get(name);

  test.describe(name, () => {
    for (const story of stories) {
      test(story.caption, async ({ page }) => {
        test.skip(tag === undefined, `no component tag maps to wrapper name "${name}"`);
        // A story's expression may draw as another element than its page's (`ListPlot` on the
        // `Chart` page is a `<graphics-box>`). A `Manipulate` wraps its page's own element.
        const manipulated = Array.isArray(story.expr) && story.expr[0] === "Manipulate";
        const drawnBy = (!manipulated && renderingOf(story.expr as MathJsonExpression)?.tag) || tag!;

        const consoleErrors: string[] = [];
        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
        page.on("pageerror", (err) => consoleErrors.push(String(err)));

        await page.goto(`/reference/component/${name}#story/${story.id}`);

        // An attribute selector, not `#story/<id>` -- the id itself contains a literal `/`
        // (Stories.vue, mirroring ReferencePage.vue's `example/<id>` anchors), which a CSS ID
        // selector would need escaping for.
        const card = page.locator(`[id="story/${story.id}"]`);
        await expect(card).toBeVisible();

        // The custom element itself upgraded (Lit's constructor replaces the HTMLElement
        // fallback), not just present as an unresolved tag in the DOM.
        const el = card.locator(drawnBy).first();
        await expect(el).toBeVisible();
        await expect.poll(() => el.evaluate((node, t) => node instanceof customElements.get(t)!, drawnBy)).toBe(true);

        await assertDrew(el, drawnBy);

        expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
      });
    }
  });
}

// A `Manipulate(...)` story additionally proves its slider actually drives the wrapped
// component live -- not just that the initial render drew something (the loop above), but
// that moving the control's own native `<input type=range>` (dispatching a real `input`
// event, exactly what a reader's drag would fire) changes the driven element's render. Every
// `<notatio-manipulate>` holds its controls in a `.notatio-manip-host` div and the original
// slotted content as its other light-DOM child (manipulate-ui.ts, notatio-manipulate.ts) --
// that child is what gets fingerprinted: before, after, and back at the first value.
for (const [name, stories] of Object.entries(STORIES_DATA)) {
  const tag = tagByName.get(name);
  const manipulateStories = stories.filter((s) => Array.isArray(s.expr) && s.expr[0] === "Manipulate");
  if (manipulateStories.length === 0) continue;

  test.describe(`${name} (Manipulate)`, () => {
    for (const story of manipulateStories) {
      test(`${story.caption} -- the slider drives the render`, async ({ page }) => {
        test.skip(tag === undefined, `no component tag maps to wrapper name "${name}"`);

        await page.goto(`/reference/component/${name}#story/${story.id}`);
        const card = page.locator(`[id="story/${story.id}"]`);
        const manipulate = card.locator("notatio-manipulate").first();
        await expect(manipulate).toBeVisible();
        await expect
          .poll(() => manipulate.evaluate((n) => n instanceof customElements.get("notatio-manipulate")!))
          .toBe(true);

        const driven = manipulate.locator("> *:not(.notatio-manip-host)").first();
        await expect(driven).toBeVisible();

        // A discrete-choice control (a setter bar, not a slider) has no range input to
        // move -- skip rather than fail; its own "drew something" is already covered above.
        const slider = manipulate.locator(".notatio-manip-host input[type=range]").first();
        test.skip((await slider.count()) === 0, "no slider control on this Manipulate (a discrete choice, say)");

        // "Before" is a drawing, and one that has stopped changing: a figure in space draws its canvas only near
        // the viewport, and a first frame that a second replaces would read as a change the slider never made.
        // A plot that says why it drew nothing (an expression it could not read or lower) has failed.
        await driven.scrollIntoViewIfNeeded();
        let before = "";
        await expect(async () => {
          expect(await driven.locator(".notatio-complex-plot-status").allTextContents()).toEqual([]);
          expect(await hasDrawn(driven)).toBe(true);
          before = await fingerprintOf(driven);
          await page.waitForTimeout(500);
          expect(await fingerprintOf(driven)).toBe(before);
        }).toPass();

        // Move by an irrational-ish fraction of the range rather than to an endpoint: a
        // control whose own range spans a period (`{t, 0, 6.283}`, a phase) would otherwise
        // risk landing back on a numerically near-identical value. Snapped to the
        // control's own step, so an integer-stepped parameter (an order, a count) stays on
        // a value its own head actually accepts.
        const { from, to } = await slider.evaluate((input: HTMLInputElement) => {
          const min = Number(input.min);
          const max = Number(input.max);
          const span = max - min;
          const step = Number(input.step) || 0;
          let next = min + ((Number(input.value) - min + span * 0.37) % span);
          if (step > 0) next = min + Math.round((next - min) / step) * step;
          return { from: input.value, to: String(next) };
        });
        expect(Number(to)).not.toBe(Number(from));

        await setSlider(slider, to);
        await expect(async () => {
          expect(await hasDrawn(driven)).toBe(true);
          expect(await fingerprintOf(driven)).not.toBe(before);
        }).toPass();

        // And back: the drawing is the slider's value's, so the first value draws the first drawing again. A
        // render that was only still arriving would not. Not a portrait on the CPU, which refines against a
        // clock: two renders of one value need not stop at the same detail.
        if ((await driven.locator('canvas[data-drawn="cpu"]:visible').count()) > 0) return;
        await setSlider(slider, from);
        await expect(async () => expect(await fingerprintOf(driven)).toBe(before)).toPass();
      });
    }
  });
}
