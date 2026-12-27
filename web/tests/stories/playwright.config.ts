// Playwright config for the component-story smoke tests (tests/stories/*.spec.ts) -- kept out
// of `vp test` / `pnpm -r run test` / the CI gate (web/vite.config.ts scopes Vitest to
// `*.test.ts`, and these are `*.spec.ts`) because a real browser + the dev server is a
// different, slower kind of check. Run explicitly:
//
//   pnpm --filter @notatio/web run test:stories
//
// It starts and stops its own dev server, on a port `vp` doesn't reserve elsewhere.

import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.STORIES_PORT ?? 5613);

export default defineConfig({
  testDir: ".",
  // These need a headed browser and have their own config (playwright.gpu.config.ts); plot-sheet-capture is a
  // manual capture tool, not a check.
  testIgnore: ["gpu.spec.ts", "plot-sheet-capture.spec.ts"],
  globalSetup: "./warm-up.ts",
  // The first story's page load pays for transforming the whole element + compute-engine tree
  // from source (cold Vite dev transform); later ones reuse that cache and are fast. Generous
  // on purpose so a slow CI runner doesn't fail the smoke test over compile time.
  timeout: 180_000,
  expect: { timeout: 120_000 },
  // Test-level, so the nightly job can `--shard` one spec file across runners; one worker
  // each, as one dev server's cold transforms don't like company.
  fullyParallel: true,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    navigationTimeout: 120_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The whole element + compute-engine tree, resolved from source: a cold first page can
    // take a while to transform, hence the long timeouts above and here.
    command: `pnpm exec vitepress dev --port ${PORT}`,
    cwd: "../..",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    // A cold dev server took about 170 s to answer on two CPUs.
    timeout: 300_000,
  },
});
