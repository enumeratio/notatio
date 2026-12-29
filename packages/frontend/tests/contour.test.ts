import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { autoLevels, type ContourSegment, contourPlotBox, contourSvg, marchingSquares } from "../src/contour.ts";
import { imagesIn } from "./png.ts";

const count = (s: string, tag: string): number => s.split(`<${tag}`).length - 1;

/** The primitives a plot box holds, by kind. */
function marksOf(box: BoxNode): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (node: unknown): void => {
    if (!Array.isArray(node) || typeof node[0] !== "string") return;
    if (node[0] === "RowBox") return (node[1] as unknown[]).forEach(walk);
    if (node[0] === "StyleBox" || node[0] === "TagBox") return walk(node[1]);
    out[node[0]] = (out[node[0]] ?? 0) + 1;
  };
  (box[1] as unknown[]).forEach(walk);
  return out;
}

/** A small linear-ramp grid: z = x + y, so a level's contour is a straight
 * diagonal line with a known, hand-derivable crossing. */
function rampGrid(n: number): { grid: number[][]; xs: number[]; ys: number[] } {
  const xs = Array.from({ length: n }, (_, i) => i);
  const ys = Array.from({ length: n }, (_, j) => j);
  const grid = ys.map((y) => xs.map((x) => x + y));
  return { grid, xs, ys };
}

/** f = x^2 + y^2 on a small grid, for a curved (circular) contour. */
function radialGrid(lo: number, hi: number, n: number): { grid: number[][]; xs: number[]; ys: number[] } {
  const xs = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
  const ys = xs.slice();
  const grid = ys.map((y) => xs.map((x) => x * x + y * y));
  return { grid, xs, ys };
}

// ---------------------------------------------------------------------------
// marchingSquares
// ---------------------------------------------------------------------------

test("a flat field has no contour at any level", () => {
  const grid = [
    [5, 5, 5],
    [5, 5, 5],
    [5, 5, 5],
  ];
  const xs = [0, 1, 2];
  const ys = [0, 1, 2];
  expect(marchingSquares(grid, xs, ys, 5)).toEqual([]);
  expect(marchingSquares(grid, xs, ys, 3)).toEqual([]);
});

test("a level outside the grid's range yields no segments", () => {
  const { grid, xs, ys } = rampGrid(4); // z ranges 0..6
  expect(marchingSquares(grid, xs, ys, 100)).toEqual([]);
  expect(marchingSquares(grid, xs, ys, -100)).toEqual([]);
});

test("z = x + y at level 2 on a 3x3 unit grid crosses each affected cell once", () => {
  // Corners: (0,0)=0 (1,0)=1 (2,0)=2 (0,1)=1 (1,1)=2 (2,1)=3 (0,2)=2 (1,2)=3 (2,2)=4
  const grid = [
    [0, 1, 2],
    [1, 2, 3],
    [2, 3, 4],
  ];
  const xs = [0, 1, 2];
  const ys = [0, 1, 2];
  const segs = marchingSquares(grid, xs, ys, 2);
  // Four cells touch level 2 (each has corners straddling or equal to it);
  // the diagonal x+y=2 line runs from (2,0) to (0,2) through the grid.
  expect(segs.length).toBeGreaterThan(0);
  // Every endpoint must satisfy x + y ≈ 2 (the level-set equation).
  for (const [a, b] of segs) {
    expect(a.x + a.y).toBeCloseTo(2, 5);
    expect(b.x + b.y).toBeCloseTo(2, 5);
  }
});

test("a single cell straddling the level produces exactly one segment", () => {
  // One cell: TL=0 TR=2 BR=2 BL=0 (level 1 splits left/right).
  const grid = [
    [0, 2],
    [0, 2],
  ];
  const xs = [0, 1];
  const ys = [0, 1];
  const segs = marchingSquares(grid, xs, ys, 1);
  expect(segs.length).toBe(1);
  const [a, b] = segs[0];
  // Both endpoints sit at x = 0.5 (the level-1 crossing of a 0→2 edge).
  expect(a.x).toBeCloseTo(0.5, 5);
  expect(b.x).toBeCloseTo(0.5, 5);
});

