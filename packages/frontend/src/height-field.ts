// A height field's faces and mesh lines, from its grid: the pieces `Plot3D` and `ListPlot3D` draw. A cell with
// a corner that has no value is a hole, a face that leaves the `PlotRange` is clipped at the box and not dropped
// whole, and a mesh line is cut where it crosses the box. The two heads differ in where a node sits and what
// color a face takes, which they pass in.

import { line3d, type Box, type OptionValue, polygon3d, tag } from "@notatio/boxes";
import {
  type Bounds,
  capsOf,
  clipPolygon,
  clipPolygonBy,
  clipPolyline,
  clipPolylineBy,
  cuts,
  inside,
} from "./range-cut.ts";
import { meshLines, type MeshSetting } from "./mesh-lines.ts";
import {
  bandPieces,
  type Banding,
  type Corner,
  interiorValues,
  levelCountsOf,
  type LevelFace,
  levelRuns,
  levelsOf,
  type Shading,
  shadeOf,
} from "./mesh-levels.ts";
import { MESH_LINE_OPACITY } from "./graphics-3d-frame.ts";
import { type GraphicsLook, pixels } from "./directives.ts";
import type { Vertex3 } from "./mesh.ts";

/** What a height field is drawn from. */
export interface HeightField {
  /** Columns and rows of nodes. */
  readonly nx: number;
  readonly ny: number;
  /** Node `(i, j)`; a coordinate that is not finite makes it a hole. */
  readonly at: (i: number, j: number) => Vertex3;
  /** The color of the cell whose first corner is node `(i, j)`. */
  readonly faceColor: (i: number, j: number) => string;
  readonly mesh: MeshSetting;
  /** The `PlotRange` to cut to. */
  readonly bounds: Bounds;
  /** `RegionFunction`'s margin at node `(i, j)`, positive where the region holds: faces are cut where it crosses zero. */
  readonly margin?: ((i: number, j: number) => number) | undefined;
  /** `MeshStyle`: one look for the lines of each mesh function, cycled. */
  readonly meshStyles?: readonly GraphicsLook[] | undefined;
  /** `MeshFunctions`: each function's value at a node's point, in place of the parameter lines; `Mesh` counts their levels. */
  readonly meshFunctions?: ((p: Vertex3) => readonly number[]) | undefined;
  /** `MeshShading`: the colors of the bands between the mesh lines (of `x` and `y` where no `MeshFunctions` says). */
  readonly meshShading?: Shading | undefined;
  /** `Exclusions`: each excluded curve's function at a node's point; a cell the curve crosses is left out. */
  readonly exclusions?: ((p: Vertex3) => readonly number[]) | undefined;
  /** `Exclusions -> Automatic`: whether the cell whose first corner is node `(i, j)` is left out. */
  readonly cellOut?: ((i: number, j: number) => boolean) | undefined;
  /** `ClippingStyle`: draw a flat cap where a face was cut at the `PlotRange`. */
  readonly caps?: boolean | undefined;
  /** `Filling`: the height of the plane the surface's boundary is walled down to. */
  readonly fillTo?: number | undefined;
}

/** The vertices, faces and lines of a height field, ready to join a complex. */
export interface HeightFieldParts {
  readonly points: OptionValue[];
  /** The faces as indices into `points`: a quad, or more or fewer corners where one was cut. */
  readonly faces: number[][];
  readonly colors: string[];
  /** The mesh lines as indices into `points`. */
  readonly lines: number[][];
  /** The mesh function each line is a level of (0 for a parameter line), to pick its `MeshStyle`. */
  readonly lineFunction: number[];
  /** The caps `ClippingStyle` draws, as indices into `points`. */
  readonly caps: number[][];
  /** The walls `Filling` draws from the surface's boundary, as indices into `points`. */
  readonly walls: number[][];
}

