// An Out cell whose evaluation returns an `Error(ErrorCode("incompatible-type", …), …)` inside a
// plot shows its message readably: the lines of a wrapped message sit one under the other and the
// text is visible. A plot's `line-height: 0` once reached the message and drew its lines on one another.
//
// Run with: pnpm --filter @notatio/web run test:stories

import { expect, test } from "@playwright/test";

test("a plot's error message wraps onto lines that do not overlap", async ({ page }) => {
  await page.goto("/docs/components/out");
  await page.locator(".vp-doc").waitFor();
  await page.evaluate(() => {
    const out = document.createElement("notatio-out");
    out.id = "error-probe";
    out.setAttribute("format", "epsil");
    out.setAttribute("value", 'RevolutionPlot3D([Sin("a"), t], [t, 0, 3])');
    out.setAttribute("evaluate", "");
    // Narrow, so the message has to wrap.
    out.style.display = "block";
    out.style.width = "220px";
    document.querySelector(".vp-doc")!.append(out);
  });
  const message = page.locator("#error-probe .notatio-error");
  await expect(message).toBeVisible();
  await expect(message).toContainText("incompatible-type");

  // One rectangle per rendered line of the message, top to bottom.
  const lines = await message.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Map<number, { top: number; bottom: number }>();
    for (const r of range.getClientRects()) {
      if (r.width === 0) continue;
      const line = tops.get(Math.round(r.top)) ?? { top: r.top, bottom: r.bottom };
      line.bottom = Math.max(line.bottom, r.bottom);
      tops.set(Math.round(r.top), line);
    }
    return [...tops.values()].toSorted((a, b) => a.top - b.top);
  });
  expect(lines.length, "the message wraps onto several lines").toBeGreaterThanOrEqual(2);
  // Each line starts below the middle of the one above it: lines drawn on one another begin at nearly the same height.
  for (let i = 1; i < lines.length; i++) {
    const above = lines[i - 1]!;
    expect(lines[i]!.top, `line ${i + 1} sits under line ${i}`).toBeGreaterThan((above.top + above.bottom) / 2);
  }
});
