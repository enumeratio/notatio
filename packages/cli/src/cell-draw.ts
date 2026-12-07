// The terminal's drawer of a `GraphicsBox` (https://github.com/enumeratio/notatio/wiki/Boxes):
// the boxes of a figure on a grid of character cells, with no layer code. Curves and points go
// on braille cells (2 × 4 dots each, as `textPlot` does) with a point as `●`; a figure of
// rectangles (a Young diagram) is ruled with box-drawing characters instead. Pure: boxes in,
// text out. Selection and hover are the web's; the marks' own colors are kept where the terminal has color.

import { type Box, type BoxNode, graphics3dOf, graphicsOf, isNode, optionsOfBox, type Options } from "@notatio/boxes";
import {
  arrowhead,
  complexOf,
  isChartBox,
  isDiagramBox,
  isPlotBox,
  noteLines,
  pinnedBox,
  plotItems,
} from "@notatio/frontend";
import { shadeCells, spaceOf, type Space } from "./cell-3d.ts";

type Point = readonly number[];

type Shape =
  | { readonly head: "Disk"; readonly center: Point }
  | { readonly head: "Line"; readonly points: readonly Point[]; readonly breaks: readonly number[] }
  | { readonly head: "Polygon"; readonly points: readonly Point[] }
  | { readonly head: "Text"; readonly text: string; readonly center: Point };

interface Mark {
  readonly shape: Shape;
  /** The color it fills with, or strokes with if it is a line. */
  readonly face?: string;
  /** The color of its topmost edge. */
  readonly edge?: string;
}

export interface CellOptions {
  /** Most columns the drawing may take (default 60). */
  readonly width?: number;
  /** Most rows (default 14). */
  readonly height?: number;
  /** Color the marks with ANSI (default false). */
  readonly color?: boolean;
}

const pointOf = (value: unknown): Point | undefined =>
  Array.isArray(value) && value.length >= 2 && value.every((v) => typeof v === "number") ? value : undefined;
const pointsOf = (value: unknown): Point[] =>
  Array.isArray(value) ? value.map(pointOf).filter((p): p is Point => p !== undefined) : [];

/** What the boxes of a `GraphicsBox` hold: its marks, captions and links as shapes with their colors. */
function marksOf(box: Box): Mark[] | undefined {
  const complex = complexOf(box);
  if (!complex) return undefined;
  const Places = complex[1];
  const { Addresses } = optionsOfBox(complex);
  const places = new Map<string, Point>();
  if (Array.isArray(Addresses) && Array.isArray(Places))
    Addresses.forEach((a, k) => {
      const place = pointOf(Places[k]);
      if (Array.isArray(a) && place) places.set(a.join(","), place);
    });
  const items = complex[2];
  const out: Mark[] = [];
  for (const item of items) {
    let look: Options = {};
    let tagged = item;
    if (isNode(tagged) && tagged[0] === "StyleBox") {
      look = tagged[2];
      tagged = tagged[1];
    }
    if (!isNode(tagged) || tagged[0] !== "TagBox") continue;
    const prim = tagged[1];
    const at = places.get(tagged[2]);
    if (!isNode(prim)) continue;
    const o = optionsOfBox(prim);
    const edges = Array.isArray(look.EdgeForm) ? look.EdgeForm : [];
    const first = edges[0];
    const edge = Array.isArray(first) && typeof first[0] === "string" ? first[0] : undefined;
    const face = typeof look.FaceForm === "string" ? look.FaceForm : undefined;
    const base = { ...(face && { face }), ...(edge && { edge }) };
    switch (prim[0]) {
      case "DiskBox": {
        const center = pointOf(o.Center) ?? at;
        if (center) out.push({ ...base, shape: { head: "Disk", center } });
        break;
      }
      case "LineBox":
        out.push({
          ...base,
          shape: {
            head: "Line",
            points: pointsOf(o.Points),
            breaks: Array.isArray(o.Breaks) ? (o.Breaks as number[]) : [],
          },
        });
        break;
      case "PolygonBox":
        out.push({ ...base, shape: { head: "Polygon", points: pointsOf(o.Points) } });
        break;
      case "PolyhedronBox":
        for (const ring of Array.isArray(o.Faces) ? o.Faces : [])
          out.push({ ...base, shape: { head: "Polygon", points: pointsOf(ring) } });
        break;
      case "InsetBox": {
        const center = pointOf(o.Center) ?? at;
        if (center && typeof prim[1] === "string")
          out.push({ ...base, shape: { head: "Text", text: prim[1], center } });
        break;
      }
      default:
    }
  }
  return out;
}

// ── Color ────────────────────────────────────────────────────────────────────────────────

