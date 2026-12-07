// The lines of constant parameter a surface draws (`Mesh`): which grid lines, and the points along each,
// interpolated along the faces where a line falls between two grid rows. One place for every head that
// has a grid (`Plot3D`, `ListPlot3D`, the parametric heads), so they draw alike.

import type { Vertex3 } from "./mesh.ts";

/**
 * `Mesh`: `n` lines each way strictly inside the domain, `(nu, nv)` a count for each way, `All` every grid
 * line of the sample, `Full` every grid line of a list head's data, `None` no lines. `Automatic` is
 * `DEFAULT_MESH`.
 */
export type MeshSetting = "Automatic" | "None" | "All" | "Full" | number | readonly [number, number];

/** What `Mesh -> Automatic` draws, each way. */
export const DEFAULT_MESH = 15;

/** The `Mesh` setting a settings string says (`15`, `5,8`, `All`), `Automatic` for none. */
export function meshSettingOf(text: string | undefined): MeshSetting {
  const t = (text ?? "").trim();
  if (t === "None" || t === "All" || t === "Full") return t;
  const counts = t.split(",").map((s) => Number(s.trim()));
  if (counts.length === 2 && counts.every((n) => Number.isFinite(n) && n >= 0))
    return [Math.floor(counts[0]!), Math.floor(counts[1]!)];
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : "Automatic";
}

/** The counts of lines along each parameter that `setting` asks for, `All` and `Full` being every grid line. */
function countsOf(setting: MeshSetting, nu: number, nv: number): readonly [number, number] {
  if (setting === "None") return [0, 0];
  if (setting === "All" || setting === "Full") return [nu, nv];
  if (setting === "Automatic") return [DEFAULT_MESH, DEFAULT_MESH];
  return typeof setting === "number" ? [setting, setting] : setting;
}

/** The fractional grid indices of the lines `setting` asks for along an axis of `count` nodes. */
export function linesAlong(setting: MeshSetting, count: number, axis: "u" | "v", other: number): number[] {
  if (setting === "None") return [];
  if (setting === "All" || setting === "Full") return Array.from({ length: count }, (_, k) => k);
  const n = countsOf(setting, axis === "u" ? count : other, axis === "u" ? other : count)[axis === "u" ? 0 : 1];
  return Array.from({ length: Math.max(0, Math.floor(n)) }, (_, k) => ((k + 1) / (n + 1)) * (count - 1));
}

/** A grid node, column `i` and row `j`. */
export interface Node {
  readonly i: number;
  readonly j: number;
}

/** A point of a mesh line: on the edge between nodes `a` and `b`, at `f` of the way from `a`. */
export interface LinePoint {
  readonly p: Vertex3;
  readonly a: Node;
  readonly b: Node;
  readonly f: number;
}

const lerp = (a: Vertex3, b: Vertex3, f: number): Vertex3 => [
  a[0] + (b[0] - a[0]) * f,
  a[1] + (b[1] - a[1]) * f,
  a[2] + (b[2] - a[2]) * f,
];

const finite = (p: Vertex3): boolean => p.every(Number.isFinite);

/**
 * The mesh lines of an `nu` by `nv` grid whose node `(i, j)` is `at(i, j)`, as runs of points: a run
 * is consecutive nodes along a line with a value, and a node with none ends it. A line between grid
 * lines is interpolated along the faces, not snapped to the nearest row.
 */
export function meshLines(
  setting: MeshSetting,
  nu: number,
  nv: number,
  at: (i: number, j: number) => Vertex3,
): LinePoint[][] {
  const runs: LinePoint[][] = [];
  const along = (position: number, count: number, axis: "u" | "v"): void => {
    const first = Math.min(Math.floor(position), count - 2);
    const f = count < 2 ? 0 : position - first;
    const length = axis === "u" ? nv : nu;
    let run: LinePoint[] = [];
    const flush = (): void => {
      if (run.length >= 2) runs.push(run);
      run = [];
    };
    for (let k = 0; k < length; k++) {
      // `u` lines hold a column between `first` and `first + 1` and run down the rows; `v` lines hold a row and run along.
      const a: Node = axis === "u" ? { i: Math.max(first, 0), j: k } : { i: k, j: Math.max(first, 0) };
      const b: Node = axis === "u" ? { i: a.i + (count < 2 ? 0 : 1), j: k } : { i: k, j: a.j + (count < 2 ? 0 : 1) };
      const [pa, pb] = [at(a.i, a.j), at(b.i, b.j)];
      if (!finite(pa) || !finite(pb)) {
        flush();
        continue;
      }
      run.push({ p: lerp(pa, pb, f), a, b, f });
    }
    flush();
  };
  for (const position of linesAlong(setting, nu, "u", nv)) along(position, nu, "u");
  for (const position of linesAlong(setting, nv, "v", nu)) along(position, nv, "v");
  return runs;
}