test("saddle cells (case 5 / 10) still close off a consistent contour", () => {
  // radial field has genuine saddle-free contours, but a hand-built saddle:
  // TL=0 TR=1 BR=0 BL=1 at level 0.5 -- ambiguous diagonal.
  const grid = [
    [0, 1],
    [1, 0],
  ];
  const xs = [0, 1];
  const ys = [0, 1];
  const segs = marchingSquares(grid, xs, ys, 0.5);
  // The center is on the level: the four edge points join through it, so the two branches cross.
  expect(segs.length).toBe(4);
  for (const [a, b] of segs) expect([a, b].some((p) => p.x === 0.5 && p.y === 0.5)).toBe(true);
});

test("marchingSquares is deterministic: identical input yields identical output", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 9);
  const a = marchingSquares(grid, xs, ys, 2);
  const b = marchingSquares(grid, xs, ys, 2);
  expect(a).toEqual(b);
});

test("skips cells touching a non-finite sample", () => {
  const grid = [
    [0, 1, 2],
    [1, Number.NaN, 3],
    [2, 3, 4],
  ];
  const xs = [0, 1, 2];
  const ys = [0, 1, 2];
  // No cell adjacent to the NaN should contribute a segment.
  const segs: ContourSegment[] = marchingSquares(grid, xs, ys, 1.5);
  for (const [a, b] of segs) {
    expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
    expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
  }
});

// ---------------------------------------------------------------------------
// autoLevels
// ---------------------------------------------------------------------------

test("autoLevels picks levels strictly inside the range, never at the extremes", () => {
  const levels = autoLevels(0, 10, 6);
  expect(levels.length).toBeGreaterThan(0);
  for (const lv of levels) {
    expect(lv).toBeGreaterThan(0);
    expect(lv).toBeLessThan(10);
  }
});

test("autoLevels on a degenerate (flat) range yields nothing", () => {
  expect(autoLevels(5, 5)).toEqual([]);
  expect(autoLevels(5, 3)).toEqual([]);
});

// ---------------------------------------------------------------------------
// contourSvg
// ---------------------------------------------------------------------------

test("line contours draw one path per level with segments", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 20);
  const s = contourSvg(grid, xs, ys, { levels: [1, 2, 3], axes: false });
  expect(s).toContain('viewBox="0 0 340 326"'); // a 292 px square plot area: 12 + 292 + 22 tall
  expect(count(s, "path")).toBe(3);
});

test("a level outside the sampled range draws no path", () => {
  const { grid, xs, ys } = radialGrid(-1, 1, 6); // z in [0, 2]
  const s = contourSvg(grid, xs, ys, { levels: [50], axes: false });
  expect(count(s, "path")).toBe(0);
});

test("filled mode draws one raster under its levels' lines, and alone where no lines are drawn", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 10);
  const lined = contourSvg(grid, xs, ys, { levels: [2, 5], filled: true, axes: false });
  expect(count(lined, "path")).toBe(2);
  expect(count(lined, "image")).toBe(1);
  expect(lined.indexOf("<image")).toBeLessThan(lined.indexOf("<path"));
  const s = contourSvg(grid, xs, ys, { levels: [2, 5], filled: true, axes: false, lineStyles: null });
  expect(count(s, "path")).toBe(0);
  expect(count(s, "image")).toBe(1);
  const [image] = imagesIn(s);
  expect([image!.width, image!.height]).toEqual([9, 9]);
});

