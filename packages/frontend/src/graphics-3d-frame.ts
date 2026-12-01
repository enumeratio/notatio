// The frame a `Graphics3DBox` is looked at in: the primitives it holds, the unit cube its `PlotRange` maps
// them into, and the one camera that places that cube on the page. The painter (`graphics-3d-draw.ts`), the
// chrome drawn around either backend and the WebGL backend's matrix (`graphics-3d-scene.ts`) all read the
// camera from here, so an axis lines up with a surface whichever drew it. Pure.

import { type Box, type BoxNode, graphics3dOf, isNode, type Options, optionsOfBox } from "@notatio/boxes";
import { noteLines, NOTE_LINE } from "./plot-box.ts";
import type { Triple } from "./extent.ts";
import { camera } from "./project3d.ts";
import { scale } from "./scales.ts";

/**
 * The ink of a mesh line and its opacity. A mesh line lies on the surface, so its contrast is against the
 * surface and not the page: on a dark page a foreground-colored line turns a sphere into a white wire cage.
 * Black at a low opacity is the same in both themes and on both backends.
 */
export const MESH_LINE_INK = "#000000";
export const MESH_LINE_OPACITY = 0.35;

/** The view a figure is turned to; what is absent is the box's own. */
export interface Graphics3dView {
  readonly azimuth?: number;
  readonly elevation?: number;
  readonly zoom?: number;
  /** The pointer, in viewBox units: the nearest vertex is marked and read out. */
  readonly hover?: readonly [number, number];
}

export const numbers = (value: unknown): number[] | undefined =>
  Array.isArray(value) && value.every((v) => typeof v === "number") ? (value as number[]) : undefined;
export const triples = (value: unknown): Triple[] =>
  Array.isArray(value) ? value.flatMap((p) => (numbers(p)?.length === 3 ? [numbers(p) as unknown as Triple] : [])) : [];
export const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((v) => (typeof v === "string" ? v : "")) : [];

/** The view a box starts at. */
export function graphics3dHome(box: Box): Required<Pick<Graphics3dView, "azimuth" | "elevation" | "zoom">> {
  const drawing = graphics3dOf(box)?.box;
  const o = drawing ? optionsOfBox(drawing) : {};
  return {
    azimuth: typeof o.Azimuth === "number" ? o.Azimuth : 45,
    elevation: typeof o.Elevation === "number" ? o.Elevation : 15,
    zoom: typeof o.Zoom === "number" ? o.Zoom : 1,
  };
}

/** A primitive and the vertices it indexes, when it sits in a complex. */
export interface Entry {
  readonly node: BoxNode;
  readonly vertices?: readonly Triple[];
  /** The complex's `VertexNormals` and `VertexColors`, when it has them. */
  readonly normals?: readonly Triple[];
  readonly colors?: readonly string[];
}

function collect(box: Box, complex: Omit<Entry, "node"> | undefined, out: Entry[]): void {
  if (!isNode(box)) return;
  switch (box[0]) {
    case "TagBox":
      // A tag names a role (`Surface`, `Mesh`); the drawer draws what it wraps.
      collect(box[1] as Box, complex, out);
      return;
    case "GraphicsComplex3DBox": {
      const o = optionsOfBox(box);
      const own = { vertices: triples(box[1]), normals: triples(o.VertexNormals), colors: strings(o.VertexColors) };
      for (const item of box[2]) collect(item, own, out);
      return;
    }
    case "Polygon3DBox":
    case "Line3DBox":
    case "Point3DBox":
    case "CuboidBox":
    case "InsetBox":
      out.push(complex === undefined ? { node: box } : { node: box, ...complex });
      return;
    default:
  }
}

/** The primitives of a `Graphics3DBox`, each with the complex it indexes into. */
export function entriesOf(drawing: BoxNode): Entry[] {
  const entries: Entry[] = [];
  for (const item of drawing[1] as readonly Box[]) collect(item, undefined, entries);
  return entries;
}

/** A point on the page, with how near it is to the viewer (larger is nearer). */
export type Placed = readonly [number, number, number];

/** The camera: a point of the unit cube to the page. It is affine. */
export type Cam = (x: number, y: number, z: number) => Placed;

/** The fixed camera's floor scale over its height scale (`S / L`): what a height is multiplied by to be drawn true. */
const HEIGHT_TO_FLOOR = 181 / 95;

