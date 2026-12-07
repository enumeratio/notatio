// A `Graphics3DBox` for the terminal's cells: the box's faces, lines and points placed by the frame the
// painter and the GPU backend use, then shaded onto a grid of characters from a depth buffer the size of
// the grid. Pure: a box in, glyphs out. The drawer in `cell-draw.ts` puts them on cells.

import { type Box, graphics3dOf, isNode, optionsOfBox } from "@notatio/boxes";
import {
  faceBrightness,
  graphics3dFrame,
  type Graphics3dFrame,
  numbers,
  ringNormal,
  strings,
  triples,
} from "@notatio/frontend";

type Triple = readonly [number, number, number];

/** A point on the page (x and y in viewBox units) and its nearness (larger is nearer). */
type Placed = readonly [number, number, number];

/** A face, flat: its projected corners, the color it is lit from and how much of it shows. */
interface Face {
  readonly corners: readonly Placed[];
  readonly color: string | undefined;
  readonly light: number;
}

/** A polyline or a lone point on the page, in the color it was given. */
interface Stroke {
  readonly points: readonly Placed[];
  readonly colors: readonly string[];
}

/** What a box places: its faces, then the lines and points drawn over them, and the page they sit on. */
export interface Space {
  readonly width: number;
  readonly height: number;
  readonly faces: readonly Face[];
  readonly lines: readonly Stroke[];
  readonly dots: readonly Stroke[];
  readonly title: string | undefined;
}

/** How much nearer than the face under it a line or a point sorts, in the frame's nearness: a mark on a surface wins the tie. */
const MARK_BIAS = 0.02;

/** The sides of a cuboid in the order of its corner ring, then its top and its bottom, with their outward normals. */
const SIDE_NORMALS: readonly Triple[] = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 1, 0],
  [-1, 0, 0],
];

/** How much of its color a flat face of data points shows: its normal in the drawn box, turned to the view. */
function lightOf(frame: Graphics3dFrame, ring: readonly Triple[]): number {
  const units = ring.map((p) => frame.unit(p));
  if (units.some((u) => u === undefined)) return 1;
  const { sides } = frame;
  const drawn = (units as Triple[]).map((u): Triple => [u[0] * sides[0], u[1] * sides[1], u[2] * sides[2]]);
  return faceBrightness(ringNormal(drawn), frame.rotation);
}

/** The faces, lines and points of a `Graphics3DBox` as the frame places them; undefined when `box` is not one. */
export function spaceOf(box: Box): Space | undefined {
  const frame = graphics3dFrame(box, {});
  if (frame === undefined) return undefined;
  const { at, entries } = frame;
  const faces: Face[] = [];
  const lines: Stroke[] = [];
  const dots: Stroke[] = [];
  const placed = (ps: readonly Triple[]): Placed[] | undefined => {
    const out = ps.map(at);
    return out.every((p) => p !== undefined) ? (out as Placed[]) : undefined;
  };
  for (const entry of entries) {
    const o = optionsOfBox(entry.node);
    switch (entry.node[0]) {
      case "Polygon3DBox": {
        if (o.Wireframe === true) break;
        const rings = Array.isArray(o.Indices)
          ? o.Indices.flatMap((ring) => (numbers(ring) ? [numbers(ring)!.map((i) => entry.vertices?.[i])] : []))
          : [triples(o.Points)];
        const fills = strings(o.FaceColors);
        rings.forEach((ring, k) => {
          if (ring.length < 3 || ring.some((p) => p === undefined)) return;
          const corners = placed(ring as Triple[]);
          const fill = fills[k] || (typeof o.FaceForm === "string" ? o.FaceForm : undefined);
          if (corners) faces.push({ corners, color: fill, light: lightOf(frame, ring as Triple[]) });
        });
        break;
      }
      case "CuboidBox": {
        const [min, max] = [numbers(o.Min), numbers(o.Max)];
        if (min?.length !== 3 || max?.length !== 3) break;
        const ring = [
          [min[0]!, min[1]!],
          [max[0]!, min[1]!],
          [max[0]!, max[1]!],
          [min[0]!, max[1]!],
        ] as const;
        const [low, high] = [
          ring.map(([x, y]): Triple => [x, y, min[2]!]),
          ring.map(([x, y]): Triple => [x, y, max[2]!]),
        ];
        const color = typeof o.FaceForm === "string" ? o.FaceForm : undefined;
        const shown = (data: readonly Triple[], normal: Triple): void => {
          const corners = placed(data);
          if (corners) faces.push({ corners, color, light: faceBrightness(normal, frame.rotation) });
        };
        for (let k = 0; k < 4; k++) {
          const m = (k + 1) % 4;
          shown([low[k]!, low[m]!, high[m]!, high[k]!], SIDE_NORMALS[k]!);
        }
        shown(high, [0, 0, 1]);
        shown(low, [0, 0, -1]);
        break;
      }
      case "Line3DBox": {
        // A mesh line lies on its face, which the shading already shows.
        if (o.Role === "Mesh") break;
        const ps =
          entry.vertices && numbers(o.Indices)
            ? numbers(o.Indices)!.map((i) => entry.vertices![i]!)
            : triples(o.Points);
        const points = placed(ps);
        if (points && points.length >= 2) lines.push({ points, colors: strings(o.VertexColors) });
        break;
      }
      case "Point3DBox": {
        const colors = strings(o.PointColors);
        triples(o.Points).forEach((p, k) => {
          const at3 = at(p);
          if (at3) dots.push({ points: [at3], colors: [colors[k] ?? ""] });
        });
        break;
      }
      default:
    }
  }
  const title = graphics3dOf(box)?.box;
  const label = title && isNode(title) ? optionsOfBox(title).PlotLabel : undefined;
  return {
    width: frame.width,
    height: frame.height,
    faces,
    lines,
    dots,
    title: typeof label === "string" ? label : undefined,
  };
}

