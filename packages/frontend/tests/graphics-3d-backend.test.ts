// The WebGL backend's Node half: what it uploads (`sceneOfBox`), which boxes it draws (`drawsOnGpu`), the one
// camera the chrome and the shader share, and the lighting table the shader is written from. No GPU is
// needed: the drawing itself is read from pixels by web/tests/stories/graphics-3d.spec.ts.

import { graphics3d, graphicsComplex3d, line3d, point3d, polygon3d } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { barChart3dBox, curveBox, meshBox, scatterBox, surfaceBox } from "../src/graphics-3d-box.ts";
import { graphics3dChrome, graphics3dSvg } from "../src/graphics-3d-draw.ts";
import {
  cameraMatrix,
  graphics3dFrame,
  MESH_LINE_INK,
  MESH_LINE_OPACITY,
  viewRotation,
} from "../src/graphics-3d-frame.ts";
import { clipMatrix, DEPTH_SCALE, rotationMatrix, SHADER_SOURCES } from "../src/graphics-3d-gl.ts";
import {
  brightness,
  faceBrightness,
  LIGHTING,
  lightDirection,
  LIT_GLSL,
  lightingGlsl,
  shaded,
} from "../src/graphics-3d-lighting.ts";
import {
  BAR_EDGE_SHARE,
  BAR_EDGE_WIDTH,
  drawsOnGpu,
  painterOnlyOptions,
  ringNormal,
  sceneOfBox,
  triangulate,
} from "../src/graphics-3d-scene.ts";
import { resolveColor } from "../src/css-color.ts";
import { onPage } from "../src/plot-color.ts";
import type { Triple } from "../src/extent.ts";

const ce = declaredEngine();

const boxOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return boxOfExample(ce, json as never);
};

const SPHERE =
  "ParametricPlot3D((Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi), PlotPoints -> (9, 12))";
const MOEBIUS =
  "ParametricPlot3D((Cos(u)*(1 + v/2*Cos(u/2)), Sin(u)*(1 + v/2*Cos(u/2)), v/2*Sin(u/2)), (u, 0, 2*Pi), (v, -1, 1), PlotPoints -> (16, 5))";

const indices = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const grid = (nx: number, ny: number, f: (x: number, y: number) => number): number[][] =>
  Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_, i) => f(i, j)));
const heights = (nx = 5, ny = 4) => surfaceBox([grid(nx, ny, (x, y) => x * y)], indices(nx), indices(ny));

// ── Triangulation ────────────────────────────────────────────────────────────────────────

test("a quad is a fan from its first corner, and a triangle is itself", () => {
  expect(triangulate([4, 5, 6, 7])).toEqual([4, 5, 6, 4, 6, 7]);
  expect(triangulate([0, 1, 2])).toEqual([0, 1, 2]);
  expect(triangulate([0, 1, 2, 3, 4])).toEqual([0, 1, 2, 0, 2, 3, 0, 3, 4]);
  expect(triangulate([0, 1])).toEqual([]);
});

test("a height field's quads become two triangles each, on vertices of their own", () => {
  const scene = sceneOfBox(heights())!;
  const quads = (5 - 1) * (4 - 1);
  expect(scene.indices.length).toBe(quads * 6);
  // No `VertexNormals`: every face is flat, so its corners are its own vertices.
  expect(scene.colors.length).toBe(quads * 4);
  expect(scene.triangles).toHaveLength(1);
  expect(scene.triangles[0]).toMatchObject({ first: 0, count: quads * 6, opacity: 1 });
});