/** A constant scale, the way a surface is framed: the unit cube sits in the middle of the frame. */
function fixedCamera(W: number, H: number, azimuth: number, elevation: number, zoom: number): Cam {
  const a = (azimuth * Math.PI) / 180;
  const e = (Math.max(-90, Math.min(90, elevation)) * Math.PI) / 180;
  const [cosA, sinA, cosE, sinE] = [Math.cos(a), Math.sin(a), Math.cos(e), Math.sin(e)];
  const S = 181 * zoom;
  const L = 95 * zoom;
  const cx = W / 2;
  const cy = H / 2 + 0.03 * H;
  return (px, py, pz) => {
    const x = px - 0.5;
    const y = py - 0.5;
    const z = pz - 0.5;
    const u = x * cosA - y * sinA; // screen-right
    const v = x * sinA + y * cosA; // toward the viewer, on the floor
    return [cx + u * S, cy + v * S * sinE - z * L * cosE, v * cosE + z * sinE];
  };
}

/** The whole cube fills the frame, whatever the view. */
function fitCamera(W: number, H: number, azimuth: number, elevation: number, zoom: number): Cam {
  const cam = camera({ width: W, height: H, azimuth, elevation, zoom });
  return (x, y, z) => {
    const p = cam.at(x, y, z);
    return [p.x, p.y, p.depth];
  };
}

/** `[lo, hi]` through a scaling function as a map onto the unit interval (a degenerate range is the middle). */
function unitAxis(name: string | undefined, range: readonly [number, number]): (v: number) => number {
  const s = scale(name);
  const [lo, hi] = [s.fwd(range[0]), s.fwd(range[1])];
  return hi > lo ? (v) => (s.fwd(v) - lo) / (hi - lo) : () => 0.5;
}

/** The bounding box of every vertex the primitives name, when the box states no `PlotRange`. */
function extentOf(entries: readonly Entry[]): readonly [readonly [number, number], ...(readonly [number, number])[]] {
  // Each primitive of a complex names the same vertices: count a complex once, and loop (a spread of
  // tens of thousands of values overflows the stack).
  const lists = new Set<readonly Triple[]>();
  for (const { vertices } of entries) if (vertices !== undefined) lists.add(vertices);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const take = (p: Triple): void => {
    for (let k = 0; k < 3; k++) {
      const v = p[k]!;
      if (Number.isFinite(v)) {
        lo[k] = Math.min(lo[k]!, v);
        hi[k] = Math.max(hi[k]!, v);
      }
    }
  };
  for (const list of lists) for (const p of list) take(p);
  for (const { node } of entries) for (const p of triples(optionsOfBox(node).Points)) take(p);
  const axis = (k: number): [number, number] => (lo[k]! <= hi[k]! ? [lo[k]!, hi[k]!] : [0, 1]);
  return [axis(0), axis(1), axis(2)];
}

/** The three axes' ranges. */
export type Ranges = readonly [readonly [number, number], readonly [number, number], readonly [number, number]];

/** Everything a drawer needs to put a box's points on the page. */
export interface Graphics3dFrame {
  /** The drawing's width and height (the height without the lines under it), and the whole frame's height. */
  readonly width: number;
  readonly height: number;
  readonly fullHeight: number;
  readonly notes: readonly string[];
  readonly options: Options;
  readonly entries: readonly Entry[];
  /** The data range each axis maps onto the unit interval. */
  readonly range: Ranges;
  /** A data point's place in the unit cube, or undefined where an axis scale has no value for it. */
  readonly unit: (p: Triple) => Triple | undefined;
  /** The unit cube to the page: x and y in viewBox units, and the nearness (larger is nearer). */
  readonly cam: Cam;
  /** A data point on the page, or undefined where it has none. */
  readonly at: (p: Triple) => Placed | undefined;
  /**
   * The side lengths of the drawn box, in the unit cube's units: the geometry the camera turns is the unit
   * cube scaled by them, which is what a normal must be taken in for a light to see the shape drawn.
   */
  readonly sides: Triple;
  /** The turn of the view (the matrix that takes the drawn box's directions to the viewer's: right, up, toward). */
  readonly rotation: readonly [Triple, Triple, Triple];
}

