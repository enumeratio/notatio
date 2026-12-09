// A `Graphics3DBox` drawn: the web's (and any SVG consumer's) half of the contract. The primitives
// are placed in a unit cube from `PlotRange` (through `ScalingFunctions`), projected orthographically
// from an azimuth and an elevation, and painted back to front on their depth (the painter's
// algorithm): a polygon on its mean depth (reordered against the faces it overlaps, `paintOrder`), a bar on its base, a curve in arcs. Colors arrive resolved
// in the box (`FaceColors`, `VertexColors`, `PointColors`), so nothing here knows a gradient. Pure: the
// same box and view give byte-identical SVG, in Node and in the browser.

import { type Box, graphics3dOf, type Options, optionsOfBox } from "@notatio/boxes";
import { label, NOTE_LINE } from "./plot-box.ts";
import type { Triple } from "./extent.ts";
import {
  type Cam,
  type Entry,
  graphics3dFrame,
  graphics3dHome,
  type Graphics3dFrame,
  MESH_LINE_INK,
  MESH_LINE_OPACITY,
  type Graphics3dView,
  numbers,
  type Placed as Projected,
  strings,
  triples,
} from "./graphics-3d-frame.ts";
import { minMax } from "./extent.ts";
import { COLOR_SCALE, onPage } from "./plot-color.ts";
import { faceBrightness, lightingSchemeOf, shaded } from "./graphics-3d-lighting.ts";
import { ringNormal } from "./graphics-3d-scene.ts";
import { type Facet, paintOrder } from "./graphics-3d-order.ts";

export { graphics3dHome, type Graphics3dView };

const ACCENT = "var(--notatio-accent, var(--vp-c-brand-1, #d97706))";
const MARKER = "var(--notatio-accent, #b8860b)";
const BG = "var(--notatio-bg, var(--vp-c-bg, #ffffff))";
const CASING = "var(--notatio-bg, #fff)";
const EDGE = "var(--notatio-border, var(--vp-c-divider, currentColor))";
const FG = "var(--notatio-fg, currentColor)";

/** How near (viewBox units) the pointer must be to read out a vertex. */
const HOVER_REACH = 40;

const n2 = (x: number): string => String(Math.round(x * 100) / 100);
const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * A color a box holds, as an attribute value: a name, `#hex`, `rgb()`/`hsl()`, `color-mix()` or
 * `var()` -- nothing with a quote or a bracket in it -- else the fallback. The SVG is markup, so a
 * value out of a box is never trusted to stay inside its attribute.
 */
