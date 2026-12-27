// `Graphics3D(primitives, options)` read from MathJSON: Wolfram's primitives in space, with the
// directives of `directives.ts` scoped as in the plane (a directive holds for what follows it in
// its list). Every primitive here is flat: a point, a polyline, a polygon or a text, and a solid
// (`Cuboid`, `Tetrahedron`, `Polyhedron`, …) is its faces. The round ones (`Sphere`, `Ball`, `Ellipsoid`,
// `Cylinder`, `Cone`, `Tube`) are grids of points, welded into meshes with outward normals by `meshOfGrid` when the box is
// made, so a transform moves the grid and the normals follow. What is not read is named in the box's `Notes`.
//
// A face keeps the color its look gives it: both backends light every filled face themselves.

import { type Box, graphicsComplex3d, inset, line3d, type OptionValue, point3d, polygon3d } from "@notatio/boxes";
import { directive, type GraphicsLook, pixels } from "./directives.ts";
import { argsOf, headOf, type Json } from "./frame-json.ts";
import { type Graphics3dOptions, graphics3dMarksBox } from "./graphics-3d-box.ts";
import { graphics3dOptionsOf, type Graphics3dSettings } from "./graphics-3d-lowering.ts";
import { categoryColors, plotPalette } from "./plot-color.ts";
import type { Triple } from "./extent.ts";
import { heldNumber as numOf } from "./primitives.ts";
import { minMax } from "./extent.ts";
import { meshOfGrid } from "./mesh.ts";
import {
  add,
  coneGrids,
  cross,
  cylinderGrids,
  dot,
  ellipsoidGrid,
  type GridPart,
  norm,
  sphereGrid,
  sub,
  times,
  tubeGrid,
  unit,
} from "./round-grids.ts";

/** A primitive in space, with the look in force where it stands. */
export type Primitive3 = (
  | { kind: "point"; points: Triple[] }
  | { kind: "line"; points: Triple[] }
  | { kind: "polygon"; points: Triple[]; /** An arrowhead: drawn in its line's color, flat. */ ink?: true }
  | { kind: "text"; text: string; at: Triple }
  /** A round primitive's grid of points (`meshOfGrid`'s input), and which sides close. */
  | { kind: "mesh"; grid: Triple[][]; wrapU?: boolean; wrapV?: boolean }
) & { look?: GraphicsLook };

/** What `primitives3dOf` read, and the heads it met and does not read, each once. */
export interface Read3 {
  readonly primitives: Primitive3[];
  readonly unread: string[];
}

/** The axis a bare `Cylinder`, `Cone` or `Tube` stands on. */
const AXIS: Triple[] = [
  [0, 0, -1],
  [0, 0, 1],
];

const isList = (node: Json): boolean => headOf(node) === "List" || headOf(node) === "Tuple";

/** A point: three numbers, or inside a `GraphicsComplex` the number of one of its points. */
function tripleOf(node: Json, coordinates?: readonly Triple[]): Triple | undefined {
  if (coordinates !== undefined) {
    const index = isList(node) ? undefined : numOf(node);
    return index !== undefined && Number.isInteger(index) ? coordinates[index - 1] : undefined;
  }
  if (!isList(node)) return undefined;
  const parts = argsOf(node).map(numOf);
  return parts.length === 3 && parts.every((v) => v !== undefined && Number.isFinite(v))
    ? (parts as unknown as Triple)
    : undefined;
}

/** A list of points; one point alone is a list of one. */
function triplesOf(node: Json, coordinates?: readonly Triple[]): Triple[] {
  const one = tripleOf(node, coordinates);
  if (one !== undefined) return [one];
  if (!isList(node)) return [];
  const all = argsOf(node).map((entry) => tripleOf(entry, coordinates));
  return all.every((p) => p !== undefined) ? (all as Triple[]) : [];
}

/** Several lists of points (`Line([[p, q], [r, s]])`), or the one list. */
function pathsOf(node: Json, coordinates?: readonly Triple[]): Triple[][] {
  const one = triplesOf(node, coordinates);
  if (one.length > 0) return [one];
  return isList(node)
    ? argsOf(node)
        .map((entry) => triplesOf(entry, coordinates))
        .filter((p) => p.length > 0)
    : [];
}

