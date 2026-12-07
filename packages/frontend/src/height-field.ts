// A height field's faces and mesh lines, from its grid: the pieces `Plot3D` and `ListPlot3D` draw. A cell with
// a corner that has no value is a hole, a face that leaves the `PlotRange` is clipped at the box and not dropped
// whole, and a mesh line is cut where it crosses the box. The two heads differ in where a node sits and what
// color a face takes, which they pass in.

import { line3d, type Box, type OptionValue, polygon3d, tag } from "@notatio/boxes";
import { type Bounds, clipPolygon, clipPolygonBy, clipPolyline, clipPolylineBy, cuts, inside } from "./range-cut.ts";
import { meshLines, type MeshSetting } from "./mesh-lines.ts";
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
  /** `MeshStyle`: the lines' color, thickness and opacity. */
  readonly meshStyle?: GraphicsLook | undefined;
}

/** The vertices, faces and lines of a height field, ready to join a complex. */
export interface HeightFieldParts {
  readonly points: OptionValue[];
  /** The faces as indices into `points`: a quad, or more or fewer corners where one was cut. */
  readonly faces: number[][];
  readonly colors: string[];
  /** The mesh lines as indices into `points`. */
  readonly lines: number[][];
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

  const faces: number[][] = [];
  const colors: string[] = [];
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const corners = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i];
      if (corners.some((n) => !finite(grid[n]!))) continue;
      if (corners.every((n) => node[n]! >= 0)) {
        faces.push(corners.map((n) => node[n]!));
      } else {
        const ring = corners.map((n) => grid[n]!);
        const piece = clipPolygon(
          margins
            ? clipPolygonBy(
                ring,
                corners.map((n) => margins[n]!),
              )
            : ring,
          bounds,
        );
        if (piece.length === 0) continue;
        faces.push(piece.map(add));
      }
      colors.push(field.faceColor(i, j));
    }

  const lines: number[][] = [];
  for (const run of meshLines(field.mesh, nx, ny, at)) {
    const along = run.map((r) => r.p);
    // A point's margin is its edge's nodes' blended.
    const m = (r: (typeof run)[number], key: "a" | "b"): number => margins![r[key].j * nx + r[key].i]!;
    const inRegion = margins
      ? clipPolylineBy(
          along,
          run.map((r) => m(r, "a") * (1 - r.f) + m(r, "b") * r.f),
        )
      : [along];
    for (const piece of inRegion)
      for (const part of cut ? clipPolyline(piece, bounds) : [piece]) lines.push(part.map(add));
  }
  return { points, faces, colors, lines };
}

/** The `Surface` polygon and `Mesh` lines of `parts`, as boxes of a complex. */
export function heightFieldPrimitives(
  parts: HeightFieldParts,
  surface: Record<string, OptionValue>,
  meshStyle?: GraphicsLook,
): Box[] {
  const style: Record<string, OptionValue> = {
    Thickness: meshStyle?.thickness === undefined ? 0.7 : pixels(meshStyle.thickness),
    Opacity: meshStyle?.opacity ?? MESH_LINE_OPACITY,
    ...(meshStyle?.color !== undefined && { Color: meshStyle.color }),
  };
  return [
    tag(
      polygon3d({ Indices: parts.faces, FaceColors: parts.colors, EdgeWidth: 0.5, Role: "Surface", ...surface }),
      "Surface",
    ),
    ...parts.lines.map((run) => tag(line3d({ Indices: run, Role: "Mesh", ...style }), "Mesh")),
  ];
}
