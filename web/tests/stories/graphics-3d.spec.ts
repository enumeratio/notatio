// The WebGL backend of `<graphics-3d-box>`, read from each element's canvas backing store (not a screenshot), on
// ANGLE's SwiftShader and the config's default arguments. Run with playwright.gpu.config.ts under `xvfb-run -a`.
// The boxes are built here in Node, with the same functions the page uses and the same camera (`graphics3dFrame`),
// handed to the element as `box`, and each check is a count or a position read from pixels, never a golden.

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { graphics3d, graphicsComplex3d, point3d, polygon3d, type Box } from "../../../packages/boxes/src/index.ts";
import { graphics3dFrame, type Graphics3dView } from "../../../packages/frontend/src/graphics-3d-frame.ts";
import { lightDirection } from "../../../packages/frontend/src/graphics-3d-lighting.ts";
import { parametricSurfaceBox, type SurfaceGrids } from "../../../packages/frontend/src/parametric-surface.ts";
import type { Triple } from "../../../packages/frontend/src/extent.ts";

/** What an init script keeps of the page's GL traffic: contexts made, geometry uploads, and buffers alive. */
function installCounters(): void {
  const w = window as any;
  w.__gl = { contexts: [] as WebGL2RenderingContext[], uploads: 0, live: new Map<WebGLBuffer, number>() };
  const watch = (proto: any): void => {
    const original = proto.getContext;
    proto.getContext = function (this: unknown, type: string, ...rest: unknown[]) {
      const context = original.call(this, type, ...rest);
      if (type === "webgl2" && context && !w.__gl.contexts.includes(context)) w.__gl.contexts.push(context);
      return context;
    };
  };
  watch(HTMLCanvasElement.prototype);
  if (typeof OffscreenCanvas === "function") watch(OffscreenCanvas.prototype);
  const P = WebGL2RenderingContext.prototype as any;
  const geometry = (gl: WebGL2RenderingContext, target: number): boolean =>
    target === gl.ARRAY_BUFFER || target === gl.ELEMENT_ARRAY_BUFFER;
  for (const name of ["bufferData", "bufferSubData"]) {
    const original = P[name];
    P[name] = function (this: WebGL2RenderingContext, target: number, ...rest: any[]) {
      if (geometry(this, target)) {
        w.__gl.uploads++;
        if (name === "bufferData") {
          const binding = target === this.ARRAY_BUFFER ? this.ARRAY_BUFFER_BINDING : this.ELEMENT_ARRAY_BUFFER_BINDING;
          const buffer = this.getParameter(binding) as WebGLBuffer;
          w.__gl.live.set(buffer, typeof rest[0] === "number" ? rest[0] : rest[0].byteLength);
        }
      }
      return original.call(this, target, ...rest);
    };
  }
  const del = P.deleteBuffer;
  P.deleteBuffer = function (this: WebGL2RenderingContext, buffer: WebGLBuffer) {
    w.__gl.live.delete(buffer);
    return del.call(this, buffer);
  };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(installCounters);
});

interface Mount {
  readonly id: string;
  readonly box: Box;
  /** Where the element sits, in CSS pixels from the page's top left; default stacked in a column. */
  readonly azimuth?: number;
  readonly elevation?: number;
}

/** Writes the boxes as `<graphics-3d-box>` elements at the top of a page and waits for a frame from each (or says why not). */
async function stage(page: Page, mounts: readonly Mount[], backend = "webgl"): Promise<void> {
  await page.goto("/explore/zeta/");
  const write = (json: string) => {
    const items = JSON.parse(json) as { id: string; box: unknown }[];
    document.querySelector("#g3-stage")?.remove();
    const root = document.createElement("div");
    root.id = "g3-stage";
    root.style.cssText =
      "position:relative;z-index:1000;background:#fff;padding:8px;display:flex;flex-wrap:wrap;gap:16px";
    for (const { id, box } of items) {
      const element = document.createElement("graphics-3d-box") as any;
      element.id = id;
      element.box = box;
      root.append(element);
    }
    document.body.prepend(root);
  };
  // A cold dev server may reload the page once while it optimizes modules, which drops the stage: write it again.
  await expect(async () => {
    await page.evaluate(write, JSON.stringify(mounts.map(({ id, box }) => ({ id, box }))));
    const ready = backend === "webgl" ? "[data-frames]" : `[data-backend="${backend}"]`;
    await expect(page.locator(`#g3-stage graphics-3d-box${ready}`)).toHaveCount(mounts.length, { timeout: 60_000 });
  }).toPass();
}