export function heightFieldParts(field: HeightField): HeightFieldParts {
  const { nx, ny, at, bounds } = field;
  const cut = cuts(bounds);
  const points: OptionValue[] = [];
  const node = new Int32Array(nx * ny).fill(-1);
  const grid: Vertex3[] = Array.from({ length: nx * ny }, (_, n) => at(n % nx, Math.floor(n / nx)));
  const finite = (p: Vertex3): boolean => p.every(Number.isFinite);
  const margins = field.margin && grid.map((_, n) => field.margin!(n % nx, Math.floor(n / nx)));
  const kept = (n: number): boolean => margins === undefined || margins[n]! >= 0;
  // A node inside the box and the region is a vertex of its own; one outside only exists as the corner of a clipped face.
  grid.forEach((p, n) => {
    if (finite(p) && kept(n) && (!cut || inside(p, bounds))) {
      node[n] = points.length;
      points.push([...p]);
    }
  });
  const add = (p: Vertex3): number => points.push([...p]) - 1;

  // The mesh functions' values at each node (the node's own x and y where none is given), and their levels.
  const explicit = field.meshFunctions !== undefined;
  const values = grid.map((p) => (finite(p) ? [...(field.meshFunctions?.(p) ?? [p[0], p[1]])] : []));
  const count = values.find((v) => v.length > 0)?.length ?? 0;
  const column = (k: number): number[] => values.map((v) => v[k] ?? Number.NaN);
  const counts = levelCountsOf(field.mesh, count);
  const levels = counts.map((n, k) =>
    !explicit && (field.mesh === "All" || field.mesh === "Full") ? interiorValues(column(k)) : levelsOf(column(k), n),
  );
  const bandings: Banding[] = levels
    .map((l, slot) => ({ slot, levels: l }))
    .slice(0, field.meshShading?.matrix ? 2 : 1)
    .filter((b) => b.levels.length > 0);
  const shading = bandings.length > 0 ? field.meshShading : undefined;

  const faces: number[][] = [];
  const colors: string[] = [];
  const caps: number[][] = [];
  const cells: LevelFace[] = [];
  // The cells a face stands on; `Filling` walls the edges between these and what is not.
  const present = new Uint8Array(Math.max(0, nx - 1) * Math.max(0, ny - 1));
  const crossed = field.exclusions && grid.map((p) => (finite(p) ? [...field.exclusions!(p)] : []));
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const corners = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i];
      if (corners.some((n) => !finite(grid[n]!)) || field.cellOut?.(i, j)) continue;
      // A cell an excluded curve crosses has its corners on both sides of it, or on it.
      if (
        crossed?.[corners[0]!]?.some((_, e) => {
          const at = corners.map((n) => crossed[n]![e]!);
          return at.every(Number.isFinite) && Math.min(...at) <= 0 && Math.max(...at) >= 0;
        })
      )
        continue;
      present[j * (nx - 1) + i] = 1;
      if (explicit)
        cells.push({ ids: corners, points: corners.map((n) => grid[n]!), values: corners.map((n) => values[n]![0]!) });
      const ring: Corner[] = corners.map((n) => ({ p: grid[n]!, v: [...values[n]!, margins ? margins[n]! : 0] }));
      for (const piece of shading ? bandPieces(ring, bandings) : [{ corners: ring, band: [], whole: true }]) {
        const shade = shading && shadeOf(shading, piece.band);
        if (shade === null) continue;
        if (piece.whole && corners.every((n) => node[n]! >= 0)) {
          faces.push(corners.map((n) => node[n]!));
        } else {
          const rim = piece.corners.map((c) => c.p);
          const region = margins
            ? clipPolygonBy(
                rim,
                piece.corners.map((c) => c.v[count]!),
              )
            : rim;
          if (field.caps && cut) for (const cap of capsOf(region, bounds)) caps.push(cap.map(add));
          const clipped = clipPolygon(region, bounds);
          if (clipped.length === 0) continue;
          faces.push(clipped.map(add));
        }
        colors.push(shade ?? field.faceColor(i, j));
      }
    }

  // `Filling`: a wall from each edge of the surface's boundary down to the plane, where both its nodes are on the surface.
  // The boundary is where a cell stands beside none: the grid's rim, a hole, or the edge of scattered data.
  const walls: number[][] = [];
  if (field.fillTo !== undefined) {
    const stands = (i: number, j: number): boolean =>
      i >= 0 && j >= 0 && i < nx - 1 && j < ny - 1 && present[j * (nx - 1) + i] === 1;
    const edge = (a: number, b: number): void => {
      const [p, q] = [grid[a]!, grid[b]!];
      if (!finite(p) || !finite(q) || !kept(a) || !kept(b)) return;
      const wall = clipPolygon([p, q, [q[0], q[1], field.fillTo!], [p[0], p[1], field.fillTo!]], bounds);
      if (wall.length > 0) walls.push(wall.map(add));
    };
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx - 1; i++) if (stands(i, j) !== stands(i, j - 1)) edge(j * nx + i, j * nx + i + 1);
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx; i++) if (stands(i, j) !== stands(i - 1, j)) edge(j * nx + i, (j + 1) * nx + i);
  }

  const lines: number[][] = [];
  const lineFunction: number[] = [];
  const emit = (run: { p: Vertex3; m: number }[], k: number): void => {
    const along = run.map((r) => r.p);
    const inRegion = margins
      ? clipPolylineBy(
          along,
          run.map((r) => r.m),
        )
      : [along];
    for (const piece of inRegion)
      for (const part of cut ? clipPolyline(piece, bounds) : [piece]) {
        lines.push(part.map(add));
        lineFunction.push(k);
      }
  };
  // A point's margin is its edge's nodes' blended.
  const blend = (a: number, b: number, f: number): number => (margins ? margins[a]! * (1 - f) + margins[b]! * f : 0);
  if (explicit) {
    for (let k = 0; k < count; k++)
      for (const level of levels[k]!) {
        const faceValues: LevelFace[] = cells.map((c) => ({ ...c, values: c.ids.map((n) => values[n]![k]!) }));
        for (const run of levelRuns(faceValues, level))
          emit(
            run.map((r) => ({ p: r.p, m: blend(r.a, r.b, r.f) })),
            k,
          );
      }
  } else {
    for (const run of meshLines(field.mesh, nx, ny, at))
      emit(
        run.map((r) => ({ p: r.p, m: blend(r.a.j * nx + r.a.i, r.b.j * nx + r.b.i, r.f) })),
        0,
      );
  }
  return { points, faces, colors, lines, lineFunction, caps, walls };
}

