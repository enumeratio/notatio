// Playwright config for the WebGL2 specs (gpu.spec.ts), kept apart from the headless one: they run
// headed, on ANGLE's SwiftShader, as the portraits are heavy to shade in software.
// There is no display on a build box; run under a virtual one:
//
//   cd web && xvfb-run -a node node_modules/@playwright/test/cli.js test -c tests/stories/playwright.gpu.config.ts
//
// On two CPUs the 68 tests take about 8 minutes; the nightly job shards them (`--shard=n/3`).
//
// `xvfb-run -a` picks its own free display; never point this at a real one.

import { defineConfig, devices } from "@playwright/test";
import { GPU_BROWSER_ARGS } from "../../../tools/ci/contact-sheets/launch.ts";

const PORT = Number(process.env.STORIES_PORT ?? 5614);

export default defineConfig({
  testDir: ".",
  testMatch: ["gpu.spec.ts", "plot-canvases.spec.ts", "plot-sheet-capture.spec.ts", "graphics-3d.spec.ts"],
  timeout: 180_000,
  expect: { timeout: 120_000 },
  // Test-level, so the nightly job can `--shard` the one spec file across runners.
  fullyParallel: true,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    navigationTimeout: 120_000,
    headless: false,
    launchOptions: {
      args: GPU_BROWSER_ARGS,
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec vitepress dev --port ${PORT}`,
    cwd: "../..",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    // A cold dev server took about 170 s to answer on two CPUs.
    timeout: 300_000,
  },
});