/** The canvas of element `id` as straight RGBA, row 0 first. */
async function pixels(page: Page, id: string): Promise<{ w: number; h: number; rgba: Uint8ClampedArray }> {
  const out = await page.evaluate((id) => {
    const canvas = document.querySelector<HTMLCanvasElement>(`#${id} canvas`)!;
    const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    return { w: canvas.width, h: canvas.height, rgba: Array.from(data) };
  }, id);
  return { w: out.w, h: out.h, rgba: Uint8ClampedArray.from(out.rgba) };
}

type Image = Awaited<ReturnType<typeof pixels>>;
const at = (image: Image, x: number, y: number): [number, number, number, number] => {
  const i =
    (Math.max(0, Math.min(image.h - 1, Math.round(y))) * image.w + Math.max(0, Math.min(image.w - 1, Math.round(x)))) *
    4;
  return [image.rgba[i]!, image.rgba[i + 1]!, image.rgba[i + 2]!, image.rgba[i + 3]!];
};
const luma = ([r, g, b]: readonly number[]): number => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;

// ── Boxes, built as the page builds them ─────────────────────────────────────────────────

const grids = (
  nu: number,
  nv: number,
  f: (u: number, v: number) => Triple,
  u: [number, number],
  v: [number, number],
): SurfaceGrids => {
  const us = Array.from({ length: nu }, (_, i) => u[0] + ((u[1] - u[0]) * i) / (nu - 1));
  const vs = Array.from({ length: nv }, (_, j) => v[0] + ((v[1] - v[0]) * j) / (nv - 1));
  const rows = vs.map((vv) => us.map((uu) => f(uu, vv)));
  return {
    us,
    vs,
    x: rows.map((r) => r.map((p) => p[0])),
    y: rows.map((r) => r.map((p) => p[1])),
    z: rows.map((r) => r.map((p) => p[2])),
  };
};
const sphereGrids = (nu = 65, nv = 129): SurfaceGrids =>
  grids(
    nu,
    nv,
    (t, p) => [Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t)],
    [0, Math.PI],
    [0, 2 * Math.PI],
  );
const torusGrids = (): SurfaceGrids =>
  grids(
    49,
    25,
    (u, v) => [(2 + Math.cos(v)) * Math.cos(u), (2 + Math.cos(v)) * Math.sin(u), Math.sin(v)],
    [0, 2 * Math.PI],
    [0, 2 * Math.PI],
  );
const moebiusGrids = (): SurfaceGrids =>
  grids(
    97,
    9,
    (u, v) => [
      Math.cos(u) * (1 + (v / 2) * Math.cos(u / 2)),
      Math.sin(u) * (1 + (v / 2) * Math.cos(u / 2)),
      (v / 2) * Math.sin(u / 2),
    ],
    [0, 2 * Math.PI],
    [-1, 1],
  );

const PLAIN = { axes: false, mesh: "None", color: "#c0c0c0" } as const;

/** Where a data point lands on an element's canvas: the frame's own projection, scaled to the canvas. */
const onCanvas = (box: Box, view: Graphics3dView, image: Image) => {
  const frame = graphics3dFrame(box, view)!;
  const scale = image.w / frame.width;
  return {
    frame,
    point: (p: Triple): [number, number, number] => {
      const q = frame.at(p)!;
      return [q[0] * scale, q[1] * scale, q[2]];
    },
  };
};

// ── Stories ──────────────────────────────────────────────────────────────────────────────