/** One cell of the shaded grid: the glyph, and the color it is drawn in where the terminal has color. */
export interface Shaded {
  readonly glyph: string;
  readonly color: string | undefined;
}

/** Glyphs from sparse to dense, by how much light a face shows; none is blank, so a covered cell is never empty. */
const RAMP = ".:-=+*#%@";

/** Where `a`, `b`, `c` weigh a sample at `(x, y)`: the barycentric weights, or undefined outside the triangle. */
function weights(a: Placed, b: Placed, c: Placed, x: number, y: number): readonly [number, number, number] | undefined {
  const area = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(area) < 1e-9) return undefined;
  const wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / area;
  const wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / area;
  const wc = 1 - wa - wb;
  return wa >= 0 && wb >= 0 && wc >= 0 ? [wa, wb, wc] : undefined;
}

/**
 * The faces of `space` on a `cols` by `rows` grid, the nearest face at each cell's center, lit; then the lines
 * and points of the figure over them, where nothing nearer hides them. A cell nothing covers is undefined.
 * `tone` says how a face's own color reads without ANSI: by how light it is.
 */
export function shadeCells(
  space: Space,
  cols: number,
  rows: number,
  tone: (color: string | undefined) => number,
): (Shaded | undefined)[] {
  const depth = new Float64Array(cols * rows).fill(-Infinity);
  const cells = new Array<Shaded | undefined>(cols * rows).fill(undefined);
  const [sx, sy] = [cols / space.width, rows / space.height];
  const glyphOf = (light: number, color: string | undefined, glyphTone: number): string =>
    RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round(light * glyphTone * (RAMP.length - 1))))]!;
  const put = (c: number, r: number, z: number, glyph: string, color: string | undefined): void => {
    if (c < 0 || r < 0 || c >= cols || r >= rows || z < depth[r * cols + c]!) return;
    depth[r * cols + c] = z;
    cells[r * cols + c] = { glyph, color };
  };
  for (const face of space.faces) {
    const [first, ...rest] = face.corners;
    for (let k = 1; k + 1 <= rest.length; k++) {
      const [a, b, c] = [first!, rest[k - 1]!, rest[k]!];
      const [x0, x1] = [Math.min(a[0], b[0], c[0]) * sx, Math.max(a[0], b[0], c[0]) * sx];
      const [y0, y1] = [Math.min(a[1], b[1], c[1]) * sy, Math.max(a[1], b[1], c[1]) * sy];
      for (let r = Math.max(0, Math.floor(y0 - 0.5)); r <= Math.min(rows - 1, Math.ceil(y1 - 0.5)); r++)
        for (let q = Math.max(0, Math.floor(x0 - 0.5)); q <= Math.min(cols - 1, Math.ceil(x1 - 0.5)); q++) {
          const w = weights(a, b, c, (q + 0.5) / sx, (r + 0.5) / sy);
          if (w)
            put(
              q,
              r,
              w[0] * a[2] + w[1] * b[2] + w[2] * c[2],
              glyphOf(face.light, face.color, tone(face.color)),
              face.color,
            );
        }
    }
  }
  // A line is the cells it crosses, each in the glyph of the direction it runs.
  for (const { points, colors } of space.lines)
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1]!, points[k]!];
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]) * sx, Math.abs(b[1] - a[1]) * sy) * 2));
      const [dx, dy] = [(b[0] - a[0]) * sx, ((b[1] - a[1]) * sy) / 0.5];
      // A cell is twice as tall as it is wide.
      const glyph =
        Math.abs(dy) > 2 * Math.abs(dx) ? "|" : Math.abs(dx) > 2 * Math.abs(dy) ? "-" : dx * dy > 0 ? "\\" : "/";
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        put(
          Math.floor((a[0] + (b[0] - a[0]) * t) * sx),
          Math.floor((a[1] + (b[1] - a[1]) * t) * sy),
          a[2] + (b[2] - a[2]) * t + MARK_BIAS,
          glyph,
          colors[t < 0.5 ? k - 1 : k] || undefined,
        );
      }
    }
  for (const { points, colors } of space.dots) {
    const p = points[0]!;
    put(Math.floor(p[0] * sx), Math.floor(p[1] * sy), p[2] + MARK_BIAS, "●", colors[0] || undefined);
  }
  return cells;
}