type Rgb = readonly [number, number, number];

/** A mark's CSS color (`#rrggbb` or `rgba(…)`) as channels. */
function rgbOf(css: string | undefined): Rgb | undefined {
  if (css === undefined) return undefined;
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css);
  if (hex) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16)];
  const rgba = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  return rgba ? [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])] : undefined;
}

/** The SGR code for a foreground in the 256-color cube, which every color terminal speaks. */
function sgr([r, g, b]: Rgb): string {
  const level = (c: number): number => Math.round((c / 255) * 5);
  return `38;5;${16 + 36 * level(r) + 6 * level(g) + level(b)}`;
}

// ── Cells ────────────────────────────────────────────────────────────────────────────────

const BRAILLE = 0x2800;
// Dot bits by (column, row) inside one cell, per the Unicode braille layout.
const DOT = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
] as const;

/** A grid of cells: braille dots under, whole characters over; each cell has the color last drawn in it. */
class Cells {
  readonly dots: Uint8Array;
  readonly over: (string | undefined)[];
  readonly colors: (Rgb | undefined)[];
  constructor(
    readonly width: number,
    readonly height: number,
    /** Columns dots may reach; the rest (a margin of names) takes text only. */
    readonly inked: number = width,
  ) {
    this.dots = new Uint8Array(width * height);
    this.over = new Array<string | undefined>(width * height).fill(undefined);
    this.colors = new Array<Rgb | undefined>(width * height).fill(undefined);
  }
  dot(x: number, y: number, color?: Rgb): void {
    const [cx, cy] = [Math.floor(x / 2), Math.floor(y / 4)];
    if (x < 0 || y < 0 || cx >= this.inked || cy >= this.height) return;
    this.dots[cy * this.width + cx]! |= DOT[x % 2]![y % 4]!;
    if (color) this.colors[cy * this.width + cx] = color;
  }
  put(cx: number, cy: number, char: string, color?: Rgb): void {
    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) return;
    this.over[cy * this.width + cx] = char;
    this.colors[cy * this.width + cx] = color;
  }
  /** Bresenham between two dot positions. */
  segment(a: readonly [number, number], b: readonly [number, number], color?: Rgb): void {
    let [x, y] = a;
    const dx = Math.abs(b[0] - x);
    const dy = -Math.abs(b[1] - y);
    const sx = x < b[0] ? 1 : -1;
    const sy = y < b[1] ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.dot(x, y, color);
      if (x === b[0] && y === b[1]) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
  text(cx: number, cy: number, s: string, color?: Rgb): void {
    Array.from(s).forEach((c, k) => this.put(cx + k, cy, c, color));
  }
  /** The rows as text, trailing blanks trimmed, with ANSI where `color`. */
  toString(color: boolean): string {
    return this.rows(color)
      .join("\n")
      .replace(/^\n+|\n+$/g, "");
  }
  /** Every row as text, trailing blanks trimmed, with ANSI where `color`. */
  rows(color: boolean): string[] {
    const rows: string[] = [];
    for (let r = 0; r < this.height; r++) {
      let row = "";
      let open: string | undefined;
      for (let c = 0; c < this.width; c++) {
        const i = r * this.width + c;
        const char = this.over[i] ?? (this.dots[i] ? String.fromCharCode(BRAILLE + this.dots[i]!) : " ");
        const code = color && char !== " " && this.colors[i] ? sgr(this.colors[i]!) : undefined;
        if (code !== open) {
          row += open !== undefined ? "\x1b[0m" : "";
          row += code !== undefined ? `\x1b[${code}m` : "";
          open = code;
        }
        row += char;
      }
      if (open !== undefined) row += "\x1b[0m";
      rows.push(row.replace(/\s+$/, ""));
    }
    return rows;
  }
}

// ── Braille: curves and points ───────────────────────────────────────────────────────────

/** Most dots a frame unit may take, so a small figure is not stretched across the terminal. */
const MAX_DOTS_PER_UNIT = 24;

