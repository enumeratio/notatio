// `Graphics3D`'s primitives read from MathJSON: what each is in space, how directives scope, and
// the box they lower to.

import { optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { graphics3dPrimitivesBox, primitives3dOf, primitivesBoxOfSettings } from "../src/graphics-3d-primitives.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { meshOfGrid } from "../src/mesh.ts";

const p = (x: number, y: number, z: number): unknown => ["List", x, y, z];
const kinds = (node: unknown): string[] => primitives3dOf(node).primitives.map((q) => q.kind);
const heads = (box: unknown): string[] => ((box as unknown[])[1] as unknown[][]).map((item) => String(item[0]));

test("a cuboid is six faces, and the unit cube when it names no corner", () => {
  const { primitives } = primitives3dOf(["Cuboid"]);
  expect(primitives.map((q) => q.kind)).toEqual(Array.from({ length: 6 }, () => "polygon"));
  const corners = primitives.flatMap((q) => (q.kind === "polygon" ? q.points : []));
  expect(Math.min(...corners.flat())).toBe(0);
  expect(Math.max(...corners.flat())).toBe(1);
  expect(kinds(["Cuboid", p(0, 0, 0), p(2, 1, 1)])).toHaveLength(6);
});

test("each solid has the faces of its shape, and every face is closed by its own vertices", () => {
  const four = ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0), p(0, 0, 1)];
  expect(kinds(["Tetrahedron", four])).toHaveLength(4);
  expect(kinds(["Pyramid", ["List", p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0), p(0.5, 0.5, 1)]])).toHaveLength(5);
  expect(
    kinds(["Prism", ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0), p(0, 0, 1), p(1, 0, 1), p(0, 1, 1)]]),
  ).toHaveLength(5);
  // A solid given too few points is not guessed at.
  expect(kinds(["Tetrahedron", ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0)]])).toEqual([]);
});

test("a closed solid's faces use each edge twice", () => {
  for (const solid of [
    ["Cuboid"],
    ["Tetrahedron", ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0), p(0, 0, 1)]],
    ["Prism", ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0), p(0, 0, 1), p(1, 0, 1), p(0, 1, 1)]],
    ["Pyramid", ["List", p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0), p(0.5, 0.5, 1)]],
  ]) {
    const edges = new Map<string, number>();
    for (const face of primitives3dOf(solid).primitives)
      if (face.kind === "polygon")
        face.points.forEach((a, i) => {
          const b = face.points[(i + 1) % face.points.length]!;
          const key = [a.join(","), b.join(",")].toSorted().join("|");
          edges.set(key, (edges.get(key) ?? 0) + 1);
        });
    expect([...new Set(edges.values())], String(solid[0])).toEqual([2]);
  }
});

test("a directive holds for what follows it in its list, and not past the list", () => {
  const { primitives } = primitives3dOf([
    "List",
    ["List", "Red", ["Point", p(0, 0, 0)]],
    ["Point", p(1, 1, 1)],
    "Blue",
    ["Point", p(2, 2, 2)],
  ]);
  const colors = primitives.map((q) => q.look?.color);
  expect(colors[0]).toBeTypeOf("string");
  expect(colors[1]).toBeUndefined();
  expect(colors[2]).toBeTypeOf("string");
  expect(colors[0]).not.toBe(colors[2]);
});

test("a GraphicsComplex's primitives name its points by number", () => {
  const complex = [
    "GraphicsComplex",
    ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0), p(0, 0, 1)],
    ["List", ["Polygon", ["List", ["List", 1, 2, 3], ["List", 1, 2, 4]]], ["Line", ["List", 3, 4]]],
  ];
  const { primitives } = primitives3dOf(complex);
  expect(primitives.map((q) => q.kind)).toEqual(["polygon", "polygon", "line"]);
  expect(primitives[1]).toMatchObject({
    points: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
  });
  expect(primitives[2]).toMatchObject({
    points: [
      [0, 1, 0],
      [0, 0, 1],
    ],
  });
});