const SAFE_COLOR = /^[#\w\s.,%()/-]+$/;
const color = (value: unknown, fallback = "currentColor"): string =>
  typeof value === "string" && SAFE_COLOR.test(value) ? esc(value) : fallback;

/** Whether `box` is a `Graphics3DBox`. */
export const isGraphics3dBox = (box: Box): boolean => graphics3dOf(box) !== undefined;

/** The expression an unsampled plot of `box` came from (its `InterpretationBox`), else undefined. */
export function unsampledGraphics3d(box: Box): unknown {
  return graphics3dOf(box)?.held;
}

/** A painted thing and how far it is from the viewer. */
interface Drawable {
  readonly depth: number;
  readonly svg: string;
  /** A face's shape on the page: it is ordered against the faces it overlaps, not on its mean depth alone. */
  readonly facet?: Facet;
}

const byDepth = (items: Drawable[]): string =>
  paintOrder(items)
    .map((d) => d.svg)
    .join("");

const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

/** How far an `AxesLabel` caption stands from its axis, in viewBox units. */
const CAPTION_OFFSET = 18;

/** The axes: the floor outline and the three edges that rise from its farthest corner, labeled at their free ends. */
function axesSvg(
  at: Cam,
  flags: readonly [boolean, boolean, boolean],
  range: readonly [readonly [number, number], ...(readonly [number, number])[]],
  o: Options,
): { readonly edges: string; readonly labels: string } {
  const corners: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const [bx, by] = corners.reduce((far, c) => (at(c[0], c[1], 0)[2] < at(far[0], far[1], 0)[2] ? c : far));
  const origin = at(bx, by, 0);
  const line = (a: Projected, b: Projected): string =>
    `<line x1="${n2(a[0])}" y1="${n2(a[1])}" x2="${n2(b[0])}" y2="${n2(b[1])}" stroke="${EDGE}" stroke-width="1" opacity="0.5"/>`;
  const tick = (p: Projected, anchor: string, text: string): string =>
    text
      ? `<text x="${n2(p[0])}" y="${n2(p[1])}" text-anchor="${anchor}" font-size="9" font-family="ui-monospace, monospace" fill="${FG}" opacity="0.6">${esc(text)}</text>`
      : "";
  const floor = corners.map(([x, y]) => at(x, y, 0)).map((p) => `${n2(p[0])},${n2(p[1])}`);
  const xEnd = range[0]![bx === 0 ? 1 : 0]!;
  const yEnd = range[1]![by === 0 ? 1 : 0]!;
  // `AxesLabel`: each caption sits beside its axis' middle, pushed out from the box.
  const captions = strings(o.AxesLabel);
  const center = at(0.5, 0.5, 0.5);
  const caption = (to: Projected, k: number): string => {
    const text = captions[k];
    if (!text) return "";
    const [mx, my] = [(origin[0] + to[0]) / 2, (origin[1] + to[1]) / 2];
    const [dx, dy] = [mx - center[0], my - center[1]];
    const reach = CAPTION_OFFSET / (Math.hypot(dx, dy) || 1);
    return `<text x="${n2(mx + dx * reach)}" y="${n2(my + dy * reach)}" text-anchor="middle" font-size="10" font-family="ui-sans-serif, system-ui, sans-serif" fill="${FG}" opacity="0.8">${esc(text)}</text>`;
  };
  const xTo = at(1 - bx, by, 0);
  const yTo = at(bx, 1 - by, 0);
  const zTo = at(bx, by, 1);
  return {
    edges:
      (o.Boxed === false
        ? ""
        : `<polygon points="${floor.join(" ")}" fill="none" stroke="${EDGE}" stroke-width="1" opacity="0.35"/>`) +
      line(origin, xTo) +
      line(origin, yTo) +
      line(origin, zTo),
    labels:
      tick(xTo, "middle", flags[0] ? label(xEnd) : "") +
      tick(yTo, "middle", flags[1] ? label(yEnd) : "") +
      tick(zTo, "end", flags[2] ? label(range[2]![1]!) : "") +
      caption(xTo, 0) +
      caption(yTo, 1) +
      caption(zTo, 2),
  };
}

/** A height key: swatches from the top down, labeled at both ends. */
function legendSvg(width: number, value: unknown): string {
  if (!Array.isArray(value)) return "";
  const colors = strings(value[0]);
  const labels = strings(value[1]);
  if (colors.length === 0) return "";
  const [x, y, w, h] = [width - 14, 16, 8, 76];
  let out = colors
    .map(
      (fill, k) =>
        `<rect x="${n2(x)}" y="${n2(y + (h * k) / colors.length)}" width="${w}" height="${n2(h / colors.length + 0.5)}" fill="${fill}" stroke="none"/>`,
    )
    .join("");
  out += `<rect x="${n2(x)}" y="${n2(y)}" width="${w}" height="${n2(h)}" fill="none" stroke="${EDGE}" stroke-width="0.5" opacity="0.5"/>`;
  const ends = [y + 4, y + h];
  labels.forEach((text, k) => {
    out += `<text x="${n2(x - 2)}" y="${n2(ends[k] ?? y)}" text-anchor="end" font-size="9" font-family="ui-monospace, monospace" fill="${FG}" opacity="0.6">${esc(text)}</text>`;
  });
  return out;
}

/** A thin mark's colors, kept legible on the page when they are values on the plot's gradient (`onPage`). */
const markColor = (o: Options): ((css: string) => string) => (o[COLOR_SCALE] === true ? onPage : (css) => css);

const strokeOf = (o: Options, fallback: string): string => color(o.EdgeColor, fallback);

/** The faces of a box are lit as the WebGL backend lights them: `shaded` by `faceBrightness` of each face's flat normal. */
function polygons(
  entry: Entry,
  frame: Graphics3dFrame,
  at: (p: Triple) => Projected | undefined,
  known: readonly (Projected | undefined)[] | undefined,
  out: Drawable[],
): void {
  const o = optionsOfBox(entry.node);
  const rings: number[][] = Array.isArray(o.Indices)
    ? o.Indices.flatMap((ring) => (numbers(ring) ? [numbers(ring)!] : []))
    : [];
  const own = triples(o.Points);
  const sources: (Triple | undefined)[][] =
    rings.length > 0 ? rings.map((ring) => ring.map((i) => entry.vertices?.[i])) : own.length >= 3 ? [own] : [];
  const faces: (Projected | undefined)[][] =
    rings.length > 0 ? rings.map((ring) => ring.map((i) => known?.[i])) : own.length >= 3 ? [own.map(at)] : [];
  const colors = strings(o.FaceColors);
  const wire = o.Wireframe === true;
  const width = typeof o.EdgeWidth === "number" ? o.EdgeWidth : 0.5;
  faces.forEach((ring, k) => {
    if (ring.some((p) => p === undefined)) return;
    const pts = ring as Projected[];
    const base = color(colors[k] ?? o.FaceForm);
    const fill = wire ? base : shaded(base, faceLight(frame, sources[k]!));
    // The faces of a surface are the sample grid's cells: they are stroked in their own color to close the hairline
    // between neighbors, never outlined (a grid outline is not a mesh line).
    const seam = colors[k] !== undefined;
    const points = pts.map((p) => `${n2(p[0])},${n2(p[1])}`).join(" ");
    const look = wire
      ? `fill="none" stroke="${base}" stroke-width="0.7" stroke-linejoin="round" opacity="0.8"`
      : `fill="${fill}"${typeof o.Opacity === "number" ? ` fill-opacity="${o.Opacity}"` : ""} stroke="${strokeOf(o, seam ? fill : EDGE)}" stroke-width="${n2(width)}"${typeof o.EdgeOpacity === "number" ? ` stroke-opacity="${o.EdgeOpacity}"` : ""} stroke-linejoin="round"`;
    out.push({
      depth: mean(pts.map((p) => p[2])),
      svg: `<polygon points="${points}" ${look}/>`,
      facet: { triangles: pts.slice(2).map((p, i) => [pts[0]!, pts[i + 1]!, p] as const) },
    });
  });
}

/** How much of its color a face of `ring` (data points) shows: its flat normal in the drawn box, turned to the view. */
function faceLight(frame: Graphics3dFrame, ring: readonly (Triple | undefined)[]): number {
  const units = ring.map((p) => (p === undefined ? undefined : frame.unit(p)));
  if (units.some((u) => u === undefined)) return 1;
  const { sides } = frame;
  const drawn = (units as Triple[]).map((u): Triple => [u[0] * sides[0], u[1] * sides[1], u[2] * sides[2]]);
  return faceBrightness(ringNormal(drawn), frame.rotation, lightingSchemeOf(frame.options.Lighting));
}

function cuboidFaces(
  entry: Entry,
  frame: Graphics3dFrame,
  at: (p: Triple) => Projected | undefined,
  out: Drawable[],
): void {
  const o = optionsOfBox(entry.node);
  const min = numbers(o.Min);
  const max = numbers(o.Max);
  if (min?.length !== 3 || max?.length !== 3) return;
  const ring: [number, number][] = [
    [min[0]!, min[1]!],
    [max[0]!, min[1]!],
    [max[0]!, max[1]!],
    [min[0]!, max[1]!],
  ];
  const lo = ring.map(([x, y]) => at([x, y, min[2]!]));
  const hi = ring.map(([x, y]) => at([x, y, max[2]!]));
  if (lo.some((p) => p === undefined) || hi.some((p) => p === undefined)) return;
  const [low, high] = [lo as Projected[], hi as Projected[]];
  const poly = (ps: readonly Projected[]): string => ps.map((p) => `${n2(p[0])},${n2(p[1])}`).join(" ");
  const depth = (ps: readonly Projected[]): number => mean(ps.map((p) => p[2]));
  const ink = color(o.FaceForm);
  // The sides' outward normals, in the order of `ring`; the top's is up.
  const outward: Triple[] = [
    [0, -1, 0],
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
  ];
  const lit = (n: Triple): string =>
    shaded(ink, faceBrightness(n, frame.rotation, lightingSchemeOf(frame.options.Lighting)));
  const face = (ps: readonly Projected[], fill: string, d: number): Drawable => ({
    depth: d,
    svg: `<polygon points="${poly(ps)}" fill="${fill}" stroke="${EDGE}" stroke-width="0.5" stroke-linejoin="round"/>`,
  });
  // Of the four sides only the two facing the viewer show; the back pair hides behind the bar's own top and sides.
  const sides = [0, 1, 2, 3].map((k) => {
    const m = (k + 1) % 4;
    return { ring: [low[k]!, low[m]!, high[m]!, high[k]!], fill: lit(outward[k]!) };
  });
  const visible = sides
    .toSorted((a, b) => depth(b.ring) - depth(a.ring))
    .slice(0, 2)
    .toSorted((a, b) => depth(a.ring) - depth(b.ring));
  // Sides first, top last: the top can never be hidden by its own bar.
  const base = depth(low);
  for (const s of visible) out.push(face(s.ring, s.fill, base - 0.001));
  out.push(face(high, lit([0, 0, 1]), base));
}

function lines(
  entry: Entry,
  at: (p: Triple) => Projected | undefined,
  known: readonly (Projected | undefined)[] | undefined,
  bias: number,
  out: Drawable[],
): void {
  const o = optionsOfBox(entry.node);
  const projected =
    known !== undefined && numbers(o.Indices) ? numbers(o.Indices)!.map((i) => known[i]) : triples(o.Points).map(at);
  const pts = projected.filter((p): p is Projected => p !== undefined);
  if (pts.length < 2) return;
  if (o.Role === "Mesh") {
    meshSegments(o, pts, bias, out);
    return;
  }
  const colors = strings(o.VertexColors);
  const keep = markColor(o);
  const stroke = typeof o.Thickness === "number" ? o.Thickness : 2.4;
  const path = (ps: readonly Projected[]): string =>
    ps.map((q, i) => `${i === 0 ? "M" : "L"}${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join("");
  // Drawn as depth-sorted arcs, not segments: casing one segment at a time rubs out its own
  // neighbors, which touch it by construction. An arc is cased once along its whole length, so a
  // casing interrupts something only where a different arc passes in front, which is a crossing.
  const arcs = Math.max(16, Math.min(64, Math.round(pts.length / 16)));
  const per = Math.ceil((pts.length - 1) / arcs);
  for (let i = 0; i < pts.length - 1; i += per) {
    // One point of overlap, so consecutive arcs meet with no seam.
    const arc = pts.slice(i, Math.min(pts.length, i + per + 1));
    if (arc.length < 2) continue;
    let svg = "";
    // Inset, the casing cannot rub out the neighboring arc at a join.
    const inner = arc.slice(1, -1);
    if (o.Casing === true && inner.length >= 2)
      svg += `<path d="${path(inner)}" stroke="${CASING}" stroke-width="${(stroke * 3).toFixed(2)}" stroke-linecap="butt" stroke-linejoin="round" fill="none"/>`;
    svg += `<path d="${path(arc)}" stroke="${color(keep(colors[i] ?? ""))}" stroke-width="${stroke.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
    out.push({ depth: mean(arc.map((p) => p[2])), svg });
  }
}

/**
 * How far a mesh line is nudged toward the viewer when it sorts among the faces, in the unit cube's depth.
 * A segment is sorted on its own mean depth, a face on its four corners', and the two differ by up to a
 * cell: at the default 32 samples a cell is 1/32 of the box, so a line on the front of a sphere falls
 * behind its own face without the nudge and is covered. The sheet behind a torus's near one is further
 * than this, so the nudge does not bring its lines through. One value for every head and row.
 */
export const MESH_DEPTH_BIAS = 0.02;

/**
 * How many cells' depth extent a mesh line is nudged by, at least `MESH_DEPTH_BIAS`: a line lies on its face, and the
 * face sorts on its corners' mean depth, which differs from the line's by up to the face's own depth extent. A coarse
 * grid (a 3 by 4 `ListPlot3D` with `Mesh -> Full`) has faces far larger than the fixed nudge, and seen from above every
 * face's depth is nearly the same, so the line has to win a near tie rather than a gap.
 */
export const MESH_BIAS_CELLS = 1.5;

/** A mesh line on a surface, one segment at a time: each sorts among the faces on its own depth, nudged by `bias`. */
function meshSegments(o: Options, pts: readonly Projected[], bias: number, out: Drawable[]): void {
  const width = typeof o.Thickness === "number" ? o.Thickness : 0.7;
  const opacity = ` stroke-opacity="${n2(typeof o.Opacity === "number" ? o.Opacity : MESH_LINE_OPACITY)}"`;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [a, b] = [pts[k]!, pts[k + 1]!];
    out.push({
      depth: (a[2] + b[2]) / 2 + bias,
      svg: `<path d="M${a[0].toFixed(2)} ${a[1].toFixed(2)}L${b[0].toFixed(2)} ${b[1].toFixed(2)}" stroke="${typeof o.Color === "string" ? o.Color : MESH_LINE_INK}" stroke-width="${n2(width)}"${opacity} stroke-linecap="round" fill="none"/>`,
    });
  }
}