function drawBraille(marks: readonly Mark[], width: number, height: number): Cells {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const { shape } of marks) {
    const points = shape.head === "Disk" || shape.head === "Text" ? [shape.center] : shape.points;
    for (const p of points) {
      xs.push(p[0]!);
      ys.push(p[1]!);
    }
  }
  if (xs.length === 0) return new Cells(0, 0);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Half a cell of room around the figure, so a point on the edge keeps its glyph.
  const room = 4;
  const scale = Math.min(
    MAX_DOTS_PER_UNIT,
    (width * 2 - 2 * room) / (x1 - x0 || 1),
    (height * 4 - 2 * room) / (y1 - y0 || 1),
  );
  const cols = Math.min(width, Math.ceil(((x1 - x0) * scale + 2 * room) / 2));
  const rows = Math.min(height, Math.ceil(((y1 - y0) * scale + 2 * room) / 4));
  const cells = new Cells(cols, rows);
  const toDot = (p: Point): [number, number] => [
    Math.round((p[0]! - x0) * scale + room),
    Math.round((y1 - p[1]!) * scale + room),
  ];
  const strokes = (shape: Extract<Shape, { points: readonly Point[] }>, color: Rgb | undefined): void => {
    const closed = shape.head === "Polygon";
    const n = shape.points.length;
    const breaks = shape.head === "Line" ? shape.breaks : [];
    for (let k = 1; k < (closed ? n + 1 : n); k++) {
      if (breaks.includes(k)) continue;
      cells.segment(toDot(shape.points[k - 1]!), toDot(shape.points[k % n]!), color);
    }
    if (n === 1) {
      const [x, y] = toDot(shape.points[0]!);
      cells.dot(x, y, color);
    }
  };
  // Lines and outlines first; points and text over them.
  for (const { shape, face, edge } of marks) {
    if (shape.head === "Line") strokes(shape, rgbOf(edge ?? face));
    else if (shape.head === "Polygon") strokes(shape, rgbOf(edge ?? face));
  }
  for (const { shape, face, edge } of marks) {
    if (shape.head === "Disk") {
      const [x, y] = toDot(shape.center);
      cells.put(Math.floor(x / 2), Math.floor(y / 4), "●", rgbOf(face ?? edge));
    } else if (shape.head === "Text") {
      const [x, y] = toDot(shape.center);
      cells.text(
        Math.floor(x / 2) - Math.floor((shape.text.length - 1) / 2),
        Math.floor(y / 4),
        shape.text,
        rgbOf(face ?? edge),
      );
    }
  }
  return cells;
}

// ── Box-drawing: figures of rectangles ───────────────────────────────────────────────────

/** Columns and rows a unit of the frame takes in a ruled figure: room for a one- or two-digit label. */
const RULE_COLS = 4;
const RULE_ROWS = 2;

export const [UP, DOWN, LEFT, RIGHT] = [1, 2, 4, 8];
export const JOINT: Readonly<Record<number, string>> = {
  [UP]: "│",
  [DOWN]: "│",
  [UP | DOWN]: "│",
  [LEFT]: "─",
  [RIGHT]: "─",
  [LEFT | RIGHT]: "─",
  [DOWN | RIGHT]: "┌",
  [DOWN | LEFT]: "┐",
  [UP | RIGHT]: "└",
  [UP | LEFT]: "┘",
  [UP | DOWN | RIGHT]: "├",
  [UP | DOWN | LEFT]: "┤",
  [LEFT | RIGHT | DOWN]: "┬",
  [LEFT | RIGHT | UP]: "┴",
  [UP | DOWN | LEFT | RIGHT]: "┼",
};

/** The corners of an axis-aligned rectangle given as four points, else undefined. */
function rectangleOf(points: readonly Point[]): [number, number, number, number] | undefined {
  if (points.length !== 4) return undefined;
  const xs = [...new Set(points.map((p) => p[0]!))];
  const ys = [...new Set(points.map((p) => p[1]!))];
  return xs.length === 2 && ys.length === 2
    ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    : undefined;
}

