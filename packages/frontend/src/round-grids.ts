// The round `Graphics3D` primitives (`Sphere`, `Cylinder`, `Cone`, `Tube`) as grids of points, for
// `meshOfGrid` to weld and light. Each grid runs `u` along its first index and `v` along its second,
// ordered so that `∂u × ∂v` points out of the solid: the mesh's normals are then outward.

import type { Triple } from "./extent.ts";

/** A grid for `meshOfGrid`, and which of its sides close on themselves. */
export interface GridPart {
  readonly grid: Triple[][];
  readonly wrapU?: boolean;
  readonly wrapV?: boolean;
}

export const add = (a: Triple, b: Triple): Triple => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Triple, b: Triple): Triple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Triple, s: number): Triple => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Triple, b: Triple): Triple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Triple): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Triple): Triple | undefined => (norm(a) > 0 ? times(a, 1 / norm(a)) : undefined);

/** Samples round the axis of a cylinder, a cone, a tube or a sphere's equator. */
export const AROUND = 32;
/** Samples pole to pole on a sphere. */
export const POLE_TO_POLE = 16;
/** Samples round a tube, which has less to show per ring than a sphere has per row. */
const TUBE_AROUND = 24;
/** Rings on each rounded end of a tube, from its pole to its first ring. */
const END_RINGS = 6;
/** The longest a bend's miter is stretched, as a multiple of the radius: past it the join is clipped. */
const MITER_LIMIT = 3;

/** Two unit vectors across `axis`, with `e1 × e2 = axis`. */
function across(axis: Triple): [Triple, Triple] {
  const off: Triple = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = unit(cross(axis, off))!;
  return [e1, cross(axis, e1)];
}

/** `count` angles from 0 to 2π inclusive: the last lands on the first, to be welded. */
const turns = (count: number): number[] => Array.from({ length: count + 1 }, (_, k) => (2 * Math.PI * k) / count);

/** The sphere of radius `r` about `center`: `u` is the polar angle from +z, `v` the azimuth. */
export function sphereGrid(center: Triple, r: number): GridPart {
  const poles = Array.from({ length: POLE_TO_POLE + 1 }, (_, k) => (Math.PI * k) / POLE_TO_POLE);
  const grid = turns(AROUND).map((phi) =>
    poles.map((theta): Triple => [
      center[0] + r * Math.sin(theta) * Math.cos(phi),
      center[1] + r * Math.sin(theta) * Math.sin(phi),
      center[2] + r * Math.cos(theta),
    ]),
  );
  return { grid, wrapV: true };
}

/** The unit sphere's grid under `x -> center + L x`, `L` lower triangular with a positive diagonal. */
export function ellipsoidGrid(center: Triple, [l0, l1, l2]: readonly [Triple, Triple, Triple]): GridPart {
  const { grid, ...wraps } = sphereGrid([0, 0, 0], 1);
  return { ...wraps, grid: grid.map((row) => row.map((q) => add(center, [dot(l0, q), dot(l1, q), dot(l2, q)]))) };
}

/** A disk about `at`, in the plane across `axis`, facing `facing` (`+1` along the axis, `-1` against it). */
function disk(at: Triple, axis: Triple, r: number, facing: 1 | -1): GridPart {
  const [e1, e2] = across(axis);
  const point = (rho: number, phi: number): Triple =>
    add(at, add(times(e1, r * rho * Math.cos(phi)), times(e2, r * rho * Math.sin(phi))));
  // `∂φ × ∂ρ` points against the axis, so facing along it the radius is `u` and the angle `v`.
  return facing === -1
    ? { grid: [0, 1].map((rho) => turns(AROUND).map((phi) => point(rho, phi))), wrapU: true }
    : { grid: turns(AROUND).map((phi) => [0, 1].map((rho) => point(rho, phi))), wrapV: true };
}

/** The axis from `p1` to `p2`, or undefined when they are one point. */
function axisOf(p1: Triple, p2: Triple): { a: Triple; length: number } | undefined {
  const length = norm(sub(p2, p1));
  return length > 0 ? { a: times(sub(p2, p1), 1 / length), length } : undefined;
}

/** A solid cylinder of radius `r` on the axis `p1` to `p2`: its side and its two flat ends. */
export function cylinderGrids(p1: Triple, p2: Triple, r: number): GridPart[] {
  const axis = axisOf(p1, p2);
  if (axis === undefined) return [];
  const [e1, e2] = across(axis.a);
  const side = [0, 1].map((t) =>
    turns(AROUND).map((phi): Triple => {
      const along = add(p1, times(sub(p2, p1), t));
      return add(along, add(times(e1, r * Math.cos(phi)), times(e2, r * Math.sin(phi))));
    }),
  );
  return [{ grid: side, wrapU: true }, disk(p2, axis.a, r, 1), disk(p1, axis.a, r, -1)];
}