function dots(entry: Entry, at: (p: Triple) => Projected | undefined, out: Drawable[]): void {
  const o = optionsOfBox(entry.node);
  const placed = triples(o.Points).flatMap((p, k) => {
    const q = at(p);
    return q === undefined ? [] : [{ q, color: color(markColor(o)(strings(o.PointColors)[k] ?? "")) }];
  });
  const size = typeof o.PointSize === "number" ? o.PointSize : 3.2;
  if (o.Role === "Marker") {
    // A tracer the eye follows: full strength over the figure, never sorted into it.
    for (const { q } of placed)
      out.push({
        depth: q[2],
        svg:
          `<circle cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${(size * 2.1).toFixed(2)}" fill="${CASING}"/>` +
          `<circle class="notatio-curve-marker" cx="${q[0].toFixed(2)}" cy="${q[1].toFixed(2)}" r="${(size * 1.5).toFixed(2)}" fill="${MARKER}"/>`,
      });
    return;
  }
  // Orthographic, so nearness is the only depth cue: a far dot shrinks and fades.
  const cue = typeof o.DepthCue === "number" ? Math.max(0, Math.min(1, o.DepthCue)) : 0.45;
  const depths = placed.map(({ q }) => q[2]);
  const [lo, hi] = minMax(depths);
  const near = (d: number): number => (hi > lo ? (d - lo) / (hi - lo) : 0.5);
  for (const { q, color } of placed) {
    const k = 1 - cue * (1 - near(q[2]));
    out.push({
      depth: q[2],
      svg: `<circle cx="${n2(q[0])}" cy="${n2(q[1])}" r="${n2(size * k)}" fill="${color}" fill-opacity="${n2(k)}" stroke="${EDGE}" stroke-width="0.5"/>`,
    });
  }
}