test("the transforms move points: a shift, a quarter turn about z, a scale about a center", () => {
  const point = (node: unknown): readonly number[] => {
    const [q] = primitives3dOf(node).primitives;
    return q!.kind === "point" ? q!.points[0]! : [];
  };
  expect(point(["Translate", ["Point", p(1, 0, 0)], p(0, 2, 3)])).toEqual([1, 2, 3]);
  const turned = point(["Rotate", ["Point", p(1, 0, 0)], ["Divide", "Pi", 2], p(0, 0, 1)]);
  expect(turned[0]).toBeCloseTo(0);
  expect(turned[1]).toBeCloseTo(1);
  expect(point(["Scale", ["Point", p(2, 2, 2)], 2, p(1, 1, 1)])).toEqual([3, 3, 3]);
  expect(
    point(["GeometricTransformation", ["Point", p(1, 2, 3)], ["List", p(0, 1, 0), p(1, 0, 0), p(0, 0, 1)]]),
  ).toEqual([2, 1, 3]);
});

test("an arrow is its shaft and a head that ends at its last point", () => {
  const { primitives } = primitives3dOf(["Arrow", ["List", p(0, 0, 0), p(1, 0, 0)]]);
  expect(primitives.map((q) => q.kind)).toEqual(["line", "polygon", "polygon", "polygon", "polygon", "polygon"]);
  const sides = primitives.slice(1, 5).map((q) => (q.kind === "polygon" ? q.points.at(-1) : undefined));
  expect(sides).toEqual([
    [1, 0, 0],
    [1, 0, 0],
    [1, 0, 0],
    [1, 0, 0],
  ]);
});

test("a head that is not read is named once, and what is read beside it is drawn", () => {
  const read = primitives3dOf(["List", ["Disk"], ["Cuboid"], ["Disk", p(1, 1, 1)]]);
  expect(read.unread).toEqual(["Disk"]);
  expect(read.primitives).toHaveLength(6);
  const box = graphics3dPrimitivesBox(["List", ["Disk"], ["Cuboid"]]);
  expect((optionsOfBox(box as never).Notes as string[])[0]).toContain("Disk");
});

test("the box holds its primitives in a cube, so a shape keeps its proportions", () => {
  const box = graphics3dPrimitivesBox(["Cuboid", p(0, 0, 0), p(4, 1, 1)]);
  const range = optionsOfBox(box as never).PlotRange as number[][];
  expect(range.map(([lo, hi]) => hi! - lo!)).toEqual([4, 4, 4]);
  expect(heads(box)).toEqual(Array.from({ length: 6 }, () => "Polygon3DBox"));
});

test("the lowering bakes no shade: every face of a solid holds its style color; FaceForm(None) leaves the outline", () => {
  const box = graphics3dPrimitivesBox(["Cuboid"]) as unknown as unknown[];
  const fills = new Set((box[1] as unknown[]).map((item) => optionsOfBox(item as never).FaceForm));
  expect(fills.size).toBe(1);
  expect([...fills][0]).not.toContain("color-mix");
  const wire = graphics3dPrimitivesBox(["List", ["FaceForm"], ["Cuboid"]]) as unknown as unknown[];
  expect((wire[1] as unknown[]).every((item) => optionsOfBox(item as never).Wireframe === true)).toBe(true);
});

test("the settings choose: primitives as written, Boxed -> False without the frame, a lone Line left to the curve", () => {
  const written = JSON.stringify(["List", ["Cuboid"], ["Point", p(2, 2, 2)]]);
  const box = primitivesBoxOfSettings({ primitives: written });
  expect(heads(box)).toContain("Point3DBox");
  expect(optionsOfBox(box as never).Axes).toBe(true);
  expect(optionsOfBox(primitivesBoxOfSettings({ primitives: written, boxed: "false" }) as never).Axes).toBe(false);
  expect(primitivesBoxOfSettings({ value: "[[0,0,0],[1,1,1]]" })).toBeUndefined();
});

test("the painter draws the box: a polygon per face, and the text", () => {
  const svg = graphics3dSvg(graphics3dPrimitivesBox(["List", ["Cuboid"], ["Text", "'corner'", p(1, 1, 1)]]) as never);
  expect(svg.match(/<polygon/g)?.length).toBeGreaterThanOrEqual(6);
  expect(svg).toContain("corner");
});