test("a parametric surface uploads one color, and a ColorFunction a gradient, whichever backend reads the box", () => {
  const withGradient = `${SPHERE.slice(0, -1)}, ColorFunction -> "Magma")`;
  // Apart from the mesh lines' ink.
  const surfaceColors = (text: string): string[] => sceneOfBox(boxOf(text))!.palette.filter((c) => c !== MESH_LINE_INK);
  expect(surfaceColors(SPHERE)).toHaveLength(1);
  expect(surfaceColors(withGradient).length).toBeGreaterThan(5);
  // The painter reads the same faces: one fill for the default, several for the gradient.
  const fills = (text: string): number => new Set(graphics3dSvg(boxOf(text)).match(/fill="[^"]+"/g)).size;
  expect(fills(withGradient)).toBeGreaterThan(fills(SPHERE));
});

test("a pole's triangles are kept as triangles and a welded vertex is shared", () => {
  const scene = sceneOfBox(boxOf(SPHERE))!;
  const complex = (boxOf(SPHERE)[1] as unknown[][])[0] as [string, number[][], unknown[], Record<string, unknown>];
  // Interior cells are quads (two triangles) and each pole row's cells are triangles (one).
  expect(scene.indices.length / 3).toBe((9 - 3) * (12 - 1) * 2 + 2 * (12 - 1));
  // The vertices are the complex's, shared: the weld at the seam and at the poles is not undone.
  const normals = complex[3]!["VertexNormals"] as unknown[];
  expect(scene.positions.length / 3).toBeLessThanOrEqual(normals.length);
  expect(new Set(scene.indices).size).toBe(scene.positions.length / 3);
});

test("a seam that closes reversed keeps a vertex on each side, each with its own side's normal", () => {
  const box = boxOf(MOEBIUS);
  const scene = sceneOfBox(box)!;
  // Two vertices at one point: the strip's seam, where the weld stops.
  const key = (k: number): string => [0, 1, 2].map((a) => scene.positions[3 * k + a]!.toFixed(5)).join(",");
  const at = new Map<string, number[]>();
  for (let k = 0; k < scene.positions.length / 3; k++) at.set(key(k), [...(at.get(key(k)) ?? []), k]);
  const doubled = [...at.values()].filter((vs) => vs.length === 2);
  expect(doubled.length).toBeGreaterThan(0);
  for (const [a, b] of doubled) {
    const [na, nb] = [a!, b!].map((k) => [0, 1, 2].map((i) => scene.normals[3 * k + i]!));
    // The normals face opposite ways across the seam: a Möbius strip has one side.
    expect(na![0]! * nb![0]! + na![1]! * nb![1]! + na![2]! * nb![2]!).toBeLessThan(0);
  }
});

// ── Normals ──────────────────────────────────────────────────────────────────────────────

test("flat normals are unit and face the side the winding says", () => {
  const up = ringNormal([
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ]);
  expect(up).toEqual([0, 0, 1]);
  const down = ringNormal([
    [0, 1, 0],
    [1, 1, 0],
    [1, 0, 0],
    [0, 0, 0],
  ]);
  expect(down).toEqual([0, 0, -1]);
  // A tilted triangle: unit length, and perpendicular to its edges.
  const tilt: Triple[] = [
    [0, 0, 0],
    [2, 0, 1],
    [0, 3, 1],
  ];
  const n = ringNormal(tilt);
  expect(Math.hypot(...n)).toBeCloseTo(1, 6);
  for (const [a, b] of [
    [0, 1],
    [1, 2],
    [2, 0],
  ] as const)
    expect([0, 1, 2].reduce((s, i) => s + n[i]! * (tilt[b]![i]! - tilt[a]![i]!), 0)).toBeCloseTo(0, 12);
  // A ring with no area has no direction: it takes the fallback.
  expect(
    ringNormal(
      [
        [0, 0, 0],
        [1, 1, 1],
        [2, 2, 2],
      ],
      [0, 1, 0],
    ),
  ).toEqual([0, 1, 0]);
});

test("every normal a box without VertexNormals is given is a unit vector in the drawn box's geometry", () => {
  for (const box of [
    heights(),
    meshBox(grid(4, 4, (x, y) => x - y)),
    barChart3dBox([
      [1, 2],
      [3, 4],
    ]),
  ]) {
    const scene = sceneOfBox(box)!;
    expect(scene.normals.length).toBeGreaterThan(0);
    for (let k = 0; k < scene.normals.length; k += 3)
      expect(Math.hypot(scene.normals[k]!, scene.normals[k + 1]!, scene.normals[k + 2]!)).toBeCloseTo(1, 5);
  }
});

test("the normals a surface carries are turned into the drawn box's, where the axes are stretched", () => {
  // A plane z = x / 10 over x in 0..10 and y in 0..1, drawn in a box of sides 1 : 1 : 1 (BoxRatios): the drawn
  // surface rises as much as it runs across, so its normal is at 45 degrees, not the data's 5.7.
  const plane = graphics3d(
    [
      graphicsComplex3d(
        [
          [0, 0, 0],
          [10, 0, 1],
          [10, 1, 1],
          [0, 1, 0],
        ],
        [polygon3d({ Indices: [[0, 1, 2, 3]], FaceColors: ["#888"] })],
        {
          VertexNormals: [
            [-0.1, 0, 1],
            [-0.1, 0, 1],
            [-0.1, 0, 1],
            [-0.1, 0, 1],
          ],
          VertexColors: ["#888", "#888", "#888", "#888"],
        },
      ),
    ],
    {
      PlotRange: [
        [0, 10],
        [0, 1],
        [0, 1],
      ],
      BoxRatios: [1, 1, 1],
    },
  );
  const scene = sceneOfBox(plane)!;
  // The data normal (-0.1, 0, 1) is perpendicular to the plane; x is drawn a tenth as long as it is, so the normal is (-1, 0, 1).
  const n = [0, 1, 2].map((i) => scene.normals[i]!);
  expect(n[0]! / n[2]!).toBeCloseTo(-1, 6);
  expect(Math.hypot(...n)).toBeCloseTo(1, 6);
});

// ── Which backend ────────────────────────────────────────────────────────────────────────

test("a box with a surface or a bar goes to the GPU, and one with nothing to fill does not", () => {
  expect(drawsOnGpu(heights())).toBe(true);
  expect(drawsOnGpu(meshBox(grid(3, 3, (x, y) => x + y)))).toBe(true);
  expect(
    drawsOnGpu(
      barChart3dBox([
        [1, 2],
        [3, 4],
      ]),
    ),
  ).toBe(true);
  expect(drawsOnGpu(boxOf(SPHERE))).toBe(true);
  expect(drawsOnGpu(boxOf(MOEBIUS))).toBe(true);
  // A scatter and a space curve have no face: the painter's depth fade and casing are what they are drawn with.
  expect(
    drawsOnGpu(
      scatterBox([
        [0, 0, 0],
        [1, 1, 1],
      ]),
    ),
  ).toBe(false);
  expect(
    drawsOnGpu(
      curveBox([
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
      ]),
    ),
  ).toBe(false);
  // Not a Graphics3DBox at all.
  expect(drawsOnGpu(["TextBox", "x"] as never)).toBe(false);
});

test("the options only the painter reads keep a box on the painter, and name themselves", () => {
  const plain = polygon3d({
    Points: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ],
    FaceForm: "#888",
  });
  const body = (extra: Record<string, unknown>) =>
    graphics3d([polygon3d({ ...(plain[1] as object), ...extra } as never)]);
  expect(drawsOnGpu(body({}))).toBe(true);
  for (const option of ["Behind", "OnTop", "Casing", "Wireframe"]) {
    const box = body({ [option]: true });
    expect(drawsOnGpu(box), option).toBe(false);
    expect(painterOnlyOptions(box)).toEqual([option]);
  }
  expect(painterOnlyOptions(body({ EdgeColor: "red" }))).toEqual(["EdgeColor"]);
  // A depth cue of none is what the GPU draws; a cue is not.
  expect(drawsOnGpu(graphics3d([plain, point3d({ Points: [[0, 0, 0]], DepthCue: 0 })]))).toBe(true);
  const cued = graphics3d([plain, point3d({ Points: [[0, 0, 0]], DepthCue: 0.45 })]);
  expect(drawsOnGpu(cued)).toBe(false);
  expect(painterOnlyOptions(cued)).toEqual(["DepthCue"]);
  // A casing on a curve beside a surface keeps the whole figure on the painter.
  expect(
    drawsOnGpu(
      graphics3d([
        plain,
        line3d({
          Points: [
            [0, 0, 0],
            [1, 1, 1],
          ],
          Casing: true,
        }),
      ]),
    ),
  ).toBe(false);
});