test("a sphere's silhouette is a disc of the radius the camera gives it, within a pixel", async ({ page }) => {
  const view = { azimuth: 30, elevation: 20, zoom: 1 };
  const box = parametricSurfaceBox(sphereGrids(), { ...PLAIN, ...view });
  await stage(page, [{ id: "sphere", box }]);
  const image = await pixels(page, "sphere");
  const { frame, point } = onCanvas(box, view, image);
  const center = point([0, 0, 0]);
  // The silhouette of the mesh is its vertices' farthest reach from the center.
  const reach = Math.max(
    ...frame.entries[0]!.vertices!.map((v) => Math.hypot(point(v)[0] - center[0], point(v)[1] - center[1])),
  );
  let covered = 0;
  let [sx, sy] = [0, 0];
  for (let y = 0; y < image.h; y++)
    for (let x = 0; x < image.w; x++) {
      const a = image.rgba[(y * image.w + x) * 4 + 3]!;
      covered += a / 255;
      sx += (x * a) / 255;
      sy += (y * a) / 255;
    }
  const radius = Math.sqrt(covered / Math.PI);
  expect(Math.abs(radius - reach), `radius ${radius} against the camera's ${reach}`).toBeLessThan(1);
  // And it is where the camera puts the center.
  expect(Math.abs(sx / covered - center[0])).toBeLessThan(1);
  expect(Math.abs(sy / covered - center[1])).toBeLessThan(1);
});

test("a torus seen from above shows the background through its hole", async ({ page }) => {
  const view = { azimuth: 20, elevation: 90, zoom: 1 };
  const box = parametricSurfaceBox(torusGrids(), { ...PLAIN, ...view });
  await stage(page, [{ id: "torus", box }]);
  const image = await pixels(page, "torus");
  const { point } = onCanvas(box, view, image);
  const center = point([0, 0, 0]);
  // The hole is a unit radius around the axis; the tube's crest is at 2.
  const hole = at(image, center[0], center[1]);
  const ring = at(image, ...(point([2, 0, 0]).slice(0, 2) as [number, number]));
  expect(hole[3], "the hole is empty").toBeLessThan(8);
  expect(ring[3], "the tube is opaque").toBeGreaterThan(250);
  // Half a unit in from the inner edge, all round the hole, is still empty.
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const p = point([0.6 * Math.cos(a), 0.6 * Math.sin(a), 0]);
    expect(at(image, p[0], p[1])[3]).toBeLessThan(8);
  }
});

/** Two planes crossing along the y axis: `z = x` in red and `z = -x` in blue, one quad each. */
const crossingPlanes = (azimuth: number, extra: Box[] = []): Box => {
  const quad = (z: (x: number) => number, color: string): Box =>
    graphicsComplex3d(
      [
        [-1, -1, z(-1)],
        [1, -1, z(1)],
        [1, 1, z(1)],
        [-1, 1, z(-1)],
      ],
      [polygon3d({ Indices: [[0, 1, 2, 3]], FaceColors: [color] })],
    );
  return graphics3d([quad((x) => x, "#d62728"), quad((x) => -x, "#1f77b4"), ...extra], {
    PlotRange: [
      [-1, 1],
      [-1, 1],
      [-1, 1],
    ],
    Axes: false,
    Framing: "Fixed",
    BoxRatios: [1, 1, 1],
    Azimuth: azimuth,
    Elevation: 0,
  });
};