function insetSvg(entry: Entry, at: (p: Triple) => Projected | undefined): string {
  const o = optionsOfBox(entry.node);
  const center = numbers(o.Center);
  const text = entry.node[1];
  const q = center?.length === 3 ? at(center as unknown as Triple) : undefined;
  if (q === undefined || typeof text !== "string") return "";
  const anchor = o.Anchor === "Left" ? "start" : "middle";
  return `<text x="${n2(q[0])}" y="${n2(q[1])}" text-anchor="${anchor}" font-size="${n2(typeof o.Size === "number" ? o.Size : 9)}" font-family="ui-monospace, monospace" fill="${FG}" opacity="${n2(typeof o.Opacity === "number" ? o.Opacity : 0.7)}">${esc(text)}</text>`;
}

/** The lines a figure says under itself, which keep the height above them. */
function notesSvg(frame: Graphics3dFrame): string {
  return frame.notes
    .map(
      (note, k) =>
        `<text x="6" y="${n2(frame.fullHeight - 3 - NOTE_LINE * (frame.notes.length - 1 - k))}" font-size="9" font-family="ui-sans-serif, system-ui, sans-serif" fill="${FG}" opacity="0.75">${esc(note)}</text>`,
    )
    .join("");
}

/** The axes' flags, one for each: `Axes -> True` is all three, a list is each its own. */
function axisFlags(o: Options): [boolean, boolean, boolean] {
  return Array.isArray(o.Axes)
    ? ([0, 1, 2].map((k) => (o.Axes as unknown[])[k] === true) as [boolean, boolean, boolean])
    : [o.Axes === true, o.Axes === true, o.Axes === true];
}