/** The rotation of a view: rows are the screen's right, up and toward-the-viewer axes in the drawn box's coordinates. */
export function viewRotation(azimuth: number, elevation: number): readonly [Triple, Triple, Triple] {
  const a = (azimuth * Math.PI) / 180;
  const e = (Math.max(-90, Math.min(90, elevation)) * Math.PI) / 180;
  const [cosA, sinA, cosE, sinE] = [Math.cos(a), Math.sin(a), Math.cos(e), Math.sin(e)];
  return [
    [cosA, -sinA, 0],
    [-sinA * sinE, -cosA * sinE, cosE],
    [sinA * cosE, cosA * cosE, sinE],
  ];
}

/**
 * The frame of `box` turned to `view`, or undefined when `box` is not a `Graphics3DBox`. `BoxRatios` are
 * the sides of the box: each axis shrinks about the middle to its share of the longest side, and the
 * height undoes the camera's own flattening of it, so the ratios are true scale.
 */
export function graphics3dFrame(box: Box, view: Graphics3dView = {}): Graphics3dFrame | undefined {
  const drawing = graphics3dOf(box)?.box;
  if (!drawing) return undefined;
  const o: Options = optionsOfBox(drawing);
  const size = numbers(o.ImageSize);
  const [W, full] = [size?.[0] ?? 360, size?.[1] ?? 260];
  // What the box says it did not draw is written under the figure, which keeps the height above it.
  const notes = noteLines(o.Notes);
  const H = full - NOTE_LINE * notes.length;
  const home = graphics3dHome(box);
  const [azimuth, elevation, zoom] = [
    view.azimuth ?? home.azimuth,
    view.elevation ?? home.elevation,
    view.zoom ?? home.zoom,
  ];
  const entries = entriesOf(drawing);
  const stated = Array.isArray(o.PlotRange) ? o.PlotRange.map(numbers) : [];
  const fallback = extentOf(entries);
  const range = [0, 1, 2].map((k) => {
    const r = stated[k];
    return (r?.length === 2 ? r : fallback[k]) as [number, number];
  }) as unknown as Ranges;
  const names = strings(o.ScalingFunctions);
  const axis = [0, 1, 2].map((k) => unitAxis(names[k], range[k]!));
  const fit = o.Framing === "Fit";
  const framed = (fit ? fitCamera : fixedCamera)(W, H, azimuth, elevation, zoom);
  const ratios = numbers(o.BoxRatios);
  const widest = ratios?.length === 3 ? Math.max(...ratios, 1e-12) : 1;
  const side = (k: number): number => (ratios?.length === 3 ? ratios[k]! / widest : 1);
  const cam: Cam =
    ratios?.length === 3 && !fit
      ? (x, y, z) =>
          framed(0.5 + (x - 0.5) * side(0), 0.5 + (y - 0.5) * side(1), 0.5 + (z - 0.5) * side(2) * HEIGHT_TO_FLOOR)
      : framed;
  const sides: Triple = fit
    ? [1, 1, 1]
    : ratios?.length === 3
      ? [side(0), side(1), side(2)]
      : [1, 1, 1 / HEIGHT_TO_FLOOR];
  const unit = (p: Triple): Triple | undefined => {
    const [x, y, z] = [axis[0]!(p[0]), axis[1]!(p[1]), axis[2]!(p[2])];
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? [x, y, z] : undefined;
  };
  const at = (p: Triple): Placed | undefined => {
    const q = unit(p);
    return q === undefined ? undefined : cam(q[0], q[1], q[2]);
  };
  return {
    width: W,
    height: H,
    fullHeight: full,
    notes,
    options: o,
    entries,
    range,
    unit,
    cam,
    at,
    sides,
    rotation: viewRotation(azimuth, elevation),
  };
}

/**
 * The camera as a matrix: `[sx, sy, depth]` of a unit-cube point `[x, y, z]` is `origin + x * columns[0] + y *
 * columns[1] + z * columns[2]`. Read off `cam` itself, so the shader's projection is the one the chrome uses.
 */
export function cameraMatrix(cam: Cam): {
  readonly origin: Placed;
  readonly columns: readonly [Placed, Placed, Placed];
} {
  const origin = cam(0, 0, 0);
  const column = (p: Placed): Placed => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  return { origin, columns: [column(cam(1, 0, 0)), column(cam(0, 1, 0)), column(cam(0, 0, 1))] };
}