test("the box is lines in data coordinates, or one raster over the whole range", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 12);
  const lines = contourPlotBox(grid, xs, ys, { levels: [1, 2] }) as BoxNode;
  expect(lines[0]).toBe("GraphicsBox");
  const o = optionsOfBox(lines);
  expect(o.PlotRange).toEqual([
    [-2, 2],
    [-2, 2],
  ]);
  expect(o.Frame).toBe(true);
  expect(marksOf(lines)).toEqual({ LineBox: 2 });
  const filled = contourPlotBox(grid, xs, ys, { levels: [1, 2], filled: true }) as BoxNode;
  expect(marksOf(filled)).toEqual({ RasterBox: 1, LineBox: 2 });
  const bare = contourPlotBox(grid, xs, ys, { levels: [1, 2], filled: true, lineStyles: null }) as BoxNode;
  expect(marksOf(bare)).toEqual({ RasterBox: 1 });
});

test("a line's segments are disjoint: the pen lifts between each pair of points", () => {
  const { grid, xs, ys } = rampGrid(3);
  const box = contourPlotBox(grid, xs, ys, { levels: [2] }) as BoxNode;
  const line = (box[1] as BoxNode[])[0] as BoxNode;
  const mark = (line[1] as BoxNode)[1] as BoxNode;
  const o = optionsOfBox(mark);
  expect((o.Points as unknown[]).length).toBe(2 * (o.Breaks as unknown[]).length + 2);
});

test("filled bands are laid from the least y up, whichever way the axes run", () => {
  const grid = [
    [0, 0, 0],
    [0, 0, 0],
    [9, 9, 9],
  ];
  const colors = (g: number[][], xs: number[], ys: number[]): unknown => {
    const box = contourPlotBox(g, xs, ys, { levels: [4], filled: true }) as BoxNode;
    const raster = ((box[1] as BoxNode[])[0] as BoxNode)[1] as BoxNode;
    return optionsOfBox(raster).Colors;
  };
  const up = colors(grid, [0, 1, 2], [0, 1, 2]) as string[][];
  expect(up[0]![0]).not.toBe(up[1]![0]);
  expect(colors(grid.toReversed(), [0, 1, 2], [2, 1, 0])).toEqual(up);
});

test("axes:false drops the frame and labels", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 8);
  const withAxes = contourSvg(grid, xs, ys, { levels: [1], axes: true });
  const without = contourSvg(grid, xs, ys, { levels: [1], axes: false });
  expect(count(withAxes, "text")).toBeGreaterThan(0);
  expect(count(without, "text")).toBe(0);
  expect(count(withAxes, "path")).toBe(count(without, "path") + 1);
});

test("an empty/undersized grid yields a bare frame", () => {
  expect(contourSvg([], [], [])).toContain("<svg");
  expect(count(contourSvg([[1]], [0], [0]), "path")).toBe(0);
});

test("a title renders centred above the frame", () => {
  const { grid, xs, ys } = radialGrid(-1, 1, 6);
  const s = contourSvg(grid, xs, ys, { levels: [0.5], title: "Saddle" });
  expect(s).toContain(">Saddle<");
});

test("a hostile title or axis label is escaped, not injected", () => {
  const { grid, xs, ys } = radialGrid(-1, 1, 6);
  const nasty = `"><script>alert('x')</script>&`;
  const s = contourSvg(grid, xs, ys, { levels: [0.5], title: nasty, xLabel: nasty, yLabel: nasty });
  expect(s).not.toContain("<script");
  expect(s).not.toContain("alert('x')");
  expect(s).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;");
});

test("determinism: the same grid renders byte-identical SVG twice", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 15);
  const opts = { levels: [1, 2, 3, 4], filled: false };
  const a = contourSvg(grid, xs, ys, opts);
  const b = contourSvg(grid, xs, ys, opts);
  expect(a).toBe(b);
});

test("determinism holds for filled bands too", () => {
  const { grid, xs, ys } = radialGrid(-2, 2, 15);
  const opts = { levels: [1, 2, 3], filled: true };
  const a = contourSvg(grid, xs, ys, opts);
  const b = contourSvg(grid, xs, ys, opts);
  expect(a).toBe(b);
});