/** The look of what stands where a surface was cut (`ClippingStyle`) and of its walls (`Filling` with `FillingStyle`). */
export interface FlatStyles {
  readonly cap?: GraphicsLook | undefined;
  readonly filling?: GraphicsLook | undefined;
}

/** A cap `ClippingStyle -> Automatic` draws: a neutral gray. */
export const CLIP_COLOR = "#aab0b8";
/** A wall `Filling` draws by default: a cool gray, seen through. */
export const FILL_COLOR = "#8fa3b8";
const FILL_OPACITY = 0.45;

/** The `Surface` polygon, `Mesh` lines, and the cap and filling walls of `parts`, as boxes of a complex. */
export function heightFieldPrimitives(
  parts: HeightFieldParts,
  surface: Record<string, OptionValue>,
  meshStyles: readonly GraphicsLook[] = [],
  flats: FlatStyles = {},
): Box[] {
  const styleOf = (run: number): Record<string, OptionValue> => {
    const look = meshStyles.length > 0 ? meshStyles[(parts.lineFunction[run] ?? 0) % meshStyles.length] : undefined;
    return {
      Thickness: look?.thickness === undefined ? 0.7 : pixels(look.thickness),
      Opacity: look?.opacity ?? MESH_LINE_OPACITY,
      ...(look?.color !== undefined && { Color: look.color }),
    };
  };
  const flat = (
    indices: number[][],
    role: string,
    look: GraphicsLook | undefined,
    color: string,
    opacity?: number,
  ): Box[] =>
    indices.length === 0
      ? []
      : [
          tag(
            polygon3d({
              Indices: indices,
              FaceForm: look?.color ?? color,
              EdgeWidth: 0,
              Role: role,
              ...((look?.opacity ?? opacity) !== undefined && { Opacity: look?.opacity ?? opacity }),
            }),
            role,
          ),
        ];
  return [
    tag(
      polygon3d({ Indices: parts.faces, FaceColors: parts.colors, EdgeWidth: 0.5, Role: "Surface", ...surface }),
      "Surface",
    ),
    ...flat(parts.walls, "Filling", flats.filling, FILL_COLOR, FILL_OPACITY),
    ...flat(parts.caps, "Cap", flats.cap, CLIP_COLOR),
    ...parts.lines.map((run, n) => tag(line3d({ Indices: run, Role: "Mesh", ...styleOf(n) }), "Mesh")),
  ];
}