/** The title, centered at the top. */
const titleSvg = (frame: Graphics3dFrame): string =>
  typeof frame.options.PlotLabel === "string" && frame.options.PlotLabel
    ? `<text x="${n2(frame.width / 2)}" y="13" text-anchor="middle" font-size="12" font-family="ui-sans-serif, system-ui, sans-serif" fill="${FG}">${esc(frame.options.PlotLabel)}</text>`
    : "";

/** The vertex nearest the pointer, marked and read out; nothing when none is within `HOVER_REACH`. */
function hoverSvg(frame: Graphics3dFrame, hover: readonly [number, number] | undefined): string {
  if (!hover) return "";
  const [hx, hy] = hover;
  let best: { d: number; q: Projected; p: Triple } | undefined;
  const seen = new Set<readonly Triple[]>();
  for (const entry of frame.entries) {
    if (entry.vertices === undefined || seen.has(entry.vertices)) continue;
    seen.add(entry.vertices);
    entry.vertices.forEach((p, k) => {
      const q = frame.at(p);
      if (q === undefined) return;
      const d = Math.hypot(q[0] - hx, q[1] - hy);
      if (best === undefined || d < best.d) best = { d, q, p: entry.vertices![k]! };
    });
  }
  const found = best as { d: number; q: Projected; p: Triple } | undefined;
  if (found === undefined || found.d >= HOVER_REACH) return "";
  return (
    `<circle cx="${n2(found.q[0])}" cy="${n2(found.q[1])}" r="3.5" fill="${BG}" stroke="${ACCENT}" stroke-width="2"/>` +
    `<text x="6" y="${n2(frame.height - 6)}" font-size="10" font-family="ui-monospace, monospace" fill="${FG}" paint-order="stroke" stroke="${BG}" stroke-width="3" stroke-linejoin="round">(${label(found.p[0])}, ${label(found.p[1])}, ${label(found.p[2])})</text>`
  );
}