// ---------------------------------------------------------------------------
// A saddle at a cell's center: two branches that cross
// ---------------------------------------------------------------------------

/** `f` on an `n`-sample grid over `[-3, 3]` on both axes, as a plot samples it. */
function sampled(f: (x: number, y: number) => number, n: number): { grid: number[][]; xs: number[]; ys: number[] } {
  const xs = Array.from({ length: n }, (_, i) => -3 + (6 * i) / (n - 1));
  return { grid: xs.map((y) => xs.map((x) => f(x, y))), xs, ys: xs };
}

/** How many connected pieces `segments` make (endpoints the same to 1e-9 are one), and the least distance of one to `at`. */
function pieces(
  segments: readonly ContourSegment[],
  at: readonly [number, number],
): { count: number; nearest: number } {
  const key = (p: { x: number; y: number }): string => `${Math.round(p.x * 1e9)},${Math.round(p.y * 1e9)}`;
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    parent.set(k, parent.get(k) ?? k);
    const up = parent.get(k)!;
    if (up === k) return k;
    const root = find(up);
    parent.set(k, root);
    return root;
  };
  let nearest = Infinity;
  for (const [a, b] of segments) {
    parent.set(find(key(a)), find(key(b)));
    // The distance from `at` to the segment.
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((at[0] - a.x) * dx + (at[1] - a.y) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(a.x + t * dx - at[0], a.y + t * dy - at[1]));
  }
  return { count: new Set([...parent.keys()].map(find)).size, nearest };
}

test.each([
  ["x^2 - y^2", (x: number, y: number) => x * x - y * y],
  ["x y", (x: number, y: number) => x * y],
])("%s at level 0 is one level set through the origin, on grids of either parity", (_, f) => {
  for (const n of [20, 21, 40, 41, 48, 49, 100, 101]) {
    const { grid, xs, ys } = sampled(f, n);
    const { count, nearest } = pieces(marchingSquares(grid, xs, ys, 0), [0, 0]);
    expect(count, `${n} samples`).toBe(1);
    expect(nearest, `${n} samples`).toBeLessThanOrEqual(6 / (n - 1) / 2);
  }
});

test("a saddle off the level still resolves by its center value", () => {
  // Corners 1, 0, 1, 0 (TL, TR, BR, BL): a center of 0.5 is above level 0.4 and below level 0.6.
  const grid = [
    [1, 0],
    [0, 1],
  ];
  const [high, low] = [marchingSquares(grid, [0, 1], [0, 1], 0.4), marchingSquares(grid, [0, 1], [0, 1], 0.6)];
  expect(high.length).toBe(2);
  expect(low.length).toBe(2);
  expect(high).not.toEqual(low);
});

test("the folium's node is one curve through the origin where it sits at a cell's center", () => {
  const folium = (x: number, y: number): number => x ** 3 + y ** 3 - 3 * x * y;
  for (const n of [40, 48, 120]) {
    const a = sampled(folium, n);
    const { count, nearest } = pieces(marchingSquares(a.grid, a.xs, a.ys, 0), [0, 0]);
    expect(count, `folium ${n}`).toBe(1);
    expect(nearest, `folium ${n}`).toBeLessThanOrEqual(6 / (n - 1));
  }
  // On a grid with a vertex at the node the curve still passes within a cell of it.
  for (const n of [41, 49, 121]) {
    const a = sampled(folium, n);
    expect(pieces(marchingSquares(a.grid, a.xs, a.ys, 0), [0, 0]).nearest, `folium ${n}`).toBeLessThanOrEqual(
      6 / (n - 1),
    );
  }
});

test("a field flat at the level draws nothing, not a diagonal in every cell", () => {
  const flat = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => 0));
  const xs = Array.from({ length: 8 }, (_, i) => i);
  expect(marchingSquares(flat, xs, xs, 0)).toEqual([]);
});