// ── Primitives ───────────────────────────────────────────────────────────────────────────

test("mesh lines are segments pushed toward the viewer, in black at the one opacity, and a surface's faces are opaque", () => {
  const scene = sceneOfBox(boxOf(SPHERE))!;
  expect(scene.segments.length).toBe(30);
  expect(scene.segments.every((b) => b.mesh && b.opacity === MESH_LINE_OPACITY && b.size === 0.7)).toBe(true);
  // Black, whatever the page: the same ink in both themes, against the surface and not the page.
  expect(scene.palette).toContain(MESH_LINE_INK);
  expect(scene.palette.some((c) => c.includes("--notatio-fg"))).toBe(false);
  expect(scene.triangles.every((b) => b.opacity === 1)).toBe(true);
});

test("the painter draws a mesh line in the same ink and opacity, and outlines no face of a surface", () => {
  const svg = graphics3dSvg(boxOf(SPHERE));
  const lines = [...svg.matchAll(/<path d="M[^"]+" stroke="([^"]+)" stroke-width="0.7" stroke-opacity="([^"]+)"/g)];
  expect(lines.length).toBeGreaterThan(50);
  for (const [, ink, opacity] of lines) {
    expect(ink).toBe(MESH_LINE_INK);
    expect(Number(opacity)).toBe(MESH_LINE_OPACITY);
  }
  // A face is stroked in its own color (it closes the hairline between neighbors), never in the grid's outline color.
  const faces = [...svg.matchAll(/<polygon points="[^"]+" fill="([^"]+)"[^>]*? stroke="([^"]+)"/g)];
  expect(faces.length).toBeGreaterThan(50);
  expect(faces.filter(([, fill]) => fill !== "none").every(([, fill, stroke]) => fill === stroke)).toBe(true);
  expect(svg.match(/<polygon points="[^"]+" fill="none"/g)?.length).toBe(1);
});

test("a gradient-colored thin mark is the same color on the painter and the backend", () => {
  const curve = graphics3d([
    line3d({
      Points: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
      ],
      VertexColors: ["#440154", "#21918c", "#fde725"],
      ColorScale: true,
    }),
    polygon3d({
      Points: [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ],
      FaceForm: "#336699",
    }),
  ]);
  const env = { variable: (name: string) => (name === "--notatio-fg" ? "#102030" : undefined), current: "#000" };
  const strokes = [...graphics3dSvg(curve).matchAll(/<path d="M[^"]+" stroke="(color-mix[^"]+)"/g)].map((m) => m[1]!);
  expect(strokes.length).toBeGreaterThan(0);
  const palette = sceneOfBox(curve)!.palette;
  // The painter strokes an arc in its first vertex color; the backend gives each vertex its own. Both read the one
  // helper CSS (onPage), so what the painter draws is among what the backend holds, and it resolves to one color.
  for (const stroke of strokes) {
    expect(palette).toContain(stroke);
    expect(["#440154", "#21918c", "#fde725"].map(onPage)).toContain(stroke);
    expect(resolveColor(stroke, env)).toBeDefined();
  }
  for (const hex of ["#440154", "#21918c", "#fde725"]) expect(palette).toContain(onPage(hex));
});

test("a filled face with its own points, which the lowering used to leave flat, is lit by the painter", () => {
  const tilted = (Points: number[][]) => graphics3dSvg(graphics3d([polygon3d({ Points, FaceForm: "#ff0000" })]), {});
  const flat = tilted([
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
  ]);
  const steep = tilted([
    [0, 0, 0],
    [1, 0, 0],
    [0, 0, 1],
  ]);
  const fillOf = (svg: string) => /<polygon points="[^"]+" fill="([^"]+)"/.exec(svg)![1];
  expect(fillOf(flat)).toContain("color-mix");
  expect(fillOf(flat)).not.toBe(fillOf(steep));
});

test("the painter and the shader use the same light", () => {
  // The shader's lit expression is the table's `LIT_GLSL`; it is run here with the constants the shader declares.
  const source = SHADER_SOURCES.surface;
  // `Lighting -> None` is the shader's `uFlat`: the face's own color.
  expect(source).toContain(`float lit = mix(${LIT_GLSL}, 1.0, uFlat);`);
  expect(LIT_GLSL).toBe("AMBIENT + DIFFUSE * max(dot(n, LIGHT), 0.0)");
  const constant = (name: string): number => Number(new RegExp(`const float ${name} = ([-\\d.e]+);`).exec(source)![1]);
  const LIGHT = /const vec3 LIGHT = vec3\(([^)]+)\);/.exec(source)![1]!.split(",").map(Number) as [
    number,
    number,
    number,
  ];
  const shader = (n: Triple): number => {
    const length = Math.hypot(...n);
    const turn = n[2] < 0 ? -1 : 1;
    const along = (turn * (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])) / length;
    return constant("AMBIENT") + constant("DIFFUSE") * Math.max(along, 0);
  };
  const normals: Triple[] = [
    [0, 0, 1],
    [0.3, -0.4, 0.8],
    [-1, 0.2, 0.1],
    [0.5, 0.5, -0.7],
    [0, 1, 0],
    [0.9, 0.1, -0.2],
  ];
  const identity = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ] as const;
  for (const n of normals) {
    expect(brightness(n)).toBeCloseTo(shader(n), 6);
    expect(faceBrightness(n, identity)).toBeCloseTo(shader(n), 6);
    // The painter's color is that share, in whole percent.
    expect(shaded("red", faceBrightness(n, identity))).toBe(
      shader(n) >= 0.995 ? "red" : `color-mix(in srgb, red ${Math.round(shader(n) * 100)}%, #000000)`,
    );
  }
});

test("thin marks colored from a gradient are mixed toward the foreground, as the plot drawers do; faces are not", () => {
  const triangle = polygon3d({
    Points: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ],
    FaceForm: "#336699",
  });
  const curve = line3d({
    Points: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
    ],
    VertexColors: ["#440154", "#21918c", "#fde725"],
    ColorScale: true,
  });
  // The curve's colors run along a gradient: a thin mark in a value of it.
  expect(sceneOfBox(graphics3d([triangle, curve]))!.palette.some((c) => c.startsWith("color-mix(in oklab, "))).toBe(
    true,
  );
  // A face keeps the gradient's own color.
  expect(sceneOfBox(boxOf(SPHERE))!.palette.filter((c) => c.startsWith("color-mix(")).length).toBe(0);
  // A scatter in one color is not a gradient and is left alone.
  const one = point3d({ Points: [[0, 0, 0]], PointColors: ["#ff0000"] });
  expect(sceneOfBox(graphics3d([one, triangle]))!.palette).toContain("#ff0000");
  const byHeight = point3d({ Points: [[0, 0, 0]], PointColors: ["#ff0000"], ColorScale: true });
  expect(sceneOfBox(graphics3d([byHeight, triangle]))!.palette).not.toContain("#ff0000");
});

