// A `Graphics3DBox` as what a depth-buffered drawer uploads: indexed triangles with a normal and a color
// for each vertex, line segments and points, in the unit cube the frame maps the box into (`graphics-3d-frame.ts`),
// and the batches they are drawn in. Nothing here knows a view or a GPU, so it is built once per box and
// tested in Node. Colors stay the CSS the box holds (a palette of strings): the page resolves them, so a
// theme change repaints without touching a buffer of geometry.

import { type Box, graphics3dOf, optionsOfBox } from "@notatio/boxes";
import { COLOR_SCALE, onPage } from "./plot-color.ts";
import {
  type Entry,
  graphics3dFrame,
  type Graphics3dFrame,
  MESH_LINE_INK,
  MESH_LINE_OPACITY,
  numbers,
  strings,
  triples,
} from "./graphics-3d-frame.ts";
import type { Triple } from "./extent.ts";

/** The color a primitive without one is drawn in, as the painter draws it. */
const INK = "currentColor";

/** A bar's edges are lines of this width, in CSS pixels: thin, so a bar is bounded without a frame around it. */
export const BAR_EDGE_WIDTH = 0.8;
/** The share of its own color a bar's edge keeps; the rest is black. Same-colored bars side by side are one wall without it. */
export const BAR_EDGE_SHARE = 55;

/** A run of triangles drawn with one opacity. */
export interface TriangleBatch {
  /** The first index, and how many. */
  readonly first: number;
  readonly count: number;
  readonly opacity: number;
  /** Whether the shader lights it: a face whose color the lowering has already shaded is drawn as it is. */
  readonly lit: boolean;
  /** The mean of its vertices in the unit cube: what a transparent batch is ordered by. */
  readonly centroid: Triple;
}

/** A run of line segments or points drawn with one width and opacity. */
export interface MarkBatch {
  readonly first: number;
  readonly count: number;
  /** A line's width, or a point's radius, in CSS pixels. */
  readonly size: number;
  readonly opacity: number;
  /** A mesh line lies on a surface and is pushed toward the viewer, so it does not fight it. */
  readonly mesh: boolean;
  readonly centroid: Triple;
}

export interface Scene {
  /** The unit-cube position, the unit normal (in the drawn box's geometry) and the palette index of each vertex. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Uint32Array;
  readonly indices: Uint32Array;
  readonly triangles: readonly TriangleBatch[];
  /** Per segment: both ends' positions (six floats) and colors (two palette indices). */
  readonly segmentEnds: Float32Array;
  readonly segmentColors: Uint32Array;
  readonly segments: readonly MarkBatch[];
  /** Per point: its position and its color. */
  readonly pointPositions: Float32Array;
  readonly pointColors: Uint32Array;
  readonly points: readonly MarkBatch[];
  /** The CSS colors the palette indices name. */
  readonly palette: readonly string[];
}

/** The triangles of a ring of vertices, as a fan from the first: a quad `a b c d` is `a b c` and `a c d`. */
export function triangulate(ring: readonly number[]): number[] {
  const out: number[] = [];
  for (let k = 1; k + 1 < ring.length; k++) out.push(ring[0]!, ring[k]!, ring[k + 1]!);
  return out;
}

/**
 * The unit normal of a ring of points by Newell's method, facing the side its winding turns counterclockwise to.
 * A ring with no area has none: the normal is then `fallback`.
 */