const description = (o: Options): string => esc(typeof o.Description === "string" ? o.Description : "3-D figure");

/**
 * `box` as SVG, turned to `view` (else to its own `Azimuth`, `Elevation` and `Zoom`). A box this
 * does not know draws as an empty frame, never an error.
 */
export function graphics3dSvg(box: Box, view: Graphics3dView = {}): string {
  const frame = graphics3dFrame(box, view);
  if (frame === undefined)
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 260" role="img" aria-label="3-D figure"></svg>`;
  const { at, cam, entries, options: o } = frame;

  // A complex's vertices are projected once, however many faces share them.
  const shared = new Map<readonly Triple[], (Projected | undefined)[]>();
  const projectedVertices = (vertices: readonly Triple[]): (Projected | undefined)[] => {
    let found = shared.get(vertices);
    if (found === undefined) shared.set(vertices, (found = vertices.map(at)));
    return found;
  };

  // The nudge a mesh line gets scales with the faces it lies on: the mean depth extent of a face of this figure.
  const extents: number[] = [];
  for (const entry of entries) {
    const rings: unknown = entry.node[0] === "Polygon3DBox" ? optionsOfBox(entry.node).Indices : undefined;
    const known = entry.vertices && projectedVertices(entry.vertices);
    if (known === undefined || !Array.isArray(rings)) continue;
    for (const ring of rings) {
      const depths = (numbers(ring) ?? []).flatMap((i) => (known[i] === undefined ? [] : [known[i]![2]]));
      if (depths.length > 0) extents.push(Math.max(...depths) - Math.min(...depths));
    }
  }
  const meshBias = Math.max(MESH_DEPTH_BIAS, MESH_BIAS_CELLS * (extents.length > 0 ? mean(extents) : 0));

  const layers: Record<"under" | "main" | "over", Drawable[]> = { under: [], main: [], over: [] };
  let labels = "";
  for (const entry of entries) {
    const own = optionsOfBox(entry.node);
    const layer = layers[own.Behind === true ? "under" : own.OnTop === true ? "over" : "main"];
    const known = entry.vertices && projectedVertices(entry.vertices);
    switch (entry.node[0]) {
      case "Polygon3DBox":
        polygons(entry, frame, at, known, layer);
        break;
      case "CuboidBox":
        cuboidFaces(entry, frame, at, layer);
        break;
      case "Line3DBox":
        lines(entry, at, known, meshBias, layer);
        break;
      case "Point3DBox":
        dots(entry, at, layer);
        break;
      case "InsetBox":
        labels += insetSvg(entry, at);
        break;
      default:
    }
  }

  const flags = axisFlags(o);
  const axes = flags.some(Boolean) ? axesSvg(cam, flags, frame.range, o) : { edges: "", labels: "" };
  const body =
    axes.edges +
    labels +
    byDepth(layers.under) +
    byDepth(layers.main) +
    layers.over.map((d) => d.svg).join("") +
    axes.labels +
    legendSvg(frame.width, o.PlotLegends) +
    titleSvg(frame) +
    hoverSvg(frame, view.hover);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${frame.width} ${frame.fullHeight}" role="img" aria-label="${description(o)}">${body}${notesSvg(frame)}</svg>`;
}