test("a bar's twelve edges are thin lines in a darkened bar color, pushed like a mesh line", () => {
  const scene = sceneOfBox(barChart3dBox([[2, 3]]))!;
  expect(scene.segments).toHaveLength(2);
  for (const batch of scene.segments) {
    expect(batch).toMatchObject({ count: 12, size: BAR_EDGE_WIDTH, opacity: 1, mesh: true });
  }
  expect(
    scene.palette.filter((c) => c.startsWith("color-mix(in srgb, ") && c.endsWith(`${BAR_EDGE_SHARE}%, #000000)`)),
  ).toHaveLength(2);
  // Each edge joins two corners of the bar that differ in one coordinate only.
  for (let k = 0; k < scene.segmentEnds.length; k += 6) {
    const differ = [0, 1, 2].filter((i) => scene.segmentEnds[k + i] !== scene.segmentEnds[k + 3 + i]);
    expect(differ).toHaveLength(1);
  }
});

test("a bar is six flat faces with outward normals", () => {
  const scene = sceneOfBox(barChart3dBox([[2]]))!;
  expect(scene.indices.length).toBe(6 * 6);
  const faces = new Set<string>();
  for (let k = 0; k < scene.normals.length; k += 3) faces.add([0, 1, 2].map((i) => scene.normals[k + i]!).join(","));
  expect(faces.size).toBe(6);
});