export function ringNormal(ring: readonly Triple[], fallback: Triple = [0, 0, 1]): Triple {
  let [x, y, z] = [0, 0, 0];
  for (let k = 0; k < ring.length; k++) {
    const [a, b] = [ring[k]!, ring[(k + 1) % ring.length]!];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const length = Math.hypot(x, y, z);
  return length > 0 && Number.isFinite(length) ? [x / length, y / length, z / length] : fallback;
}

/** A growable list of numbers that ends as a typed array. */
class Floats {
  data: number[] = [];
  push(...values: number[]): void {
    for (const v of values) this.data.push(v);
  }
  get length(): number {
    return this.data.length;
  }
  array(): Float32Array {
    return Float32Array.from(this.data);
  }
}

const mean = (sum: Triple, count: number): Triple =>
  count > 0 ? [sum[0] / count, sum[1] / count, sum[2] / count] : [0, 0, 0];

/** The options of a primitive the backend does not read, which keep its box on the painter. */
const PAINTER_ONLY = ["Casing", "Behind", "OnTop", "Wireframe", "EdgeColor"] as const;

/**
 * Which options of a primitive only the painter reads: `Casing`, `Behind`, `OnTop`, `Wireframe` and
 * `EdgeColor` are drawn by nothing else, and `DepthCue` (a far point shrinking and fading) unless it is
 * none.
 */
export function painterOnly(options: Readonly<Record<string, unknown>>): string[] {
  const found: string[] = PAINTER_ONLY.filter((name) => options[name] !== undefined && options[name] !== false);
  if (typeof options.DepthCue === "number" && options.DepthCue !== 0) found.push("DepthCue");
  return found;
}

/** The primitive options that send a box to the painter, as the box holds them; empty when the backend reads every one. */
export function painterOnlyOptions(box: Box): string[] {
  const drawing = graphics3dOf(box)?.box;
  if (drawing === undefined) return [];
  const found = new Set<string>();
  const frame = graphics3dFrame(box);
  for (const entry of frame?.entries ?? []) for (const name of painterOnly(optionsOfBox(entry.node))) found.add(name);
  return [...found];
}

/** Whether the backend draws `box`: it holds a filled primitive (a face or a bar) and nothing only the painter reads. */
export function drawsOnGpu(box: Box): boolean {
  const frame = graphics3dFrame(box);
  if (frame === undefined) return false;
  const filled = frame.entries.some((e) => e.node[0] === "Polygon3DBox" || e.node[0] === "CuboidBox");
  return filled && painterOnlyOptions(box).length === 0;
}

/** The scene of `box`, or undefined where it is not a `Graphics3DBox`. */
export function sceneOfBox(box: Box): Scene | undefined {
  const frame = graphics3dFrame(box);
  return frame === undefined ? undefined : sceneOfFrame(frame);
}

export function sceneOfFrame(frame: Graphics3dFrame): Scene {
  const palette: string[] = [];
  const ids = new Map<string, number>();
  const paletteIndex = (css: string): number => {
    let id = ids.get(css);
    if (id === undefined) {
      id = palette.length;
      palette.push(css);
      ids.set(css, id);
    }
    return id;
  };

  const { sides, range } = frame;
  // A normal given in data coordinates is turned into the drawn box's: lengths scale by `side / span`, so a
  // normal scales by its inverse. That is the map of a linear axis. Under `ScalingFunctions` (log, sqrt) the
  // drawn length of a data step varies along the axis, so the true normal differs from this one by that factor:
  // a surface over a log x axis is lit as if the axis were linear, wrongly tilted where the axis is most stretched
  // (near x = lo). `Plot3D`'s own boxes carry no `VertexNormals`, so only a parametric box under a scaling is affected.
  const span = range.map(([lo, hi]) => (hi > lo ? hi - lo : 1));
  const drawnNormal = (n: Triple): Triple => {
    const v: Triple = [(n[0] * span[0]!) / sides[0], (n[1] * span[1]!) / sides[1], (n[2] * span[2]!) / sides[2]];
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 0 && Number.isFinite(length) ? [v[0] / length, v[1] / length, v[2] / length] : [0, 0, 1];
  };
  const drawn = (p: Triple): Triple => [p[0] * sides[0], p[1] * sides[1], p[2] * sides[2]];

  const positions = new Floats();
  const normals = new Floats();
  const colors: number[] = [];
  const indices: number[] = [];
  const triangles: TriangleBatch[] = [];
  const segmentEnds = new Floats();
  const segmentColors: number[] = [];
  const segments: MarkBatch[] = [];
  const pointPositions = new Floats();
  const pointColors: number[] = [];
  const points: MarkBatch[] = [];

  const vertex = (p: Triple, n: Triple, color: number): number => {
    positions.push(...p);
    normals.push(...n);
    colors.push(color);
    return colors.length - 1;
  };

  // A complex's vertices in the unit cube, once however many primitives index them.
  const unitCache = new Map<readonly Triple[], (Triple | undefined)[]>();
  const unitsOf = (vertices: readonly Triple[]): (Triple | undefined)[] => {
    let found = unitCache.get(vertices);
    if (found === undefined) unitCache.set(vertices, (found = vertices.map(frame.unit)));
    return found;
  };
  // The scene vertex of each complex vertex, for the primitives that share them.
  const sharedCache = new Map<readonly Triple[], Int32Array>();

  const polygon = (entry: Entry): void => {
    const o = optionsOfBox(entry.node);
    const rings: number[][] = Array.isArray(o.Indices)
      ? o.Indices.flatMap((ring) => (numbers(ring) ? [numbers(ring)!] : []))
      : [];
    const own = triples(o.Points);
    const known = entry.vertices === undefined ? undefined : unitsOf(entry.vertices);
    const faces: (Triple | undefined)[][] =
      rings.length > 0 ? rings.map((r) => r.map((i) => known?.[i])) : own.length >= 3 ? [own.map(frame.unit)] : [];
    const faceColors = strings(o.FaceColors);
    const smoothNormals =
      entry.normals !== undefined && entry.vertices !== undefined && entry.normals.length === entry.vertices.length;
    const vertexColors =
      entry.colors !== undefined && entry.vertices !== undefined && entry.colors.length === entry.vertices.length;
    const shared = smoothNormals && vertexColors && rings.length > 0;
    // A face whose color the lowering has already shaded (its own `Points`, one `FaceForm`) is drawn as it is.
    const lit = !(rings.length === 0 && o.FaceForm !== undefined);
    const first = indices.length;
    let sum: Triple = [0, 0, 0];
    let count = 0;
    const tally = (p: Triple): void => {
      sum = [sum[0] + p[0], sum[1] + p[1], sum[2] + p[2]];
      count++;
    };
    let cache: Int32Array | undefined;
    if (shared && entry.vertices !== undefined) {
      cache = sharedCache.get(entry.vertices);
      if (cache === undefined) {
        cache = new Int32Array(entry.vertices.length).fill(-1);
        sharedCache.set(entry.vertices, cache);
      }
    }
    faces.forEach((ring, k) => {
      if (ring.length < 3 || ring.some((p) => p === undefined)) return;
      const pts = ring as Triple[];
      const slots = rings.length > 0 ? rings[k]! : [];
      const color = paletteIndex(faceColors[k] ?? (typeof o.FaceForm === "string" ? o.FaceForm : INK));
      const flat = ringNormal(pts.map(drawn));
      const at: number[] = pts.map((p, j) => {
        const slot = slots[j];
        if (cache !== undefined && slot !== undefined) {
          const had = cache[slot]!;
          if (had >= 0) return had;
          const made = vertex(p, drawnNormal(entry.normals![slot]!), paletteIndex(entry.colors![slot]!));
          cache[slot] = made;
          return made;
        }
        const n = smoothNormals && slot !== undefined ? drawnNormal(entry.normals![slot]!) : flat;
        return vertex(p, n, vertexColors && slot !== undefined ? paletteIndex(entry.colors![slot]!) : color);
      });
      for (const p of pts) tally(p);
      indices.push(...triangulate(at));
    });
    if (indices.length > first)
      triangles.push({
        first,
        count: indices.length - first,
        opacity: typeof o.Opacity === "number" ? Math.max(0, Math.min(1, o.Opacity)) : 1,
        lit,
        centroid: mean(sum, count),
      });
  };

  // A bar: six faces, each flat, in the color of its top.
  const cuboid = (entry: Entry): void => {
    const o = optionsOfBox(entry.node);
    const [min, max] = [numbers(o.Min), numbers(o.Max)];
    if (min?.length !== 3 || max?.length !== 3) return;
    const lo = frame.unit(min as unknown as Triple);
    const hi = frame.unit(max as unknown as Triple);
    if (lo === undefined || hi === undefined) return;
    const color = paletteIndex(typeof o.FaceForm === "string" ? o.FaceForm : INK);
    const first = indices.length;
    const corner = (i: number, j: number, k: number): Triple => [
      i ? hi[0] : lo[0],
      j ? hi[1] : lo[1],
      k ? hi[2] : lo[2],
    ];
    const axes: [number, number, number][] = [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ];
    for (const [a, b, c] of axes)
      for (const side of [0, 1]) {
        const at = (u: number, v: number): Triple => {
          const idx = [0, 0, 0];
          idx[a!] = side;
          idx[b!] = u;
          idx[c!] = v;
          return corner(idx[0]!, idx[1]!, idx[2]!);
        };
        const sign = side ? 1 : -1;
        const normal: Triple = [a === 0 ? sign : 0, a === 1 ? sign : 0, a === 2 ? sign : 0];
        indices.push(...triangulate([at(0, 0), at(1, 0), at(1, 1), at(0, 1)].map((p) => vertex(p, normal, color))));
      }
    const centroid: Triple = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    triangles.push({ first, count: indices.length - first, opacity: 1, lit: true, centroid });
    // The twelve edges are the bar's own geometry, a darkened bar color, and lie on its faces: pushed like a mesh line.
    const edge = paletteIndex(
      `color-mix(in srgb, ${typeof o.FaceForm === "string" ? o.FaceForm : INK} ${BAR_EDGE_SHARE}%, #000000)`,
    );
    const firstEdge = segmentColors.length / 2;
    for (let k = 0; k < 3; k++)
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          const a: [number, number, number] = [0, 0, 0];
          const b: [number, number, number] = [0, 0, 0];
          const [m, n] = [(k + 1) % 3, (k + 2) % 3];
          a[k] = lo[k]!;
          b[k] = hi[k]!;
          a[m] = b[m] = i ? hi[m]! : lo[m]!;
          a[n] = b[n] = j ? hi[n]! : lo[n]!;
          segmentEnds.push(...a, ...b);
          segmentColors.push(edge, edge);
        }
    segments.push({ first: firstEdge, count: 12, size: BAR_EDGE_WIDTH, opacity: 1, mesh: true, centroid });
  };

  const line = (entry: Entry): void => {
    const o = optionsOfBox(entry.node);
    const known = entry.vertices === undefined ? undefined : unitsOf(entry.vertices);
    const slots = numbers(o.Indices);
    const run: (Triple | undefined)[] =
      known !== undefined && slots ? slots.map((i) => known[i]) : triples(o.Points).map(frame.unit);
    const mesh = o.Role === "Mesh";
    const own = strings(o.VertexColors);
    // A color run along a gradient is a thin mark in a value of it, which the page keeps legible.
    const keep = o[COLOR_SCALE] === true ? onPage : (css: string): string => css;
    const colorOf = (k: number): number => paletteIndex(mesh ? MESH_LINE_INK : keep(own[k] || INK));
    const first = segmentColors.length / 2;
    let sum: Triple = [0, 0, 0];
    let count = 0;
    for (let k = 0; k + 1 < run.length; k++) {
      const [a, b] = [run[k], run[k + 1]];
      if (a === undefined || b === undefined) continue;
      segmentEnds.push(...a, ...b);
      segmentColors.push(colorOf(k), colorOf(k + 1));
      sum = [sum[0] + a[0] + b[0], sum[1] + a[1] + b[1], sum[2] + a[2] + b[2]];
      count += 2;
    }
    const added = segmentColors.length / 2 - first;
    if (added > 0)
      segments.push({
        first,
        count: added,
        size: typeof o.Thickness === "number" ? o.Thickness : mesh ? 0.7 : 2.4,
        opacity: typeof o.Opacity === "number" ? Math.max(0, Math.min(1, o.Opacity)) : mesh ? MESH_LINE_OPACITY : 1,
        mesh,
        centroid: mean(sum, count),
      });
  };

  const dots = (entry: Entry): void => {
    const o = optionsOfBox(entry.node);
    const own = strings(o.PointColors);
    const keep = o[COLOR_SCALE] === true ? onPage : (css: string): string => css;
    const first = pointColors.length;
    let sum: Triple = [0, 0, 0];
    let count = 0;
    triples(o.Points).forEach((p, k) => {
      const q = frame.unit(p);
      if (q === undefined) return;
      pointPositions.push(...q);
      pointColors.push(paletteIndex(keep(own[k] || INK)));
      sum = [sum[0] + q[0], sum[1] + q[1], sum[2] + q[2]];
      count++;
    });
    if (count > 0)
      points.push({
        first,
        count,
        size: typeof o.PointSize === "number" ? o.PointSize : 3.2,
        opacity: 1,
        mesh: false,
        centroid: mean(sum, count),
      });
  };

  for (const entry of frame.entries)
    switch (entry.node[0]) {
      case "Polygon3DBox":
        polygon(entry);
        break;
      case "CuboidBox":
        cuboid(entry);
        break;
      case "Line3DBox":
        line(entry);
        break;
      case "Point3DBox":
        dots(entry);
        break;
      default:
    }

  return {
    positions: positions.array(),
    normals: normals.array(),
    colors: Uint32Array.from(colors),
    indices: Uint32Array.from(indices),
    triangles,
    segmentEnds: segmentEnds.array(),
    segmentColors: Uint32Array.from(segmentColors),
    segments,
    pointPositions: pointPositions.array(),
    pointColors: Uint32Array.from(pointColors),
    points,
    palette,
  };
}