/**
 * The two SVG layers a drawing that fills in the primitives itself is set between, as whole `<svg>`s of the same
 * viewBox: the second is laid over the first and the drawing's canvas goes between them.
 */
export interface Graphics3dChrome {
  /** Under the drawing: the back edges of the box. It names the figure for a reader of the page. */
  readonly under: string;
  /** Over it: the tick labels, the labels of the figure's own, the legend, the title, the pointer's readout and the notes. */
  readonly over: string;
}

/**
 * The chrome of a frame, projected by the camera the drawing is (`graphics3dFrame`): the SVG of a backend that
 * draws the surfaces itself. `hover` is the pointer, in viewBox units.
 */
export function graphics3dChromeOf(frame: Graphics3dFrame, hover?: readonly [number, number]): Graphics3dChrome {
  const { options: o } = frame;
  const flags = axisFlags(o);
  const axes = flags.some(Boolean) ? axesSvg(frame.cam, flags, frame.range, o) : { edges: "", labels: "" };
  let labels = "";
  for (const entry of frame.entries) if (entry.node[0] === "InsetBox") labels += insetSvg(entry, frame.at);
  const viewBox = `viewBox="0 0 ${frame.width} ${frame.fullHeight}"`;
  return {
    under: `<svg xmlns="http://www.w3.org/2000/svg" ${viewBox} role="img" aria-label="${description(o)}">${axes.edges}</svg>`,
    over: `<svg xmlns="http://www.w3.org/2000/svg" class="graphics-3d-box-over" ${viewBox} aria-hidden="true">${axes.labels + labels + legendSvg(frame.width, o.PlotLegends) + titleSvg(frame) + hoverSvg(frame, hover) + notesSvg(frame)}</svg>`,
  };
}

/** The chrome of `box` turned to `view`; undefined where `box` is not a `Graphics3DBox`. */
export function graphics3dChrome(box: Box, view: Graphics3dView = {}): Graphics3dChrome | undefined {
  const frame = graphics3dFrame(box, view);
  return frame === undefined ? undefined : graphics3dChromeOf(frame, view.hover);
}