test("two crossing planes each show on their own side of the line, and the painter's drawing differs", async ({
  page,
}) => {
  // Looking along -x from +x: the plane z = x is the nearer where z is above zero, and z = -x where it is below.
  // A hidden point with a depth cue is something only the painter reads, so the same planes go to it.
  const painterOnly = point3d({ Points: [[0, 0, 0]], DepthCue: 0.45, PointSize: 0.01 });
  await stage(page, [{ id: "gl", box: crossingPlanes(90) }]);
  const image = await pixels(page, "gl");
  const { point } = onCanvas(crossingPlanes(90), { azimuth: 90, elevation: 0, zoom: 1 }, image);
  const upper = point([0, 0, 0.6]);
  const lower = point([0, 0, -0.6]);
  const [u, l] = [at(image, upper[0], upper[1]), at(image, lower[0], lower[1])];
  expect(u[0], "above the line the red plane is in front").toBeGreaterThan(u[2] + 40);
  expect(l[2], "below it the blue plane is in front").toBeGreaterThan(l[0] + 40);

  await stage(page, [{ id: "painter", box: crossingPlanes(90, [painterOnly]) }], "painter");
  const svg = await page.evaluate(() => document.querySelector("#painter svg")!.outerHTML);
  // The painter sorts whole faces on their mean depth, and both planes' single faces are at the same depth: one is
  // drawn over the other across the whole overlap, so the two halves are the same color.
  // A lit face's fill is `color-mix(in srgb, <color> N%, #000000)`: read its base color.
  const order = [...svg.matchAll(/<polygon points="[^"]+" fill="([^"]+)"/g)].map(
    (m) => m[1].match(/#[0-9a-f]{6}/i)?.[0],
  );
  expect(order.filter((c) => c === "#d62728" || c === "#1f77b4")).toHaveLength(2);
  const [first, second] = order.filter((c) => c === "#d62728" || c === "#1f77b4");
  expect(first).not.toBe(second);
  // The painter has one winner over the crossing, where the backend has two: that is the difference this story is for.
  expect(new Set([u[0] > u[2], l[0] > l[2]]).size, "the backend shows both planes").toBe(2);
});

test("a Möbius strip has no dark band along its seam", async ({ page }) => {
  const view = { azimuth: 90, elevation: 55, zoom: 1.2 };
  const box = parametricSurfaceBox(moebiusGrids(), { ...PLAIN, ...view });
  await stage(page, [{ id: "moebius", box }]);
  const image = await pixels(page, "moebius");
  const { point } = onCanvas(box, view, image);
  const strip = (u: number, v: number): Triple => [
    Math.cos(u) * (1 + (v / 2) * Math.cos(u / 2)),
    Math.sin(u) * (1 + (v / 2) * Math.cos(u / 2)),
    (v / 2) * Math.sin(u / 2),
  ];
  const along = (u: number): number => {
    let sum = 0;
    let count = 0;
    for (let k = 0; k <= 24; k++) {
      const [x, y] = point(strip(u, -0.8 + (1.6 * k) / 24));
      const p = at(image, x, y);
      if (p[3] > 250) {
        sum += luma(p);
        count++;
      }
    }
    expect(count, `the strip is drawn at u = ${u}`).toBeGreaterThan(12);
    return sum / count;
  };
  // The seam is where u wraps (0 and 2 pi); its neighbors are a few grid steps either side.
  const seam = (along(0.002) + along(2 * Math.PI - 0.002)) / 2;
  const neighbors = (along(0.35) + along(2 * Math.PI - 0.35)) / 2;
  expect(Math.abs(seam - neighbors) / neighbors, `seam ${seam}, neighbors ${neighbors}`).toBeLessThan(0.08);
});

test("a lit sphere is brightest toward the light and falls away from it along a meridian", async ({ page }) => {
  const view = { azimuth: 0, elevation: 0, zoom: 1 };
  const box = parametricSurfaceBox(sphereGrids(), { ...PLAIN, ...view, color: "#e0e0e0" });
  await stage(page, [{ id: "lit", box }]);
  const image = await pixels(page, "lit");
  const { frame, point } = onCanvas(box, view, image);
  const center = point([0, 0, 0]);
  const radius = Math.max(
    ...frame.entries[0]!.vertices!.map((v) => Math.hypot(point(v)[0] - center[0], point(v)[1] - center[1])),
  );
  // The brightest pixels' center.
  let best = 0;
  for (let i = 0; i < image.rgba.length; i += 4)
    best = Math.max(best, luma([image.rgba[i]!, image.rgba[i + 1]!, image.rgba[i + 2]!]));
  let [bx, by, bn] = [0, 0, 0];
  for (let y = 0; y < image.h; y++)
    for (let x = 0; x < image.w; x++) {
      const p = at(image, x, y);
      if (p[3] > 250 && luma(p) >= best - 2) {
        bx += x;
        by += y;
        bn++;
      }
    }
  const [lx, ly] = lightDirection();
  // The light is toward (lx, ly) on the screen's right and up; a sphere's brightest point is under it.
  const expected = [center[0] + radius * lx, center[1] - radius * ly];
  expect(Math.hypot(bx / bn - expected[0], by / bn - expected[1]), "brightest point").toBeLessThan(0.06 * radius);
  // From there through the center to the far rim, brightness never rises.
  const direction = [center[0] - bx / bn, center[1] - by / bn];
  const length = Math.hypot(direction[0]!, direction[1]!);
  let previous = Infinity;
  const steps = 40;
  const total = length + radius * 0.97;
  for (let k = 0; k <= steps; k++) {
    const t = (k / steps) * total;
    const p = at(image, bx / bn + (direction[0]! / length) * t, by / bn + (direction[1]! / length) * t);
    expect(p[3]).toBeGreaterThan(250);
    expect(luma(p), `step ${k}`).toBeLessThanOrEqual(previous + 2);
    previous = luma(p);
  }
  expect(luma(at(image, bx / bn, by / bn)) - previous).toBeGreaterThan(40);
});

test("a mesh line shows on the near side of an opaque sphere and not on the far side", async ({ page }) => {
  const view = { azimuth: 90, elevation: 30, zoom: 1 };
  const lined = parametricSurfaceBox(sphereGrids(), { ...PLAIN, ...view, mesh: 1, color: "#e8e8e8" });
  const bare = parametricSurfaceBox(sphereGrids(), { ...PLAIN, ...view, color: "#e8e8e8" });
  await stage(page, [
    { id: "lined", box: lined },
    { id: "bare", box: bare },
  ]);
  const [a, b] = [await pixels(page, "lined"), await pixels(page, "bare")];
  const { point } = onCanvas(lined, view, a);
  // How much darker the lined picture is within a pixel of a point: the line, wherever it was drawn.
  const ink = (p: readonly number[]): number => {
    let most = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        most = Math.max(most, luma(at(b, p[0]! + dx, p[1]! + dy)) - luma(at(a, p[0]! + dx, p[1]! + dy)));
    return most;
  };
  // `Mesh -> 1` is the equator and the meridian at phi = pi, on the side of -x: the far side from a viewer at +x.
  // The equator's near half is toward +x (cos p > 0) and its far half toward -x.
  const equator = (p: number): Triple => [Math.cos(p), Math.sin(p), 0];
  const near: number[] = [];
  const far: number[] = [];
  const meridian: number[] = [];
  // A point is on the near side when it is nearer than the center by some margin, and on the far side when it is farther.
  const depth = point([0, 0, 0])[2];
  const MARGIN = 0.15;
  const read = (into: number[], p: Triple, side: 1 | -1): void => {
    const q = point(p);
    if (side * (q[2] - depth) > MARGIN) into.push(ink(q));
  };
  for (let k = 0; k <= 200; k++) {
    const phi = (k / 200) * 2 * Math.PI;
    read(near, equator(phi), 1);
    read(far, equator(phi), -1);
    const theta = (k / 200) * Math.PI;
    read(meridian, [-Math.sin(theta), 0, Math.cos(theta)], -1);
  }
  expect(near.length).toBeGreaterThan(20);
  expect(far.length).toBeGreaterThan(20);
  expect(meridian.length).toBeGreaterThan(20);
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  expect(mean(near), "the near half of the equator is inked").toBeGreaterThan(40);
  expect(mean(far), "the far half is not").toBeLessThan(6);
  expect(mean(meridian), "the far meridian is not").toBeLessThan(6);
});

test("a transparent plane over an opaque one shows the mix, not either color alone", async ({ page }) => {
  const sheet = (z: number, x0: number, x1: number, color: string, opacity?: number): Box =>
    graphicsComplex3d(
      [
        [x0, -1, z],
        [x1, -1, z],
        [x1, 1, z],
        [x0, 1, z],
      ],
      [polygon3d({ Indices: [[0, 1, 2, 3]], FaceColors: [color], ...(opacity !== undefined && { Opacity: opacity }) })],
    );
  const view = { azimuth: 0, elevation: 90, zoom: 1 };
  // The opaque red sheet spans x in -1..0.2 and the half-clear blue one 0..1, above it: they overlap on 0..0.2.
  const box = graphics3d([sheet(0, -1, 0.2, "#ff0000"), sheet(0.3, 0, 1, "#0000ff", 0.5)], {
    PlotRange: [
      [-1, 1],
      [-1, 1],
      [-1, 1],
    ],
    Axes: false,
    Framing: "Fixed",
    BoxRatios: [1, 1, 1],
    Azimuth: view.azimuth,
    Elevation: view.elevation,
  });
  await stage(page, [{ id: "mix", box }]);
  const image = await pixels(page, "mix");
  const { point } = onCanvas(box, view, image);
  const sample = (x: number): number[] => {
    const p = point([x, 0, 0]);
    return at(image, p[0], p[1]);
  };
  const red = sample(-0.5);
  const blue = sample(0.6);
  const both = sample(0.1);
  expect(red[0]).toBeGreaterThan(150);
  expect(blue[2], "the clear sheet over nothing is blue").toBeGreaterThan(150);
  expect(blue[3], "and half there").toBeGreaterThan(100);
  expect(blue[3]).toBeLessThan(160);
  expect(both[3]).toBeGreaterThan(250);
  expect(both[0], "red is thinned").toBeLessThan(red[0]! - 30);
  expect(both[2], "blue shows through").toBeGreaterThan(red[2]! + 30);
});

test("a drag changes the picture and uploads nothing and resamples nothing", async ({ page }) => {
  const box = parametricSurfaceBox(torusGrids(), { azimuth: 30, elevation: 25 });
  await stage(page, [{ id: "drag", box }]);
  const before = await pixels(page, "drag");
  const counts = () =>
    page.evaluate(() => ({
      uploads: (window as any).__gl.uploads as number,
      // Only this element's builds: the page's own figures may still be sampling while the drag runs.
      builds: performance
        .getEntriesByName("notatio:graphics-3d-build")
        .filter((m) => (m as PerformanceMark).detail?.id === "drag").length,
      frames: Number(document.querySelector("#drag")!.getAttribute("data-frames")),
    }));
  const start = await counts();
  const rect = (await page.locator("#drag .graphics-3d-box-view").boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++)
    await page.mouse.move(rect.x + rect.width / 2 + k * 12, rect.y + rect.height / 2 + k * 3);
  await page.mouse.up();
  await expect.poll(async () => (await counts()).frames).toBeGreaterThan(start.frames);
  const end = await counts();
  const after = await pixels(page, "drag");
  let different = 0;
  for (let i = 3; i < before.rgba.length; i += 4)
    if (Math.abs(before.rgba[i - 3]! - after.rgba[i - 3]!) > 24) different++;
  expect(different, "pixels that changed").toBeGreaterThan(500);
  expect(end.uploads - start.uploads, "geometry uploads during the drag").toBe(0);
  expect(end.builds - start.builds, "boxes built (resamples) during the drag").toBe(0);
});

test("twenty boxes on a page share one context, are all drawn, and are freed off screen", async ({ page }) => {
  const mounts: Mount[] = Array.from({ length: 20 }, (_, k) => ({
    id: `many-${k}`,
    box: parametricSurfaceBox(sphereGrids(25, 49), { ...PLAIN, azimuth: 20 + 12 * k, elevation: 20 }),
  }));
  // One element to a row, tall rows, so only a few are near the viewport at once.
  await page.setViewportSize({ width: 600, height: 700 });
  await stage(page, mounts.slice(0, 1));
  await page.evaluate(() => ((document.querySelector("#g3-stage") as HTMLElement).style.cssText += ";display:block"));
  await page.evaluate(
    (json) => {
      const items = JSON.parse(json) as { id: string; box: unknown }[];
      const root = document.querySelector("#g3-stage")!;
      for (const { id, box } of items) {
        const element = document.createElement("graphics-3d-box") as any;
        element.id = id;
        element.style.cssText = "display:block;margin-bottom:900px";
        element.box = box;
        root.append(element);
      }
    },
    JSON.stringify(mounts.slice(1).map(({ id, box }) => ({ id, box }))),
  );
  const painted = (id: string) =>
    page.evaluate((id) => {
      const canvas = document.querySelector<HTMLCanvasElement>(`#${id} canvas`);
      if (!canvas) return false;
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) return true;
      return false;
    }, id);
  const live = () =>
    page.evaluate(() => [...(window as any).__gl.live.values()].reduce((s: number, n: number) => s + n, 0) as number);
  let peak = 0;
  for (const { id } of mounts) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await expect.poll(() => painted(id), { timeout: 60_000 }).toBe(true);
    peak = Math.max(peak, await live());
  }
  // Back to the first: it was freed when it left, and uploads again.
  await page.locator(`#${mounts[0]!.id}`).scrollIntoViewIfNeeded();
  await expect.poll(() => painted(mounts[0]!.id)).toBe(true);
  for (const { id } of mounts) expect(await painted(id), id).toBe(true);
  const contexts = await page.evaluate(() => (window as any).__gl.contexts.length as number);
  expect(contexts, "WebGL contexts on the page").toBe(1);
  // Not every figure is held at once: what is alive at the end is less than all twenty would be.
  const one = (await page.evaluate(() => Math.max(...([...(window as any).__gl.live.values()] as number[])))) as number;
  expect(one).toBeGreaterThan(0);
  expect(await live()).toBeLessThan(peak * 1.01 + 1);
  const resident = await page.evaluate(() => (window as any).__gl.live.size as number);
  expect(resident, "buffers alive at the end (8 a figure)").toBeLessThan(20 * 8);
});