function drawRuled(marks: readonly Mark[]): Cells {
  const rects = marks.flatMap((m) =>
    m.shape.head === "Polygon" ? [{ box: rectangleOf(m.shape.points)!, mark: m }] : [],
  );
  const [x0, y1] = [Math.min(...rects.map((r) => r.box[0])), Math.max(...rects.map((r) => r.box[3]))];
  // The pitch of the grid: the least step between neighboring rectangles' near edges (a cell
  // is a little narrower than its pitch), else a rectangle's own size.
  const unit = (axis: 0 | 1): number => {
    const starts = [...new Set(rects.map((r) => r.box[2 * axis]!))].toSorted((a, b) => a - b);
    const steps = starts.slice(1).map((v, k) => v - starts[k]!);
    return Math.min(...(steps.length > 0 ? steps : rects.map((r) => r.box[2 * axis + 1]! - r.box[2 * axis]!)));
  };
  const [sx, sy] = [RULE_COLS / unit(0), RULE_ROWS / unit(1)];
  const col = (x: number): number => Math.round((x - x0) * sx);
  const row = (y: number): number => Math.round((y1 - y) * sy);
  const cols = Math.max(...rects.map((r) => col(r.box[1]))) + 1;
  const rows = Math.max(...rects.map((r) => row(r.box[2]))) + 1;
  const cells = new Cells(cols, rows);
  const masks = new Uint8Array(cols * rows);
  const paint = (c: number, r: number, mask: number, color: Rgb | undefined): void => {
    masks[r * cols + c]! |= mask;
    if (color) cells.colors[r * cols + c] = color;
  };
  for (const { box, mark } of rects) {
    const color = rgbOf(mark.edge ?? mark.face);
    const [c0, c1, r0, r1] = [col(box[0]), col(box[1]), row(box[3]), row(box[2])];
    for (let c = c0; c <= c1; c++)
      for (const r of [r0, r1]) paint(c, r, (c > c0 ? LEFT : 0) | (c < c1 ? RIGHT : 0), color);
    for (let r = r0; r <= r1; r++)
      for (const c of [c0, c1]) paint(c, r, (r > r0 ? UP : 0) | (r < r1 ? DOWN : 0), color);
  }
  masks.forEach((mask, i) => {
    if (mask) cells.over[i] = JOINT[mask];
  });
  for (const { shape, face, edge } of marks)
    if (shape.head === "Text") {
      const [c, r] = [col(shape.center[0]!), row(shape.center[1]!)];
      cells.text(c - Math.floor((shape.text.length - 1) / 2), r, shape.text, rgbOf(face ?? edge));
    }
  return cells;
}

/** Tiles of a pinned lattice: few enough that each outline keeps a few dots. */
const PINNED_TILES = 120;

// ── A plot: the curve on braille cells in a frame ────────────────────────────────────────

/** Columns held for the y labels, fixed so a redraw cannot shift the frame. */
const GUTTER = 7;
const MARK = "●";
/** An arrow's head: each barb is this many dots long and opens this far (radians) from the shaft. */
const ARROW_HEAD = 3;
const ARROW_SPREAD = 0.5;

/** A y label that fits `width` columns: three significant figures, exponential when it must. */
function gutterLabel(v: number, width: number): string {
  const s = Number(v.toPrecision(3));
  const plain = Math.abs(s) >= 1e5 || (Math.abs(s) < 1e-3 && s !== 0) ? s.toExponential(1) : String(s);
  if (plain.length <= width) return plain;
  for (let digits = 2; digits >= 0; digits--) {
    const short = s.toExponential(digits);
    if (short.length <= width) return short;
  }
  return s.toExponential(0);
}

/** Most columns a curve's name takes; a longer one is cut with `…`. */
const NAME_MAX = 16;
/** A legend entry's sample of its curve, in the curve's color. */
const SWATCH = "──";

type Named = readonly [name: string, color: Rgb | undefined, x?: number, y?: number, side?: number];