// ── One camera ───────────────────────────────────────────────────────────────────────────

const SAMPLES: Triple[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0.25, 0.5, 0.75],
  [1, 1, 1],
];
const VIEWS = [
  { azimuth: 45, elevation: 15, zoom: 1 },
  { azimuth: 0, elevation: 0, zoom: 1 },
  { azimuth: 200, elevation: 60, zoom: 1.7 },
  { azimuth: -30, elevation: -20, zoom: 0.5 },
];

test("the shader's matrix places a point where the painter does, in every framing and view", () => {
  const boxes = [
    heights(),
    meshBox(grid(4, 4, (x, y) => x - y)),
    boxOf(SPHERE),
    boxOf(
      "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 2*Pi), (v, 0, 3), BoxRatios -> (1, 1, 4), PlotPoints -> (10, 4))",
    ),
  ];
  for (const box of boxes)
    for (const view of VIEWS) {
      const frame = graphics3dFrame(box, view)!;
      const m = clipMatrix(frame);
      const { origin, columns } = cameraMatrix(frame.cam);
      for (const p of SAMPLES) {
        const [sx, sy, depth] = frame.cam(...p);
        // clip = M * (p, 1); the page's x runs 0..width left to right and y 0..height top to bottom.
        const clip = [0, 1, 2].map((r) => m[12 + r]! + [0, 1, 2].reduce((s, k) => s + m[4 * k + r]! * p[k]!, 0));
        expect(((clip[0]! + 1) / 2) * frame.width).toBeCloseTo(sx, 3);
        expect(((1 - clip[1]!) / 2) * frame.height).toBeCloseTo(sy, 3);
        expect(clip[2]!).toBeCloseTo(-DEPTH_SCALE * depth, 4);
        // The matrix is the camera's own: its columns and origin are what `cam` is made of.
        const affine = [0, 1, 2].map((r) => origin[r]! + columns.reduce((s, c, k) => s + c[r]! * p[k]!, 0));
        expect(affine[0]).toBeCloseTo(sx, 9);
        expect(affine[1]).toBeCloseTo(sy, 9);
        expect(affine[2]).toBeCloseTo(depth, 9);
      }
    }
});