test("what is not drawn is said under the figure, which keeps its size", () => {
  const plain = graphics3dPrimitivesBox(["Cuboid"]);
  const noted = graphics3dPrimitivesBox(["List", ["Disk"], ["Cuboid"]]);
  const [w, h] = optionsOfBox(plain as never).ImageSize as number[];
  const [nw, nh] = optionsOfBox(noted as never).ImageSize as number[];
  expect(nw).toBe(w);
  expect(nh).toBeGreaterThan(h!);
  const svg = graphics3dSvg(noted as never);
  expect(svg).toContain("Disk is not drawn");
  // The cube is drawn where it is without the note: the same polygons, in a taller frame.
  const polygons = (text: string): string[] => text.match(/<polygon points="[^"]*"/g) ?? [];
  expect(polygons(svg)).toEqual(polygons(graphics3dSvg(plain as never)));
  expect(graphics3dSvg(plain as never)).not.toContain("not drawn");
});

/** Every grid point of the meshes read from `node`, and the welded mesh's vertex and face counts. */
function meshesOf(node: unknown) {
  return primitives3dOf(node).primitives.flatMap((q) => {
    if (q.kind !== "mesh") return [];
    const mesh = meshOfGrid(q.grid, { wrapU: q.wrapU === true, wrapV: q.wrapV === true });
    const extent = [0, 1, 2].map((k) => {
      const values = mesh.vertices.map((v) => v[k]!);
      return [Math.min(...values), Math.max(...values)];
    });
    return [{ mesh, extent }];
  });
}

test("a ball is the sphere's mesh, one at each centre", () => {
  const balls = meshesOf(["Ball", ["List", p(0, 0, 0), p(5, 0, 0)], 2]);
  expect(balls).toHaveLength(2);
  // 32 round by 15 rings of vertices and the two poles; 32 by 16 cells.
  expect(balls[0]!.mesh.vertices).toHaveLength(32 * 15 + 2);
  expect(balls[0]!.mesh.faces).toHaveLength(32 * 16);
  expect(balls[1]!.extent).toEqual([
    [expect.closeTo(3), expect.closeTo(7)],
    [expect.closeTo(-2), expect.closeTo(2)],
    [expect.closeTo(-2), expect.closeTo(2)],
  ]);
});

test("an ellipsoid reaches its semi-axes, or a weight matrix's square roots of the diagonal", () => {
  const [axes] = meshesOf(["Ellipsoid", p(1, 0, 0), p(3, 2, 1)]);
  expect(axes!.mesh.faces).toHaveLength(32 * 16);
  expect(axes!.extent).toEqual([
    [expect.closeTo(-2), expect.closeTo(4)],
    [expect.closeTo(-2), expect.closeTo(2)],
    [expect.closeTo(-1), expect.closeTo(1)],
  ]);
  // `x` reaches `√Σ₁₁ = 2`; the surface satisfies `xᵀ Σ⁻¹ x = 1`.
  const [tilted] = meshesOf(["Ellipsoid", p(0, 0, 0), ["List", p(4, 2, 0), p(2, 3, 0), p(0, 0, 1)]]);
  expect(tilted!.extent[0]).toEqual([expect.closeTo(-2), expect.closeTo(2)]);
  for (const [x, y, z] of tilted!.mesh.vertices) expect((3 * x * x - 4 * x * y + 4 * y * y) / 8 + z * z).toBeCloseTo(1);
  expect(meshesOf(["Ellipsoid", p(0, 0, 0), p(1, 0, 1)])).toEqual([]);
  expect(meshesOf(["Ellipsoid", p(0, 0, 0), ["List", p(1, 2, 0), p(2, 1, 0), p(0, 0, 1)]])).toEqual([]);
});

test("a polyhedron is its faces, their points numbered from 1", () => {
  const points = ["List", p(0, 0, 0), p(1, 0, 0), p(0, 1, 0), p(0, 0, 1)];
  const faces = (...rings: number[][]): unknown => ["List", ...rings.map((r) => ["List", ...r])];
  const all = faces([1, 3, 2], [1, 2, 4], [2, 3, 4], [3, 1, 4]);
  const { primitives } = primitives3dOf(["Polyhedron", points, all]);
  expect(primitives.map((q) => q.kind)).toEqual(["polygon", "polygon", "polygon", "polygon"]);
  expect(primitives[0]).toMatchObject({
    points: [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ],
  });
  expect(kinds(["Polyhedron", points, faces([1, 2, 3], [1, 2, 5])])).toEqual([]);
  expect(kinds(["GraphicsComplex", points, ["Polyhedron", ["List", 1, 2, 3, 4], all]])).toHaveLength(4);
});