/** The faces of a solid on `vertices`, each a ring of vertex numbers from 0. */
const faces = (vertices: readonly Triple[], rings: readonly (readonly number[])[]): Triple[][] =>
  rings.map((ring) => ring.map((i) => vertices[i]!));

/** A box's six faces from its corner `p` and its three edges. */
function boxFaces(p: Triple, [a, b, c]: readonly [Triple, Triple, Triple]): Triple[][] {
  const v = [
    p,
    add(p, a),
    add(add(p, a), b),
    add(p, b),
    add(p, c),
    add(add(p, a), c),
    add(add(add(p, a), b), c),
    add(add(p, b), c),
  ];
  return faces(v, HEXAHEDRON);
}

// Vertex orders are Wolfram's: a hexahedron's bottom ring then its top, a prism's two triangles, a
// pyramid's base then its apex.
const HEXAHEDRON = [
  [0, 3, 2, 1],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
];
const TETRAHEDRON = [
  [0, 2, 1],
  [0, 1, 3],
  [1, 2, 3],
  [2, 0, 3],
];
const PRISM = [
  [0, 2, 1],
  [3, 4, 5],
  [0, 1, 4, 3],
  [1, 2, 5, 4],
  [2, 0, 3, 5],
];
const PYRAMID = [
  [0, 3, 2, 1],
  [0, 1, 4],
  [1, 2, 4],
  [2, 3, 4],
  [3, 0, 4],
];
const SOLIDS: Readonly<Record<string, { readonly count: number; readonly rings: readonly (readonly number[])[] }>> = {
  Tetrahedron: { count: 4, rings: TETRAHEDRON },
  Hexahedron: { count: 8, rings: HEXAHEDRON },
  Prism: { count: 6, rings: PRISM },
  Pyramid: { count: 5, rings: PYRAMID },
};

/** An arrowhead's length and half-width, as shares of its arrow's length. */
const [ARROW_HEAD, ARROW_HALF] = [0.18, 0.06];