test("the chrome lines up with the painter: the floor outline is the same polygon", () => {
  for (const box of [heights(), boxOf(SPHERE)])
    for (const view of VIEWS) {
      const floor = (svg: string): string | undefined =>
        /<polygon points="([^"]+)" fill="none" stroke="var\(--notatio-border/.exec(svg)?.[1];
      const chrome = graphics3dChrome(box, view)!;
      expect(floor(chrome.under)).toBeDefined();
      expect(floor(chrome.under)).toBe(floor(graphics3dSvg(box, view)));
    }
});

test("the painter's SVG is the chrome's layers around its own faces", () => {
  const box = heights();
  const view = { azimuth: 45, elevation: 15, zoom: 1 };
  const svg = graphics3dSvg(box, view);
  const chrome = graphics3dChrome(box, view)!;
  const inside = (s: string): string => s.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  // The painter draws the box's back edges first, as the chrome's under layer does.
  expect(svg.replace(/^<svg[^>]*>/, "").startsWith(inside(chrome.under))).toBe(true);
});

test("the view's rotation takes the drawn box's axes to the viewer's: right, up and toward", () => {
  // Looking along y from the front at the floor's level: x is right, z is up, y is toward the viewer.
  const [right, up, toward] = viewRotation(0, 0);
  [1, 0, 0].forEach((v, k) => expect(right[k]).toBeCloseTo(v, 12));
  [0, 0, 1].forEach((v, k) => expect(up[k]).toBeCloseTo(v, 12));
  [0, 1, 0].forEach((v, k) => expect(toward[k]).toBeCloseTo(v, 12));
  // A rotation: its rows are orthonormal.
  for (const [azimuth, elevation] of [
    [45, 15],
    [200, 60],
    [-30, -20],
  ] as const) {
    const rows = viewRotation(azimuth, elevation);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        expect(rows[i]!.reduce((s, v, k) => s + v * rows[j]![k]!, 0)).toBeCloseTo(i === j ? 1 : 0, 12);
  }
  expect(rotationMatrix(viewRotation(45, 15))).toHaveLength(9);
});

// ── Lighting ─────────────────────────────────────────────────────────────────────────────

test("the shader's constants are the table's", () => {
  const glsl = lightingGlsl();
  expect(SHADER_SOURCES.surface).toContain(glsl);
  expect(SHADER_SOURCES.segment).toContain(glsl);
  const number = (name: string): number => Number(new RegExp(`const float ${name} = ([-\\d.e]+);`).exec(glsl)![1]);
  expect(number("AMBIENT")).toBe(LIGHTING.ambient);
  expect(number("DIFFUSE")).toBe(LIGHTING.diffuse);
  expect(number("MESH_LINE_PUSH")).toBe(LIGHTING.meshLinePush);
  const light = /const vec3 LIGHT = vec3\(([^)]+)\);/.exec(glsl)![1]!.split(",").map(Number);
  lightDirection().forEach((v, k) => expect(light[k]).toBeCloseTo(v, 12));
  expect(Math.hypot(...lightDirection())).toBeCloseTo(1, 12);
  // Ambient and diffuse sum to one: a face turned to the light shows its own color.
  expect(LIGHTING.ambient + LIGHTING.diffuse).toBeCloseTo(1, 12);
});

test("a face is lit from either side, brightest toward the light and never below the ambient share", () => {
  const l = lightDirection();
  expect(brightness(l)).toBeCloseTo(1, 12);
  // Turned to face the viewer first: the light's opposite is the light's own side, seen from behind.
  expect(brightness([-l[0], -l[1], -l[2]])).toBeCloseTo(1, 12);
  expect(brightness([-l[0], -l[1], l[2]])).toBeGreaterThanOrEqual(LIGHTING.ambient);
  // A normal facing away from the viewer is lit as its mirror facing it.
  expect(brightness([0.2, 0.3, -0.9])).toBeCloseTo(brightness([-0.2, -0.3, 0.9]), 12);
});
