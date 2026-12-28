// A triangle mesh trimmed to a region: the region's margin is positive inside (`field-margin.ts`), known at the
// mesh's vertices and taken to vary linearly along an edge, so a triangle the boundary crosses is cut where its
// margin is zero, as `range-cut.ts` cuts a surface's faces. Pure: the same mesh and margins give the same mesh.

import type { Isosurface } from "./isosurface.ts";
import type { Vertex3 } from "./mesh.ts";

/** A margin that decides a vertex: one that is not a number is outside. */
const holds = (margin: number): boolean => margin >= 0;

/**
 * `mesh` kept where `margins` (one per vertex) is not negative. A triangle with a vertex on either side is cut
 * along the line where the margin, linear over it, is zero: the two triangles that share a cut edge share the
 * point on it, so the trimmed mesh has no cracks. A point on a cut edge takes its ends' normals, mixed as its
 * position is; a triangle keeps its winding. A vertex no kept triangle names is left out.
 */
export function trimSurface(mesh: Isosurface, margins: readonly number[]): Isosurface {
  const count = mesh.vertices.length;
  const vertices: Vertex3[] = [];
  const normals: Vertex3[] = [];
  const kept = new Int32Array(count).fill(-1);
  const keep = (v: number): number => {
    if (kept[v] === -1) {
      kept[v] = vertices.push(mesh.vertices[v]!) - 1;
      normals.push(mesh.normals[v]!);
    }
    return kept[v]!;
  };
  const cuts = new Map<number, number>();
  // The point between an inside vertex and an outside one where the margin is zero. A margin of zero is at the
  // inside vertex itself: a second vertex there would close triangles to no area.
  const cut = (inside: number, outside: number): number => {
    const [mi, mo] = [margins[inside]!, margins[outside]!];
    const f = mi / (mi - (Number.isNaN(mo) ? -1 : mo));
    if (!(f > 0)) return keep(inside);
    const key = Math.min(inside, outside) * count + Math.max(inside, outside);
    const known = cuts.get(key);
    if (known !== undefined) return known;
    const mix = (a: Vertex3, b: Vertex3): Vertex3 => [
      a[0] + (b[0] - a[0]) * f,
      a[1] + (b[1] - a[1]) * f,
      a[2] + (b[2] - a[2]) * f,
    ];
    const normal = mix(mesh.normals[inside]!, mesh.normals[outside]!);
    const length = Math.hypot(normal[0], normal[1], normal[2]);
    normals.push(length > 0 ? [normal[0] / length, normal[1] / length, normal[2] / length] : mesh.normals[inside]!);
    const made = vertices.push(mix(mesh.vertices[inside]!, mesh.vertices[outside]!)) - 1;
    cuts.set(key, made);
    return made;
  };

  const triangles: [number, number, number][] = [];
  for (const triangle of mesh.triangles) {
    const inside = triangle.map((v) => holds(margins[v]!));
    if (inside.every((held) => !held)) continue;
    // What is kept of the triangle, in its order: three corners, or four when one corner is cut off.
    const ring: number[] = [];
    triangle.forEach((v, n) => {
      const next = (n + 1) % 3;
      if (inside[n]) ring.push(keep(v));
      if (inside[n] !== inside[next]) ring.push(inside[n] ? cut(v, triangle[next]!) : cut(triangle[next]!, v));
    });
    const distinct = ring.filter((v, n) => v !== ring[(n + ring.length - 1) % ring.length]);
    for (let n = 1; n + 1 < distinct.length; n++) triangles.push([distinct[0]!, distinct[n]!, distinct[n + 1]!]);
  }
  // A vertex whose every triangle closed to nothing (a margin of zero at a lone corner) is left out.
  const placed = new Int32Array(vertices.length).fill(-1);
  const used: Vertex3[] = [];
  const usedNormals: Vertex3[] = [];
  const place = (v: number): number => {
    if (placed[v] === -1) {
      placed[v] = used.push(vertices[v]!) - 1;
      usedNormals.push(normals[v]!);
    }
    return placed[v]!;
  };
  return {
    triangles: triangles.map(([a, b, c]) => [place(a), place(b), place(c)] as const),
    vertices: used,
    normals: usedNormals,
  };
}
