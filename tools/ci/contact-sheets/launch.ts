// How the browser is launched for anything that draws or shoots WebGL plots: the contact sheets
// (`shoot.ts`) and the GPU stories (`web/tests/stories/playwright.gpu.config.ts`), so a story holds the
// sheet's capture setup.

/**
 * Field and complex plots draw on WebGL: headed under `xvfb-run`, on ANGLE's SwiftShader, as the GPU stories
 * run; headless Chromium on a runner leaves their canvases blank.
 *
 * A plot's frame is copied to a 2-D canvas of its own. With that canvas accelerated, a cell shot right after a
 * scroll shows the previous cell's tiles through it, although the canvas holds only its own drawing (as
 * `toDataURL` reads) and the DOM holds nothing of the other cell. So it is rastered in software.
 */
export const GPU_BROWSER_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--disable-accelerated-2d-canvas",
];