/** A solid cone with its base of radius `r` about `p1` and its apex at `p2`: its side and its flat base. */
export function coneGrids(p1: Triple, p2: Triple, r: number): GridPart[] {
  const axis = axisOf(p1, p2);
  if (axis === undefined) return [];
  const [e1, e2] = across(axis.a);
  const side = [0, 1].map((t) =>
    turns(AROUND).map((phi): Triple => {
      const along = add(p1, times(sub(p2, p1), t));
      const radius = r * (1 - t);
      return add(along, add(times(e1, radius * Math.cos(phi)), times(e2, radius * Math.sin(phi))));
    }),
  );
  return [{ grid: side, wrapU: true }, disk(p1, axis.a, r, -1)];
}

/** `v` turned about the unit axis `w` by `angle` (Rodrigues' formula). */
function turned(v: Triple, w: Triple, angle: number): Triple {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return add(add(times(v, c), times(cross(w, v), s)), times(w, dot(w, v) * (1 - c)));
}

/**
 * A tube of radius `r` along the polyline `path`, with a rounded end (half a sphere) at each end. The
 * rings are carried along the path by parallel transport, each frame turned the least that takes the
 * last tangent to the next, so the tube does not twist; at a bend a ring lies in the plane that bisects
 * it and is stretched across the bend (to `MITER_LIMIT`) so the tube keeps its width.
 */
export function tubeGrid(path: readonly Triple[], r: number): GridPart | undefined {
  const points = path.filter((p, k) => k === 0 || norm(sub(p, path[k - 1]!)) > 0);
  if (points.length < 2) return undefined;
  const legs = points.slice(1).map((p, k) => unit(sub(p, points[k]!))!);
  // A ring's tangent: the leg, or the bisector of the two legs at a bend (a reversal keeps the next leg).
  const tangents = points.map((_, k): Triple => {
    if (k === 0) return legs[0]!;
    if (k === points.length - 1) return legs[k - 1]!;
    return unit(add(legs[k - 1]!, legs[k]!)) ?? legs[k]!;
  });
  let [normal] = across(tangents[0]!);
  const frames = tangents.map((tangent, k): { n: Triple; b: Triple } => {
    if (k > 0) {
      const before = tangents[k - 1]!;
      const axis = unit(cross(before, tangent));
      if (axis !== undefined) normal = turned(normal, axis, Math.acos(Math.max(-1, Math.min(1, dot(before, tangent)))));
      // Back on the plane across the tangent, against drift.
      normal = unit(sub(normal, times(tangent, dot(normal, tangent)))) ?? normal;
    }
    return { n: normal, b: cross(tangent, normal) };
  });
  const angles = turns(TUBE_AROUND);
  const ringAt = (k: number): Triple[] => {
    const { n, b } = frames[k]!;
    const bend = k > 0 && k < points.length - 1 ? unit(sub(legs[k]!, legs[k - 1]!)) : undefined;
    const stretch = bend === undefined ? 1 : Math.min(MITER_LIMIT, 1 / Math.max(dot(legs[k - 1]!, tangents[k]!), 1e-9));
    return angles.map((phi) => {
      const offset = add(times(n, r * Math.cos(phi)), times(b, r * Math.sin(phi)));
      const mitered = bend === undefined ? offset : add(offset, times(bend, dot(offset, bend) * (stretch - 1)));
      return add(points[k]!, mitered);
    });
  };
  // A rounded end: rings of the hemisphere at polar angle ψ from the end's axis `facing`, the pole first.
  const cap = (k: number, facing: Triple): Triple[][] => {
    const { n, b } = frames[k]!;
    return Array.from({ length: END_RINGS }, (_, m) => {
      const psi = (Math.PI / 2) * (m / END_RINGS);
      return angles.map((phi) =>
        add(
          points[k]!,
          add(
            times(facing, r * Math.cos(psi)),
            add(times(n, r * Math.sin(psi) * Math.cos(phi)), times(b, r * Math.sin(psi) * Math.sin(phi))),
          ),
        ),
      );
    });
  };
  const rows = [
    ...cap(0, times(tangents[0]!, -1)),
    ...points.map((_, k) => ringAt(k)),
    ...cap(points.length - 1, tangents.at(-1)!).toReversed(),
  ];
  // `grid[j][i]`: the first index runs along `u`, the angle round the tube; the second along the path.
  return { grid: rows, wrapU: true };
}
