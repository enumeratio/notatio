// The painter's order held to a depth buffer: of every pixel a face of a surface covers, the face painted last is the
// one nearest the viewer. Structure (which face wins where), never pixels of the page. A mean-depth sort alone fails
// it where a steep face lies wholly in front of a neighbor with a nearer mean.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { graphics3dFrame, numbers, type Placed } from "../src/graphics-3d-frame.ts";

const ce = declaredEngine();
const n2 = (x: number): string => String(Math.round(x * 100) / 100);

/** In the unit cube's depth: a painted face this far behind the nearest at a pixel is a wrong pixel. */
const DEPTH_SLACK = 1e-3;

const SIN_COS = "Plot3D(Sin(x)*Cos(y), (x, -Pi, Pi), (y, -Pi, Pi), BoxRatios -> (1, 1, 1))";
const SADDLE = "Plot3D(x^2 - y^2, (x, -1, 1), (y, -1, 1))";
const TORUS =
  "ParametricPlot3D(((2 + Cos(v))*Cos(u), (2 + Cos(v))*Sin(u), Sin(v)), (u, 0, 2*Pi), (v, 0, 2*Pi), Mesh -> None)";
const SPHERE =
  "ParametricPlot3D((Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi), PlotRange -> ((-1, 1), (-1, 1), (-0.5, 0.5)), Mesh -> None)";

const VIEWS: readonly (readonly [number, number])[] = [
  [45, 15],
  [20, 35],
  [135, 47],
  [225, 47],
  [45, -30],
  [300, 45],
];

/** Pixels (on a 2x grid of the page) where the last face painted is not the nearest one, and the pixels covered. */
function wrongPixels(text: string, azimuth: number, elevation: number): { wrong: number; covered: number } {
  const { json } = parseExpression(text, { ce });
  const box = boxOfExample(ce, json as never) as never;
  const frame = graphics3dFrame(box, { azimuth, elevation })!;
  const faces = new Map<string, number>();
  const triangles: (readonly [Placed, Placed, Placed])[][] = [];
  for (const entry of frame.entries) {
    if (entry.node[0] !== "Polygon3DBox") continue;
    for (const ring of optionsOfBox(entry.node).Indices as unknown[]) {
      const pts = numbers(ring)!.map((i) => frame.at(entry.vertices![i]!)!);
      faces.set(pts.map((p) => `${n2(p[0])},${n2(p[1])}`).join(" "), triangles.length);
      triangles.push(pts.slice(2).map((p, i) => [pts[0]!, pts[i + 1]!, p] as const));
    }
  }
  const [W, H, S] = [frame.width, frame.fullHeight, 2];
  const [painted, nearest] = [new Int32Array(W * H * S * S).fill(-1), new Int32Array(W * H * S * S).fill(-1)];
  const depth = new Float64Array(W * H * S * S).fill(-Infinity);
  const shown = new Float64Array(W * H * S * S).fill(-Infinity);
  const raster = (id: number, [a, b, c]: readonly [Placed, Placed, Placed], paint: boolean): void => {
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(d) < 1e-12) return;
    const [x0, x1] = [
      Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) * S)),
      Math.min(W * S - 1, Math.ceil(Math.max(a[0], b[0], c[0]) * S)),
    ];
    const [y0, y1] = [
      Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) * S)),
      Math.min(H * S - 1, Math.ceil(Math.max(a[1], b[1], c[1]) * S)),
    ];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [(x + 0.5) / S, (y + 0.5) / S];
        const u = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / d;
        const v = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / d;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const k = x + y * W * S;
        const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
        if (paint) [painted[k], shown[k]] = [id, painted[k] === id ? Math.max(shown[k]!, z) : z];
        else if (z > depth[k]!) [depth[k], nearest[k]] = [z, id];
      }
  };
  triangles.forEach((ts, id) => ts.forEach((t) => raster(id, t, false)));
  // The faces in the order the SVG paints them.
  const svg = graphics3dSvg(box, { azimuth, elevation });
  for (const [, points] of svg.matchAll(/<polygon points="([^"]*)" fill="(?!none)/g)) {
    const id = faces.get(points!);
    if (id !== undefined) triangles[id]!.forEach((t) => raster(id, t, true));
  }
  let [wrong, covered] = [0, 0];
  for (let k = 0; k < painted.length; k++)
    if (nearest[k]! >= 0) {
      covered++;
      // Neighbors meeting at a pixel are one depth: only a face that is measurably behind is wrong.
      if (depth[k]! - shown[k]! > DEPTH_SLACK) wrong++;
    }
  return { wrong, covered };
}

for (const [name, text] of [
  ["sin x cos y in a cube", SIN_COS],
  ["a saddle", SADDLE],
  ["a torus", TORUS],
  ["a cut sphere", SPHERE],
] as const)
  test(`${name}: the face painted last at a pixel is the nearest, from every view`, () => {
    for (const [az, el] of VIEWS) {
      const { wrong, covered } = wrongPixels(text, az, el);
      expect(covered).toBeGreaterThan(10_000);
      expect(wrong).toBe(0);
    }
  });