/** A box option listing `(name, color, numbers…)` rows (`PlotLegends`, `PlotLabels`, `Callouts`), names cut to fit. */
function namedRows(value: unknown): Named[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row): Named[] => {
    if (!Array.isArray(row) || typeof row[0] !== "string") return [];
    const chars = Array.from(row[0]);
    const name = chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX - 1).join("")}…` : row[0];
    const [x, y, side] = row.slice(2).filter((v): v is number => typeof v === "number");
    return [[name, rgbOf(typeof row[1] === "string" ? row[1] : undefined), x, y, side]];
  });
}

/** A color bar's cell: one full block a row, in the color of the value that row stands at. */
const BAR = "█";

/** A box's color bar (`BarLegend`): its colors from the least value up and the values its ends stand at. */
function barOf(value: unknown): { colors: Rgb[]; range: readonly [number, number] } | undefined {
  if (!Array.isArray(value) || !Array.isArray(value[0])) return undefined;
  const colors = value[0].flatMap((c): Rgb[] => {
    const rgb = rgbOf(typeof c === "string" ? c : undefined);
    return rgb ? [rgb] : [];
  });
  const range = pointOf(value[1]);
  return colors.length > 0 && range ? { colors, range: [range[0]!, range[1]!] } : undefined;
}

const columnsOf = (text: string): number => Array.from(text).length;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * A plot's `GraphicsBox` on character cells: its curves and arrows on braille (2 × 4 dots a cell), its
 * `Epilog` points as `●`, the y extremes in a gutter and the x extremes under the axis. The curves' names
 * (`PlotLabels`) stand in a margin right of their ends, a `Callout` beside its point, and the legend where
 * it is placed: in the margin, under the axis, or over the plot area. A color bar (`BarLegend`) is a
 * column of blocks at the right with its two ends numbered, drawn only in color: without it a bar says nothing.
 */
export function drawPlotBox(box: BoxNode, options: CellOptions = {}): string {
  return withNotes(box, drawPlotCells(box, options));
}

/** `text` and, under it, what the figure says it did not draw (`Notes`), one `note:` line each. */
function withNotes(box: BoxNode, text: string): string {
  const notes = noteLines(optionsOfBox(box).Notes);
  return notes.length === 0 ? text : `${text}\n${notes.map((note) => `note: ${note}`).join("\n")}`;
}

function drawPlotCells(box: BoxNode, options: CellOptions): string {
  // The gutter and the axis come out of the width the drawing may take.
  const [total, height] = [Math.max(4, (options.width ?? 60) - GUTTER - 2), Math.max(2, options.height ?? 12)];
  const o = optionsOfBox(box);
  const range = o.PlotRange;
  if (!Array.isArray(range)) return "(nothing to plot)";
  const [[x0, x1], [y0, y1]] = range as [[number, number], [number, number]];
  const ends = namedRows(o.PlotLabels);
  const legend = namedRows(o.PlotLegends);
  const placed = o.LegendPlacement;
  // The margin holds one column of names, so a legend placed right goes under the axis when the curves are named too.
  const beside = placed === "right" && ends.length === 0;
  const below = placed === "below" || (placed === "right" && !beside);
  const names = Math.max(
    0,
    ...ends.map(([name]) => columnsOf(name) + 1),
    ...(beside ? legend.map(([name]) => columnsOf(name) + SWATCH.length + 2) : []),
  );
  const bar = options.color ? barOf(o.BarLegend) : undefined;
  const barEnds = bar ? [gutterLabel(bar.range[1], GUTTER), gutterLabel(bar.range[0], GUTTER)] : [];
  // A gap, the blocks, a gap, and the wider of the two numbers.
  const barWide = bar ? 3 + Math.max(...barEnds.map(columnsOf)) : 0;
  const margin = Math.min(Math.floor(total / 2), names + barWide);
  const width = total - margin;
  const cells = new Cells(total, height, width);
  const [cols, rows] = [width * 2, height * 4];
  const toDot = (p: Point): [number, number] => [
    Math.round(((p[0]! - x0) / (x1 - x0 || 1)) * (cols - 1)),
    Math.round(((y1 - p[1]!) / (y1 - y0 || 1)) * (rows - 1)),
  ];
  for (const { role, prim, look } of plotItems(box)) {
    const o = optionsOfBox(prim);
    const points = pointsOf(o.Points);
    const edge = Array.isArray(look.EdgeForm) && Array.isArray(look.EdgeForm[0]) ? look.EdgeForm[0][0] : undefined;
    const color = rgbOf(
      typeof look.FaceForm === "string" ? look.FaceForm : typeof edge === "string" ? edge : undefined,
    );
    if (prim[0] === "LineBox") {
      const breaks = Array.isArray(o.Breaks) ? (o.Breaks as number[]) : [];
      for (let k = 1; k < points.length; k++)
        if (!breaks.includes(k)) cells.segment(toDot(points[k - 1]!), toDot(points[k]!), color);
      // A sample alone between gaps has no segment to carry it, so it is a dot.
      points.forEach((p, k) => {
        if ((k === 0 || breaks.includes(k)) && (k === points.length - 1 || breaks.includes(k + 1)))
          cells.dot(...toDot(p), color);
      });
    } else if (prim[0] === "ArrowBox") {
      const dots = points.map(toDot);
      for (let k = 1; k < dots.length; k++) cells.segment(dots[k - 1]!, dots[k]!, color);
      if (dots.length >= 2) {
        const [a, b] = [dots.at(-2)!, dots.at(-1)!];
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const head = Math.min(ARROW_HEAD, 0.45 * Math.hypot(b[0] - a[0], b[1] - a[1]));
        for (const turn of [ARROW_SPREAD, -ARROW_SPREAD])
          cells.segment(
            b,
            [Math.round(b[0] - head * Math.cos(angle + turn)), Math.round(b[1] - head * Math.sin(angle + turn))],
            color,
          );
      }
    } else if (prim[0] === "PointBox") {
      for (const p of points) {
        const [x, y] = toDot(p);
        if (role === "Epilog") cells.put(Math.floor(x / 2), Math.floor(y / 4), MARK, color);
        else cells.dot(x, y, color);
      }
    }
  }
  const cellOf = (x: number, y: number): [number, number] => {
    const [dx, dy] = toDot([x, y]);
    return [clamp(Math.floor(dx / 2), 0, width - 1), clamp(Math.floor(dy / 4), 0, height - 1)];
  };
  // `Callout`: the name one row off its point, on the side its box names, and left of it where the right has no room.
  for (const [name, color, x = 0, y = 0, side = 1] of namedRows(o.Callouts)) {
    const [c, r] = cellOf(x, y);
    const up = side > 0 ? r > 0 : r === height - 1;
    const wide = columnsOf(name);
    cells.text(c + 1 + wide > width ? Math.max(0, c - wide) : c + 1, r + (up ? -1 : 1), name, color);
  }
  // `PlotLabels`: each name in the margin on its curve's last row, moved apart where two ends share one.
  const tags = ends.map(([name, color, x = 0, y = 0]) => ({ name, color, row: cellOf(x, y)[1] }));
  tags.sort((a, b) => a.row - b.row);
  tags.forEach((tag, k) => {
    if (k > 0 && tag.row <= tags[k - 1]!.row) tag.row = tags[k - 1]!.row + 1;
  });
  for (let k = tags.length - 1; k >= 0; k--) tags[k]!.row = Math.min(tags[k]!.row, height - (tags.length - k));
  for (const tag of tags) cells.text(width + 1, tag.row, tag.name, tag.color);
  const entry = (c: number, r: number, [name, color]: Named): void => {
    cells.text(c, r, SWATCH, color);
    cells.text(c + SWATCH.length + 1, r, name);
  };
  if (beside) legend.forEach((row, k) => entry(width + 1, k, row));
  else if (!below && legend.length > 0) {
    // Over the plot area: its top right corner, or the scaled point the column is centered on.
    const wide = Math.max(...legend.map(([name]) => columnsOf(name))) + SWATCH.length + 1;
    const point = Array.isArray(placed) && placed.every((v) => typeof v === "number") ? (placed as number[]) : [];
    const [c0, r0] =
      point.length === 2
        ? [
            clamp(Math.round(point[0]! * (width - 1) - wide / 2), 0, Math.max(0, width - wide)),
            clamp(
              Math.round((1 - point[1]!) * (height - 1) - (legend.length - 1) / 2),
              0,
              Math.max(0, height - legend.length),
            ),
          ]
        : [Math.max(0, width - wide), 0];
    legend.forEach((row, k) => entry(c0, r0 + k, row));
  }
  if (bar) {
    // Right of the names: the greatest value's color on the top row, the least on the bottom one.
    const at = width + 1 + names;
    for (let r = 0; r < height; r++) {
      const share = height > 1 ? 1 - r / (height - 1) : 1;
      cells.put(at, r, BAR, bar.colors[Math.round(share * (bar.colors.length - 1))]);
    }
    cells.text(at + 2, 0, barEnds[0]!);
    cells.text(at + 2, height - 1, barEnds[1]!);
  }
  const body = cells.rows(options.color ?? false);
  const lines = body.map((row, r) => {
    const tag = r === 0 ? gutterLabel(y1, GUTTER) : r === height - 1 ? gutterLabel(y0, GUTTER) : "";
    return `${tag.padStart(GUTTER)} │${row}`;
  });
  lines.push(`${" ".repeat(GUTTER)} └${"─".repeat(width)}`);
  const [lo, hi] = [gutterLabel(x0, GUTTER), gutterLabel(x1, GUTTER)];
  lines.push(`${" ".repeat(GUTTER)}  ${lo}${" ".repeat(Math.max(1, width - lo.length - hi.length))}${hi}`);
  if (below) {
    // Under the axis' numbers, from the plot area's left edge; a row that is full starts the next.
    let [line, used] = ["", 0];
    const flush = (): void => {
      if (used > 0) lines.push(`${" ".repeat(GUTTER + 2)}${line}`);
      [line, used] = ["", 0];
    };
    for (const [name, color] of legend) {
      const wide = SWATCH.length + 1 + columnsOf(name);
      if (used > 0 && used + 2 + wide > total) flush();
      const swatch = options.color && color ? `\x1b[${sgr(color)}m${SWATCH}\x1b[0m` : SWATCH;
      line += `${used > 0 ? "  " : ""}${swatch} ${name}`;
      used += (used > 0 ? 2 : 0) + wide;
    }
    flush();
  }
  return lines.join("\n");
}

/** Sides of the polygon a ring (a disk with no fill) is drawn as. */
const RING_SIDES = 24;

/** What the boxes of a diagram hold: its disks, lines, arrows and text as shapes with their colors. */
function diagramMarks(box: BoxNode): Mark[] {
  const out: Mark[] = [];
  for (const { prim, look } of plotItems(box)) {
    const o = optionsOfBox(prim);
    const first = Array.isArray(look.EdgeForm) ? look.EdgeForm[0] : undefined;
    const edge = Array.isArray(first) && typeof first[0] === "string" ? first[0] : undefined;
    const face = typeof look.FaceForm === "string" ? look.FaceForm : undefined;
    const base = { ...(face && { face }), ...(edge && { edge }) };
    const center = pointOf(o.Center);
    switch (prim[0]) {
      case "DiskBox":
        if (!center) break;
        if (face) out.push({ ...base, shape: { head: "Disk", center } });
        else {
          const r = Number(o.Radius);
          const ring = Array.from({ length: RING_SIDES }, (_, k): Point => {
            const a = (2 * Math.PI * k) / RING_SIDES;
            return [center[0]! + r * Math.cos(a), center[1]! + r * Math.sin(a)];
          });
          out.push({ ...base, shape: { head: "Polygon", points: ring } });
        }
        break;
      case "LineBox":
      case "ArrowBox": {
        const points = pointsOf(o.Points);
        out.push({ ...base, shape: { head: "Line", points, breaks: [] } });
        const head = prim[0] === "ArrowBox" ? arrowhead(points) : undefined;
        if (head) out.push({ ...base, shape: { head: "Line", points: [head[1]!, head[0]!, head[2]!], breaks: [] } });
        break;
      }
      case "PolygonBox":
        out.push({ ...base, shape: { head: "Polygon", points: pointsOf(o.Points) } });
        break;
      case "InsetBox":
        // Cells cannot turn text, so a label set along a direction is left to the picture.
        if (center && o.Direction === undefined && typeof prim[1] === "string")
          out.push({ ...base, shape: { head: "Text", text: prim[1], center } });
        break;
      default:
    }
  }
  return out;
}

/** Points round a sector's rim per full turn: enough that its outline reads as round on braille. */
const RIM_STEPS = 48;

/** A chart's marks in its data coordinates: bars and cells as outlines, a wedge as its rim, stems as lines. */
function chartMarks(box: BoxNode): Mark[] {
  const out: Mark[] = [];
  for (const { prim, look } of plotItems(box)) {
    const o = optionsOfBox(prim);
    const edges = Array.isArray(look.EdgeForm) ? look.EdgeForm : [];
    const first = edges[0];
    const edge = Array.isArray(first) && typeof first[0] === "string" ? first[0] : undefined;
    const face = typeof look.FaceForm === "string" ? look.FaceForm : undefined;
    const base = { ...(face && { face }), ...(edge && { edge }) };
    switch (prim[0]) {
      case "RectangleBox": {
        const [lo, hi] = [pointOf(o.Min), pointOf(o.Max)];
        if (lo && hi)
          out.push({
            ...base,
            shape: { head: "Polygon", points: [lo, [hi[0]!, lo[1]!], hi, [lo[0]!, hi[1]!]] },
          });
        break;
      }
      case "DiskBox": {
        const [center, angles] = [pointOf(o.Center), pointOf(o.Angles)];
        const radius = o.Radius;
        if (!center || typeof radius !== "number") break;
        const [a, b] = angles ?? [0, 2 * Math.PI];
        const steps = Math.max(2, Math.ceil(((b! - a!) / (2 * Math.PI)) * RIM_STEPS));
        const rim = Array.from({ length: steps + 1 }, (_, k): Point => {
          const t = a! + ((b! - a!) * k) / steps;
          return [center[0]! + radius * Math.cos(t), center[1]! + radius * Math.sin(t)];
        });
        out.push({ ...base, shape: { head: "Polygon", points: angles ? [center, ...rim] : rim } });
        break;
      }
      case "LineBox":
        out.push({ ...base, shape: { head: "Line", points: pointsOf(o.Points), breaks: [] } });
        break;
      case "PointBox":
        for (const center of pointsOf(o.Points)) out.push({ ...base, shape: { head: "Disk", center } });
        break;
      case "PolygonBox":
        out.push({ ...base, shape: { head: "Polygon", points: pointsOf(o.Points) } });
        break;
      default:
    }
  }
  return out;
}

/** A diagram's `GraphicsBox` on character cells, under its title. */
export function drawDiagramBox(box: BoxNode, options: CellOptions = {}): string {
  const cells = drawBraille(diagramMarks(box), options.width ?? 60, options.height ?? 14);
  const body = cells.width === 0 ? "(nothing to draw)" : cells.toString(options.color ?? false);
  const title = optionsOfBox(box).PlotLabel;
  return typeof title === "string" ? `${title}\n${body}` : body;
}

/** A chart's `GraphicsBox` on character cells: its marks on braille in data coordinates, under its title. */
export function drawChartBox(box: BoxNode, options: CellOptions = {}): string {
  return withNotes(box, drawChartCells(box, options));
}

function drawChartCells(box: BoxNode, options: CellOptions): string {
  const marks = chartMarks(box);
  const o = optionsOfBox(box);
  const range = Array.isArray(o.PlotRange) ? (o.PlotRange as number[][]) : undefined;
  const origin = pointOf(o.AxesOrigin);
  // The axis the bars stand on, across the plot's width.
  if (range && origin && o.Axes !== undefined)
    marks.push({
      shape: {
        head: "Line",
        points: [
          [range[0]![0]!, origin[1]!],
          [range[0]![1]!, origin[1]!],
        ],
        breaks: [],
      },
      edge: "#808080",
    });
  if (marks.length === 0) return "(nothing to draw)";
  const title = typeof o.PlotLabel === "string" ? `${o.PlotLabel}\n` : "";
  const cells = drawBraille(marks, options.width ?? 60, options.height ?? 14);
  return title + cells.toString(options.color ?? false);
}

/** Fewest rows a figure in space is drawn on, whatever the caller allows a plot: a surface on fewer reads as noise. */
const SPACE_ROWS = 20;

/**
 * A figure in space on cells. Its faces are shaded, nearest at each cell, with its lines and points over them; a
 * figure of lines and points alone is drawn as a plane figure's curves are, on braille, from the page they project to.
 */
function drawSpace(space: Space, drawing: BoxNode, options: CellOptions): string {
  const color = options.color ?? false;
  const wide = options.width ?? 60;
  const tall = Math.max(options.height ?? 0, SPACE_ROWS);
  // A cell is twice as tall as it is wide.
  const cols = Math.max(1, Math.min(wide, Math.round((tall * 2 * space.width) / space.height)));
  const rows = Math.max(1, Math.min(tall, Math.round((cols * space.height) / space.width / 2)));
  let body: string;
  if (space.faces.length === 0) {
    const marks: Mark[] = [
      ...space.lines.map(({ points, colors }): Mark => ({
        shape: { head: "Line", points: points.map((p) => [p[0], -p[1]]), breaks: [] },
        ...(colors[0] && { edge: colors[0] }),
      })),
      ...space.dots.map(({ points, colors }): Mark => ({
        shape: { head: "Disk", center: [points[0]![0], -points[0]![1]] },
        ...(colors[0] && { face: colors[0] }),
      })),
    ];
    const cells = drawBraille(marks, cols, rows);
    body = cells.width === 0 ? "(nothing to draw)" : cells.toString(color);
  } else {
    // Without color a face's own color is the lightness of its glyph.
    const tone = (css: string | undefined): number => {
      const rgb = color ? undefined : rgbOf(css);
      return rgb === undefined ? 1 : 0.35 + (0.65 * (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2])) / 255;
    };
    const cells = new Cells(cols, rows);
    shadeCells(space, cols, rows, tone).forEach((cell, i) => {
      if (cell) cells.put(i % cols, Math.floor(i / cols), cell.glyph, rgbOf(cell.color));
    });
    body = cells.toString(color);
  }
  return withNotes(drawing, space.title === undefined ? body : `${space.title}\n${body}`);
}

/** A figure's `GraphicsBox` on character cells; the reason it can't be drawn, as text, otherwise. */
export function drawGraphicsBox(box: Box, options: CellOptions = {}): string {
  const solid = graphics3dOf(box)?.box;
  const space = solid === undefined ? undefined : spaceOf(box);
  if (solid !== undefined && space !== undefined) return drawSpace(space, solid, options);
  const drawing = graphicsOf(box)?.box;
  if (drawing !== undefined) {
    if (isPlotBox(drawing)) return drawPlotBox(drawing, options);
    if (isDiagramBox(drawing)) return drawDiagramBox(drawing, options);
    if (isChartBox(drawing)) return drawChartBox(drawing, options);
  }
  const [width, height] = [options.width ?? 60, options.height ?? 14];
  // A lattice holds a producer: pin it to the view the cells can resolve (a cell is 2 by 4 dots).
  const pinned = pinnedBox(box, { width: width * 2, height: height * 4, maxCells: PINNED_TILES });
  const marks = typeof pinned === "string" ? undefined : marksOf(pinned);
  if (marks === undefined) return typeof pinned === "string" ? pinned : "(not a drawing)";
  const shapes = marks.filter((m) => m.shape.head !== "Text");
  const ruled =
    shapes.length > 0 && shapes.every((m) => m.shape.head === "Polygon" && rectangleOf(m.shape.points) !== undefined);
  const cells = ruled ? drawRuled(marks) : drawBraille(marks, width, height);
  const text = cells.width === 0 ? "(nothing to draw)" : cells.toString(options.color ?? false);
  return drawing === undefined ? text : withNotes(drawing, text);
}
