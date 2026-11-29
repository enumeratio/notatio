// How the browser is launched for anything that draws or shoots WebGL plots: the contact sheets
// (`shoot.ts`) and the GPU stories (`web/tests/stories/playwright.gpu.config.ts`).

/**
 * Field and complex plots draw on WebGL: headed under `xvfb-run`, on ANGLE's SwiftShader, as the GPU stories
 * run; headless Chromium on a runner leaves their canvases blank. This is what a story that reads a canvas's
 * backing store uses: readers have an accelerated 2-D canvas, and the copy from the shared WebGL context into
 * it is what those stories cover.
 */
export const GPU_BROWSER_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

/**
 * What the contact sheets, and a story that reads screenshots, use: `GPU_BROWSER_ARGS` and a 2-D canvas rastered in
 * software.
 *
 * The case: a plot's frame is copied to a 2-D canvas of its own, over its SVG frame. In headed Chromium on SwiftShader
 * under xvfb, a cell shot right after a scroll shows the previous cell's compositor tiles through that canvas (an SVG
 * plot of many colored lines directly above a WebGL-backed one: the lines and their tick label appear behind the
 * second plot's curve), although the canvas holds only its own drawing (`toDataURL`) and the DOM holds nothing of the
 * other cell. Seen on Chromium 153.0.8010.12 (Playwright 1.63.0); after a browser bump, try removing the flag and run
 * `web/tests/stories/plot-sheet-capture.spec.ts` (it fails while the ghost is there).
 *
 * `--disable-gpu-compositing` removes it too, and is not used: this one touches only the 2-D canvas.
 */
export const SHEET_BROWSER_ARGS = [...GPU_BROWSER_ARGS, "--disable-accelerated-2d-canvas"];
