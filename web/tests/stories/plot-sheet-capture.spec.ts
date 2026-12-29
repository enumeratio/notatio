// What a contact sheet shows of a plot's canvas (BL-662): shot cell after cell, a WebGL plot's 2-D canvas must show
// its own drawing and nothing of the cell above it. Run with playwright.gpu.config.ts under `xvfb-run -a`.
//
// This story reads screenshots, as the sheet does, so it launches with the sheet's arguments
// (`SHEET_BROWSER_ARGS`, which say why): drop the flag from them and the story is red. Its other assertions read
// the canvas's backing store, which is the same in both sets.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { SHEET_BROWSER_ARGS } from "../../../tools/ci/contact-sheets/launch.ts";

test.use({
  viewport: { width: 1100, height: 900 },
  launchOptions: { headless: false, args: SHEET_BROWSER_ARGS },
});

/**
 * How far a screenshot of `cell` departs from the cell's WebGL plot canvas, read from its backing store:
 * the share of the canvas's inner area where a drawn pixel is not what the shot shows, or an undrawn
 * pixel is not the background around it. Another plot's tiles showing through the canvas read as a share
 * of a few percent; the canvas's own antialiasing, under 0.1%.
 *
 * A canvas may hold lines on a clear ground or a fill over all of it (a density plot, a filled contour plot), so
 * the background is read where the canvas drew nothing, and a pixel inside a fill must show that fill's color.
 */
async function departure(page: Page, cell: Locator, png: Buffer): Promise<{ share: number; area: number }> {
  const canvas = cell.locator("canvas.graphics-box-field").first();
  const [cellBox, canvasBox] = await Promise.all([cell.boundingBox(), canvas.boundingBox()]);
  return canvas.evaluate(
    async (node, [shot, cb, kb]) => {
      const c = node as HTMLCanvasElement;
      const inset = 6;
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
      const seen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      seen.drawImage(bitmap, 0, 0);
      const own = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      const scale = c.width / (kb as any).width;
      const x0 = Math.round((kb as any).x - (cb as any).x) + inset;
      const y0 = Math.round((kb as any).y - (cb as any).y) + inset;
      const w = Math.round((kb as any).width) - 2 * inset;
      const h = Math.round((kb as any).height) - 2 * inset;
      const px = seen.getImageData(x0, y0, w, h).data;
      // The canvas sits at a fractional position, so a line may land a pixel off: each check looks one pixel around.
      const around = (x: number, y: number, test: (xx: number, yy: number) => boolean) => {
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && test(xx, yy)) return true;
          }
        return false;
      };
      /** The canvas's own pixel under the shot's (x, y), as an index into `own`. */
      const ownAt = (x: number, y: number) =>
        (Math.round((y + inset) * scale) * c.width + Math.round((x + inset) * scale)) * 4;
      const ownAlpha = (x: number, y: number) => own[ownAt(x, y) + 3];
      const near = (a: Uint8ClampedArray, i: number, b: ArrayLike<number>, j: number, by: number) =>
        Math.abs(a[i] - b[j]) <= by && Math.abs(a[i + 1] - b[j + 1]) <= by && Math.abs(a[i + 2] - b[j + 2]) <= by;
      // Background: the most common color where the canvas drew nothing, here or a pixel around.
      const tally = new Map<number, number>();
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (around(x, y, (xx, yy) => ownAlpha(xx, yy) > 0)) continue;
          const i = (y * w + x) * 4;
          const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
          tally.set(key, (tally.get(key) ?? 0) + 1);
        }
      // A canvas filled edge to edge has no background to read: every pixel of it is then held to its fill.
      const top = [...tally].toSorted((a, b) => b[1] - a[1])[0]?.[0];
      const bg = top === undefined ? undefined : [top >> 16, (top >> 8) & 255, top & 255];
      const isBg = (i: number) => bg !== undefined && near(px, i, bg, 0, 12);
      /** Inside a fill: solid, as is every pixel around it, in one color (a ramp turns slowly). */
      const filled = (x: number, y: number) => {
        const at = ownAt(x, y);
        return !around(x, y, (xx, yy) => own[ownAt(xx, yy) + 3] !== 255 || !near(own, at, own, ownAt(xx, yy), 12));
      };
      let off = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          // Something shown where the canvas drew nothing, nothing shown where it drew solid, or another
          // color shown inside a fill.
          if (!isBg((y * w + x) * 4) && !around(x, y, (xx, yy) => ownAlpha(xx, yy) > 0)) off++;
          else if (ownAlpha(x, y) !== 255) continue;
          else if (
            filled(x, y)
              ? !near(px, (y * w + x) * 4, own, ownAt(x, y), 16)
              : !around(x, y, (xx, yy) => !isBg((yy * w + xx) * 4))
          )
            off++;
        }
      return { share: off / (w * h), area: w * h };
    },
    [png.toString("base64"), cellBox, canvasBox] as const,
  );
}

