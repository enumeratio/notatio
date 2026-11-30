// A reference page opened on `#example/<id>` hydrates without a class mismatch, and the targeted
// example is still marked once the page is up. The server renders no fragment, so the marker class
// may only arrive after hydration (theme/fragment.ts).
//
// Needs the built site: pnpm --filter @notatio/web run build && run test:hydration

import { expect, test } from "@playwright/test";

const PAGE = "/reference/symbol/ListPlot";
const ID = "example/pairs-filled";
const MARKER = "fragment-target";

test("an example anchor hydrates without a mismatch and stays marked", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) warnings.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (/hydration/i.test(error.message)) warnings.push(error.message);
  });
  await page.goto(`${PAGE}#${ID}`);
  const example = page.locator(`[id="${ID}"]`);
  await expect(example).toHaveClass(new RegExp(MARKER));
  await expect(example).toHaveClass(/ref-example/);
  // Hydration is done once every prerendered placeholder is claimed and the cells are defined.
  await page.waitForFunction(() => customElements.get("notatio-cell") !== undefined);
  await expect(example).toBeInViewport();
  expect(warnings).toEqual([]);
});
