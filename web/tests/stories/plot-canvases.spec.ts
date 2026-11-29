// What a plot's own canvas shows when a page holds several (BL-662): one shared WebGL context copies
// each frame to a 2-D canvas per plot. Run with playwright.gpu.config.ts under `xvfb-run -a`.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * How far a screenshot of `cell` departs from the cell's WebGL plot canvas, read from its backing store:
 * the share of the canvas's inner area where a drawn pixel is not what the shot shows, or an undrawn
 * pixel is not the background around it. Another plot's tiles showing through the canvas read as a share
 * of a few percent; the canvas's own antialiasing, under 0.1%.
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
      // Background: the most common color in the region (a curve may start in any corner).
      const tally = new Map<number, number>();
      for (let i = 0; i < px.length; i += 4) {
        const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
        tally.set(key, (tally.get(key) ?? 0) + 1);
      }
      const top = [...tally].toSorted((a, b) => b[1] - a[1])[0][0];
      const bg = [top >> 16, (top >> 8) & 255, top & 255];
      // The canvas sits at a fractional position, so a line may land a pixel off: each check looks one pixel around.
      const isBg = (i: number) =>
        Math.abs(px[i] - bg[0]) <= 12 && Math.abs(px[i + 1] - bg[1]) <= 12 && Math.abs(px[i + 2] - bg[2]) <= 12;
      const around = (x: number, y: number, test: (xx: number, yy: number) => boolean) => {
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && test(xx, yy)) return true;
          }
        return false;
      };
      const ownAlpha = (x: number, y: number) =>
        own[(Math.round((y + inset) * scale) * c.width + Math.round((x + inset) * scale)) * 4 + 3];
      let off = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          // Something shown where the canvas drew nothing, or nothing shown where it drew solid.
          if (!isBg((y * w + x) * 4) && !around(x, y, (xx, yy) => ownAlpha(xx, yy) > 0)) off++;
          else if (ownAlpha(x, y) === 255 && !around(x, y, (xx, yy) => !isBg((yy * w + xx) * 4))) off++;
        }
      return { share: off / (w * h), area: w * h };
    },
    [png.toString("base64"), cellBox, canvasBox] as const,
  );
}

/** Writes `values` as cards, one plot each, at the top of the page, and waits for every plot to be mounted. */
async function stage(page: Page, values: string[]): Promise<Locator> {
  await page.goto("/explore/zeta/");
  const write = (values: string[]) => {
    document.querySelector("#plot-stage")?.remove();
    const root = document.createElement("div");
    root.id = "plot-stage";
    root.style.cssText = "position:relative;z-index:1000;background:#fff;padding:8px";
    for (const value of values) {
      const card = document.createElement("div");
      card.className = "stage-card";
      card.style.cssText = "margin:0 0 24px;border:1px solid #ddd;background:#fff";
      const plot = document.createElement("graphics-box");
      plot.setAttribute("value", value);
      card.append(plot);
      root.append(card);
    }
    document.body.prepend(root);
  };
  const cards = page.locator("#plot-stage .stage-card");
  // A cold dev server may reload the page once while it optimizes the plot's modules, which drops the cards: write them again.
  await expect(async () => {
    await page.evaluate(write, values);
    await expect(cards.locator("graphics-box[data-rendered]")).toHaveCount(values.length, { timeout: 30_000 });
  }).toPass();
  return cards;
}

test.use({ viewport: { width: 1100, height: 900 } });

test("a plot's canvas shows only its own drawing, cell after cell down a reference page", async ({ page }) => {
  await page.goto("/reference/symbol/ContourPlot");
  const cells = page.locator(".ref-example");
  const plots = page.locator(".ref-example graphics-box");
  await expect(async () => {
    const n = await plots.count();
    expect(n).toBeGreaterThan(0);
    await expect(page.locator(".ref-example graphics-box[data-rendered]")).toHaveCount(n, { timeout: 5_000 });
  }).toPass();
  let checked = 0;
  // The contact sheets' way: scroll to each cell in page order and shoot it at once.
  for (let k = 0; k < (await cells.count()); k++) {
    const cell = cells.nth(k);
    await cell.scrollIntoViewIfNeeded();
    const png = await cell.screenshot();
    if ((await cell.locator("canvas.graphics-box-field").count()) === 0) continue;
    const { share, area } = await departure(page, cell, png);
    expect(area).toBeGreaterThan(10_000);
    expect(share, `cell ${k}'s shot shows something its own canvas does not hold`).toBeLessThan(0.005);
    checked++;
  }
  expect(checked, "the page has WebGL plots to check").toBeGreaterThan(1);
});

/** How many pixels of the plot canvas are drawn, from its backing store. */
const drawnPixels = (canvas: Locator) =>
  canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement;
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    let drawn = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) drawn++;
    return drawn;
  });

test("twenty WebGL plots on one page all draw, over a scroll to the end and back", async ({ page }) => {
  const cards = await stage(
    page,
    Array.from({ length: 20 }, (_, k) => `ContourPlot(y^2 == x^3 - x + ${k / 50}, (x, -2, 2), (y, -2, 2))`),
  );
  const drawn = async (k: number) => {
    const canvas = cards.nth(k).locator("canvas.graphics-box-field");
    await canvas.scrollIntoViewIfNeeded();
    await expect(async () => expect(await drawnPixels(canvas)).toBeGreaterThan(50)).toPass();
  };
  // The browser keeps about sixteen live WebGL contexts; the plots share one, so none is lost along the way.
  for (let k = 0; k < 20; k++) await drawn(k);
  for (let k = 19; k >= 0; k--) await drawn(k);
  for (const k of [0, 9, 19]) await drawn(k);
});