test("a plot's canvas shows only its own drawing, shot right after the SVG plot above it", async ({ page }) => {
  await page.goto("/reference/symbol/ContourPlot");
  const cells = page.locator(".ref-example");
  const plots = page.locator(".ref-example graphics-box");
  // `trig-sum` is drawn from its grid, as SVG: the layout below needs an SVG plot above a WebGL one.
  const gridDrawn = page.locator('[id="example/trig-sum"] graphics-box');
  await page.locator('[id="example/trig-sum"]').scrollIntoViewIfNeeded();
  await expect(gridDrawn).toHaveCount(1);
  await gridDrawn.evaluate((box) => {
    const value = box.getAttribute("value") ?? "";
    if (!value.includes("Gpu")) box.setAttribute("value", value.replace(/\)\s*$/, ", Gpu -> False)"));
  });
  await expect(gridDrawn).toHaveAttribute("value", /Gpu -> False\)$/);
  await expect(async () => {
    const n = await plots.count();
    expect(n).toBeGreaterThan(0);
    await expect(page.locator(".ref-example graphics-box[data-drawn]")).toHaveCount(n, { timeout: 5_000 });
  }).toPass();
  // The layout that shows the ghost: `trig-sum`, an SVG plot of many colored lines, directly above `elliptic-curve`,
  // a WebGL plot. Without it the walk below passes with or without the flag, so a moved or changed row fails here.
  const ids = await cells.evaluateAll((all) => all.map((cell) => cell.id.replace(/^example\//, "")));
  const above = ids.indexOf("trig-sum");
  expect(above, "ContourPlot's page has an example `trig-sum`").toBeGreaterThanOrEqual(0);
  expect(ids[above + 1], "`elliptic-curve` is the example directly below `trig-sum`").toBe("elliptic-curve");
  expect(
    await cells.nth(above).locator("graphics-box canvas.graphics-box-field").count(),
    "`trig-sum` is an SVG plot, with no canvas",
  ).toBe(0);
  expect(await cells.nth(above).locator("graphics-box svg").count(), "`trig-sum` draws an SVG plot").toBeGreaterThan(0);
  expect(
    await cells
      .nth(above + 1)
      .locator("graphics-box canvas.graphics-box-field")
      .count(),
    "`elliptic-curve` is a WebGL plot",
  ).toBe(1);
  let checked = 0;
  // The contact sheets' way: scroll to each cell in page order and shoot it at once.
  for (let k = 0; k < (await cells.count()); k++) {
    const cell = cells.nth(k);
    await cell.scrollIntoViewIfNeeded();
    const png = await cell.screenshot();
    if ((await cell.locator("canvas.graphics-box-field").count()) === 0) continue;
    const { share, area } = await departure(page, cell, png);
    expect(area).toBeGreaterThan(10_000);
    expect(share, `${ids[k]}'s shot shows something its own canvas does not hold`).toBeLessThan(0.005);
    checked++;
  }
  expect(checked, "the page has WebGL plots to check").toBeGreaterThan(1);
});