/** An arrow's shaft and its head, a four-sided pyramid at the last point. */
function arrowOf(points: readonly Triple[], look: GraphicsLook): Primitive3[] {
  if (points.length < 2) return [];
  const [tail, tip] = [points.at(-2)!, points.at(-1)!];
  const along = unit(sub(tip, tail));
  const length = points.slice(1).reduce((sum, p, i) => sum + norm(sub(p, points[i]!)), 0);
  const styled = Object.keys(look).length > 0 ? { look } : {};
  if (along === undefined || !(length > 0)) return [{ kind: "line", points: [...points], ...styled }];
  // Any direction off the shaft, then the two across it.
  const off: Triple = Math.abs(along[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = unit(cross(along, off))!;
  const w = cross(along, u);
  const head = Math.min(
    length * (look.arrowheads !== undefined ? look.arrowheads * 4 : ARROW_HEAD),
    norm(sub(tip, tail)),
  );
  const half = (head * ARROW_HALF) / ARROW_HEAD;
  const base = sub(tip, times(along, head));
  const ring = [
    add(base, times(u, half)),
    add(base, times(w, half)),
    sub(base, times(u, half)),
    sub(base, times(w, half)),
  ];
  return [
    { kind: "line", points: [...points.slice(0, -1), base], ...styled },
    ...ring.map((corner, k): Primitive3 => ({
      kind: "polygon",
      points: [corner, ring[(k + 1) % 4]!, tip],
      ink: true,
      ...styled,
    })),
    { kind: "polygon", points: ring, ink: true, ...styled },
  ];
}

/** `p` turned by `angle` about the axis `w` through `center` (Rodrigues' formula). */
function turned(p: Triple, angle: number, w: Triple, center: Triple): Triple {
  const q = sub(p, center);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return add(center, add(add(times(q, c), times(cross(w, q), s)), times(w, dot(w, q) * (1 - c))));
}

function moved(p: Primitive3, f: (q: Triple) => Triple): Primitive3 {
  if (p.kind === "mesh") return { ...p, grid: p.grid.map((row) => row.map(f)) };
  return p.kind === "text" ? { ...p, at: f(p.at) } : { ...p, points: p.points.map(f) };
}

/** A 3 by 3 matrix as its rows. */
function matrixOf(node: Json): [Triple, Triple, Triple] | undefined {
  const rows = isList(node) ? argsOf(node).map((row) => tripleOf(row)) : [];
  return rows.length === 3 && rows.every((r) => r !== undefined) ? (rows as [Triple, Triple, Triple]) : undefined;
}

/**
 * The lower triangle `L` of an ellipsoid's shape: radii give `diag(r)`, and Wolfram's weight matrix
 * `Σ`, the solid `(x - c)ᵀ Σ⁻¹ (x - c) ≤ 1`, its Cholesky factor `Σ = L Lᵀ`. Undefined unless the
 * radii are positive, or `Σ` is symmetric positive definite.
 */
function shapeOf(node: Json): [Triple, Triple, Triple] | undefined {
  const radii = tripleOf(node);
  if (radii !== undefined) {
    if (!radii.every((r) => r > 0)) return undefined;
    const [a, b, c] = radii;
    return [
      [a, 0, 0],
      [0, b, 0],
      [0, 0, c],
    ];
  }
  const m = matrixOf(node);
  if (m === undefined || [0, 1, 2].some((i) => [0, 1, 2].some((j) => m[i]![j] !== m[j]![i]))) return undefined;
  const [[xx], [yx, yy], [zx, zy, zz]] = m;
  const a = Math.sqrt(xx);
  const [b, c] = [yx / a, zx / a];
  const d = Math.sqrt(yy - b * b);
  const e = (zy - b * c) / d;
  const f = Math.sqrt(zz - c * c - e * e);
  // A pivot that is not positive leaves a zero, or a `NaN` from here on.
  return a > 0 && d > 0 && f > 0
    ? [
        [a, 0, 0],
        [b, d, 0],
        [c, e, f],
      ]
    : undefined;
}

/** A polyhedron's faces on `points`: rings of at least three point numbers from 1, all of them or none. */
function ringsOf(node: Json, points: readonly Triple[]): Triple[][] {
  const rings = (isList(node) ? argsOf(node) : []).map((face) => {
    const ring = isList(face) ? argsOf(face).map((i) => tripleOf(i, points)) : [];
    return ring.length >= 3 && ring.every((p) => p !== undefined) ? (ring as Triple[]) : undefined;
  });
  return rings.every((r) => r !== undefined) ? (rings as Triple[][]) : [];
}

const strOf = (node: Json): string | undefined => {
  if (typeof node === "string" && node.length >= 2 && node.startsWith("'") && node.endsWith("'"))
    return node.slice(1, -1);
  const str = (node as { str?: unknown } | null)?.str;
  return typeof str === "string" ? str : undefined;
};

/**
 * The primitives `node` holds, each with the look in force where it stands: `node` is one primitive
 * or a list, and a list scopes its directives as Wolfram's does. `coordinates` are a
 * `GraphicsComplex`'s points, which its primitives name by number.
 */
export function primitives3dOf(node: Json, look: GraphicsLook = {}, coordinates?: readonly Triple[]): Read3 {
  const unread = new Set<string>();
  const read = (at: Json, inForce: GraphicsLook, coords: readonly Triple[] | undefined): Primitive3[] => {
    const styled = Object.keys(inForce).length > 0 ? { look: inForce } : {};
    const head = headOf(at);
    const args = argsOf(at);
    const meshes = (parts: GridPart | readonly GridPart[]): Primitive3[] =>
      [parts].flat().map((part): Primitive3 => ({ kind: "mesh", ...part, ...styled }));
    const polygons = (rings: readonly Triple[][]): Primitive3[] =>
      rings.filter((ring) => ring.length >= 3).map((points): Primitive3 => ({ kind: "polygon", points, ...styled }));
    switch (head) {
      case "List":
      case "Tuple": {
        // A directive holds for what follows it in this list, and not past its end.
        let current = inForce;
        const out: Primitive3[] = [];
        for (const entry of args) {
          const next = directive(current, entry);
          if (next !== undefined) current = next;
          else for (const made of read(entry, current, coords)) out.push(made);
        }
        return out;
      }
      case "Point": {
        const points = triplesOf(args[0], coords);
        return points.length > 0 ? [{ kind: "point", points, ...styled }] : [];
      }
      case "Line":
        return pathsOf(args[0], coords).map((points): Primitive3 => ({ kind: "line", points, ...styled }));
      case "Arrow":
        return pathsOf(args[0], coords).flatMap((points) => arrowOf(points, inForce));
      case "Polygon":
      case "Triangle":
        return polygons(pathsOf(args[0], coords));
      case "Cuboid": {
        const p = args[0] === undefined ? ([0, 0, 0] as const) : tripleOf(args[0], coords);
        const q = args[1] === undefined ? p && add(p, [1, 1, 1]) : tripleOf(args[1], coords);
        if (p === undefined || q === undefined) return [];
        const d = sub(q, p);
        return polygons(
          boxFaces(p, [
            [d[0], 0, 0],
            [0, d[1], 0],
            [0, 0, d[2]],
          ]),
        );
      }
      case "Parallelepiped": {
        const p = tripleOf(args[0], coords);
        const edges = triplesOf(args[1]);
        return p !== undefined && edges.length === 3
          ? polygons(boxFaces(p, edges as unknown as [Triple, Triple, Triple]))
          : [];
      }
      case "Tetrahedron":
      case "Hexahedron":
      case "Prism":
      case "Pyramid": {
        const solid = SOLIDS[head]!;
        // One solid's points, or a list of solids.
        const groups = pathsOf(args[0], coords).filter((points) => points.length === solid.count);
        return groups.flatMap((points) => polygons(faces(points, solid.rings)));
      }
      case "Ball":
      case "Sphere": {
        // Sphere[] is the unit sphere at the origin; one centre, or a list of them. A ball is its solid.
        const centers = args[0] === undefined ? [[0, 0, 0] as Triple] : triplesOf(args[0], coords);
        const r = args[1] === undefined ? 1 : numOf(args[1]);
        return r !== undefined && r > 0 ? centers.flatMap((c) => meshes([sphereGrid(c, r)])) : [];
      }
      case "Ellipsoid": {
        const center = tripleOf(args[0], coords);
        const shape = shapeOf(args[1]);
        return center !== undefined && shape !== undefined ? meshes(ellipsoidGrid(center, shape)) : [];
      }
      case "Polyhedron":
        return polygons(ringsOf(args[1], triplesOf(args[0], coords)));
      case "Cylinder":
      case "Cone": {
        // The axis from the first point to the second (a cone's base, then its apex), or a list of axes.
        const axes = args[0] === undefined ? [AXIS] : pathsOf(args[0], coords).filter((ends) => ends.length === 2);
        const r = args[1] === undefined ? 1 : numOf(args[1]);
        const grids = head === "Cone" ? coneGrids : cylinderGrids;
        return r !== undefined && r > 0 ? axes.flatMap(([p, q]) => meshes(grids(p!, q!, r))) : [];
      }
      case "Tube": {
        const paths = args[0] === undefined ? [AXIS] : pathsOf(args[0], coords);
        const r = args[1] === undefined ? 1 : numOf(args[1]);
        if (r === undefined || !(r > 0)) return [];
        return paths.flatMap((path) => meshes(tubeGrid(path, r) ?? []));
      }
      case "Text": {
        const text = strOf(args[0]) ?? (typeof args[0] === "number" ? String(args[0]) : undefined);
        const where = tripleOf(args[1], coords);
        return text !== undefined && where !== undefined ? [{ kind: "text", text, at: where, ...styled }] : [];
      }
      case "Style": {
        const own = args.slice(1).reduce<GraphicsLook>((l, entry) => directive(l, entry) ?? l, inForce);
        return read(args[0], own, coords);
      }
      case "GraphicsComplex": {
        const points = triplesOf(args[0]);
        return points.length > 0 ? read(args[1], inForce, points) : [];
      }
      case "Translate": {
        const inner = read(args[0], inForce, coords);
        // One shift, or a copy at each of several.
        return triplesOf(args[1]).flatMap((v) => inner.map((p) => moved(p, (q) => add(q, v))));
      }
      case "Rotate": {
        const angle = numOf(args[1]);
        const axis = args[2] === undefined ? ([0, 0, 1] as const) : tripleOf(args[2]);
        const w = axis && unit(axis);
        const center = args[3] === undefined ? ([0, 0, 0] as const) : tripleOf(args[3]);
        if (angle === undefined || w === undefined || center === undefined) return [];
        return read(args[0], inForce, coords).map((p) => moved(p, (q) => turned(q, angle, w, center)));
      }
      case "Scale": {
        const one = numOf(args[1]);
        const by = one !== undefined ? ([one, one, one] as const) : tripleOf(args[1]);
        const center = args[2] === undefined ? ([0, 0, 0] as const) : tripleOf(args[2]);
        if (by === undefined || center === undefined) return [];
        return read(args[0], inForce, coords).map((p) =>
          moved(p, (q) => [0, 1, 2].map((k) => center[k]! + (q[k]! - center[k]!) * by[k]!) as unknown as Triple),
        );
      }
      case "GeometricTransformation": {
        // A matrix, or a matrix and a shift.
        const pair = isList(args[1]) && matrixOf(args[1]) === undefined ? argsOf(args[1]) : [args[1]];
        const m = matrixOf(pair[0]);
        const shift = pair[1] === undefined ? ([0, 0, 0] as const) : tripleOf(pair[1]);
        if (m === undefined || shift === undefined) return [];
        return read(args[0], inForce, coords).map((p) =>
          moved(p, (q) => add([dot(m[0], q), dot(m[1], q), dot(m[2], q)], shift)),
        );
      }
      default:
        if (head !== undefined) unread.add(head);
        return [];
    }
  };
  const primitives = read(node, look, coordinates);
  return { primitives, unread: [...unread] };
}

const LINE_WIDTH = 1.6;
const POINT_RADIUS = 3;
const FONT_SIZE = 10;

/**
 * A round primitive's mesh as one complex: the welded vertices with their `VertexNormals`, and the faces in
 * the one color (a face is stroked in its own color, so no grid outline shows; the vertices carry it too, so
 * the GPU shares them). A grid with no face to draw has no box.
 */
function meshBox(p: Extract<Primitive3, { kind: "mesh" }>, faceColor: string): Box | undefined {
  const look = p.look ?? {};
  const mesh = meshOfGrid(p.grid, { wrapU: p.wrapU === true, wrapV: p.wrapV === true });
  if (mesh.faces.length === 0) return undefined;
  const face = look.face === undefined ? look : look.face;
  const color = face?.color ?? look.color ?? (look.face === null ? (look.edge?.color ?? faceColor) : faceColor);
  const opacity = face?.opacity ?? look.opacity;
  const surface = polygon3d({
    Indices: mesh.faces.map((f) => [...f]),
    FaceColors: mesh.faces.map(() => color),
    EdgeWidth: 0.5,
    ...(face === null && { Wireframe: true }),
    ...(opacity !== undefined && { Opacity: opacity }),
  });
  return graphicsComplex3d(
    mesh.vertices.map((v) => [...v]),
    [surface],
    { VertexNormals: mesh.normals.map((n) => [...n]), VertexColors: mesh.vertices.map(() => color) },
  );
}

/** One primitive as its box: the colors resolved. */
function boxOf(p: Primitive3, faceColor: string): Box | undefined {
  if (p.kind === "mesh") return meshBox(p, faceColor);
  const look = p.look ?? {};
  if (p.kind === "point")
    return point3d({
      Points: p.points.map((q) => [...q]),
      ...(look.color !== undefined && { PointColors: p.points.map(() => look.color!) }),
      PointSize: look.pointSize ? pixels(look.pointSize) / 2 : POINT_RADIUS,
      DepthCue: 0,
    });
  if (p.kind === "line")
    return line3d({
      Points: p.points.map((q) => [...q]),
      ...(look.color !== undefined && { VertexColors: p.points.map(() => look.color!) }),
      Thickness: look.thickness ? pixels(look.thickness) : LINE_WIDTH,
    });
  if (p.kind === "text")
    return inset(p.text, { Center: [...p.at], Size: look.fontSize ?? FONT_SIZE, Anchor: "Center" });
  // An arrowhead is its line's color, as the shaft is.
  if (p.ink)
    return polygon3d({ Points: p.points.map((q) => [...q]), FaceForm: look.color ?? "currentColor", EdgeOpacity: 0 });
  const face = look.face === undefined ? look : look.face;
  const edge = look.edge;
  const points: OptionValue = p.points.map((q) => [...q]);
  // `FaceForm(None)` leaves the outline.
  if (face === null)
    return polygon3d({ Points: points, Wireframe: true, FaceForm: edge?.color ?? look.color ?? faceColor });
  const opacity = face.opacity ?? look.opacity;
  return polygon3d({
    Points: points,
    FaceForm: face.color ?? look.color ?? faceColor,
    ...(opacity !== undefined && { Opacity: opacity }),
    ...(edge === null && { EdgeOpacity: 0 }),
    ...(edge?.color !== undefined && { EdgeColor: edge.color }),
    ...(edge?.thickness && { EdgeWidth: pixels(edge.thickness) }),
  });
}

/** The cube that holds every point at one scale for the three axes, so a shape keeps its proportions. */
function cubeAround(points: readonly Triple[]): [[number, number], [number, number], [number, number]] {
  const spans = [0, 1, 2].map((k) => {
    const values = points.map((p) => p[k]!);
    return minMax(values);
  });
  const side = Math.max(...spans.map(([lo, hi]) => hi - lo)) || 2;
  return spans.map(([lo, hi]) => [(lo + hi) / 2 - side / 2, (lo + hi) / 2 + side / 2]) as [
    [number, number],
    [number, number],
    [number, number],
  ];
}

/**
 * A `Graphics3D`'s primitives as a `Graphics3DBox`, at true scale in a cube that holds them. A head
 * that is not read is named in the box's `Notes`; with nothing read the box is an empty frame.
 */
export function graphics3dPrimitivesBox(written: Json, options: Graphics3dOptions = {}): Box {
  const { primitives, unread } = primitives3dOf(written);
  const [faceColor] = categoryColors(plotPalette(options), 1);
  const all = primitives.flatMap((p) =>
    p.kind === "text" ? [p.at] : p.kind === "mesh" ? p.grid.flat().filter((q) => q.every(Number.isFinite)) : p.points,
  );
  const notes =
    unread.length === 0
      ? []
      : [`${unread.join(", ")} ${unread.length === 1 ? "is" : "are"} not drawn: no primitive of that name is read.`];
  return graphics3dMarksBox(
    primitives.map((p) => boxOf(p, faceColor!)).filter((box) => box !== undefined),
    all.length > 0 ? cubeAround(all) : undefined,
    options,
    notes,
  );
}

/**
 * A `Graphics3D`'s box from its settings, or undefined when it holds no primitives as written (a
 * lone `Line(points)` is a curve whose points the page evaluates). `Boxed -> False` and
 * `Axes -> False` both leave the frame out.
 */
export function primitivesBoxOfSettings(settings: Graphics3dSettings): Box | undefined {
  const text = settings["primitives"];
  if (text === undefined) return undefined;
  let written: Json;
  try {
    written = JSON.parse(text);
  } catch {
    return undefined;
  }
  const view = graphics3dOptionsOf(settings);
  return graphics3dPrimitivesBox(written, { ...view, axes: view.axes !== false && settings["boxed"] !== "false" });
}