test("a lost context falls back to the painter, then the WebGL drawing returns", async ({ page }) => {
  const box = parametricSurfaceBox(sphereGrids(33, 65), { ...PLAIN, azimuth: 30, elevation: 20 });
  await stage(page, [{ id: "lost", box }]);
  await page.evaluate(() => {
    const element = document.querySelector("#lost")!;
    const seen: string[] = [element.getAttribute("data-backend")!];
    new MutationObserver(() => {
      const now = element.getAttribute("data-backend")!;
      if (seen.at(-1) !== now) seen.push(now);
    }).observe(element, { attributes: true, attributeFilter: ["data-backend"] });
    (window as any).__seen = seen;
    const frames = Number(element.getAttribute("data-frames"));
    (window as any).__frames = frames;
    (window as any).__gl.contexts[0].getExtension("WEBGL_lose_context").loseContext();
  });
  await expect
    .poll(() => page.evaluate(() => (window as any).__seen as string[]), { timeout: 30_000 })
    .toEqual(["webgl", "painter", "webgl"]);
  await expect
    .poll(() =>
      page.evaluate(
        () => Number(document.querySelector("#lost")!.getAttribute("data-frames")) - (window as any).__frames,
      ),
    )
    .toBeGreaterThan(0);
  const image = await pixels(page, "lost");
  let drawn = 0;
  for (let i = 3; i < image.rgba.length; i += 4) if (image.rgba[i]! > 0) drawn++;
  expect(drawn).toBeGreaterThan(5000);
});

test("a ComplexPlot3D is drawn by <graphics-3d-box> on the WebGL backend, its faces colored round the hue wheel", async ({
  page,
}) => {
  await page.goto("/explore/zeta/");
  const mount = () =>
    page.evaluate(() => {
      document.querySelector("#g3-stage")?.remove();
      const root = document.createElement("div");
      root.id = "g3-stage";
      root.style.cssText = "position:relative;z-index:1000;background:#fff;padding:8px";
      const element = document.createElement("graphics-3d-box") as any;
      element.id = "complex";
      element.value = "ComplexPlot3D(1/(z^2 + 1), (z, -2 - 2*I, 2 + 2*I), Samples -> 60)";
      root.append(element);
      document.body.prepend(root);
    });
  await expect(async () => {
    await mount();
    await expect(page.locator("#complex[data-backend='webgl'][data-frames]")).toHaveCount(1, { timeout: 60_000 });
  }).toPass();
  // The surface's own element is gone: nothing else is defined for it.
  expect(await page.evaluate(() => customElements.get("notatio-complex-plot-3d"))).toBeUndefined();
  const image = await pixels(page, "complex");
  // Hue bins (twelfths of the wheel) held by saturated pixels: arg f runs once round each pole and zero.
  const bins = new Set<number>();
  for (let i = 0; i < image.rgba.length; i += 4) {
    const [r, g, b, a] = [image.rgba[i]!, image.rgba[i + 1]!, image.rgba[i + 2]!, image.rgba[i + 3]!];
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    if (a < 255 || max - min < 60) continue;
    const hue =
      max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
    bins.add(Math.floor(hue * 2));
  }
  expect(bins.size, "hue bins on the surface").toBeGreaterThanOrEqual(8);
});
