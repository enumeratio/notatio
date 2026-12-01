// Where a curve of x is cut (Wolfram's `Exclusions`): at a jump the sampler finds, and at the places a
// reader names. A point after a cut has `cut` set, and the drawing leaves no line between it and the
// one before; a jump is localized so each side runs up to it and the jump stands open.

import type { PlotPoint } from "./plot-box.ts";

/** `Automatic` finds the discontinuities between samples, `None` joins everything, a list cuts at those x. */
export type Exclusions = "automatic" | "none" | readonly number[];

/** Halvings a step is refined by before a change that has not shrunk is taken for a jump: 2^-30 of the step. */
const JUMP_DEPTH = 30;
/** A continuous curve's change over a refined step falls under this share of the step's own change. */
const JUMP_SHRINK = 0.01;
/** A step is worth refining when its slope is this many times that of a neighbor (a Floor step beside flat runs), or it straddles zero toward a pole. */
const JUMP_SLOPE = 2;
/** …and its change is at least this share of the curve's own spread, so rounding noise is not a jump. */
const JUMP_SIZE = 1e-3;
/** A refined step whose values have grown past this many times its ends' is a pole; its flanks are not new points. */
const POLE_GROWTH = 8;
/** Jumps found within one step of the samples, and evaluations all of them may take in one curve. */
const JUMPS_PER_STEP = 8;
const JUMP_EVALUATIONS = 20_000;
/** Where an excluded point is cut from the points beside it, as a share of the domain. */
const EXCLUDED_GAP = 1e-9;

const finite = (p: PlotPoint): boolean => Number.isFinite(p.x) && Number.isFinite(p.y);

/** The spread of a curve's heights, from the 5th to the 95th percentile so a pole's flanks do not set it. */
function spreadOf(points: readonly PlotPoint[]): number {
  const sorted = points
    .filter(finite)
    .map((p) => p.y)
    .toSorted((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  return at(0.95) - at(0.05) || Math.max(Math.abs(sorted[0]!), Math.abs(sorted.at(-1)!));
}

/** What lies between two samples whose change did not shrink as the step was refined. */
interface Found {
  /** Points to put between the two samples, in order. */
  readonly between: PlotPoint[];
  /** The right-hand sample starts a new piece. */
  readonly cutRight: boolean;
}

/**
 * The jumps between samples `a` and `b` of `f`: halve the step toward the half that changes more; a
 * continuous curve's change shrinks with it, and one that does not is a jump (or a pole, when the
 * values have grown). A jump puts the last sample before it and the first after it into the curve,
 * and the steps either side are searched again for another.
 */
function between(
  f: (x: number) => number,
  a: PlotPoint,
  b: PlotPoint,
  size: number,
  budget: { jumps: number; evals: number },
): Found | undefined {
  const first = Math.abs(b.y - a.y);
  if (!(first > size) || budget.jumps <= 0 || budget.evals <= 0) return undefined;
  let [l, r] = [a, b];
  for (let k = 0; k < JUMP_DEPTH; k++) {
    const x = (l.x + r.x) / 2;
    if (!(x > l.x && x < r.x)) break;
    budget.evals--;
    const m = { x, y: f(x) };
    // No value between two that have one: the break is there, and the samples already end at it.
    if (!Number.isFinite(m.y)) return { between: [], cutRight: true };
    const [left, right] = [Math.abs(m.y - l.y), Math.abs(r.y - m.y)];
    if (left >= right) r = m;
    else l = m;
    if (Math.max(left, right) <= JUMP_SHRINK * first) return undefined;
  }
  budget.jumps--;
  if (Math.max(Math.abs(l.y), Math.abs(r.y)) > POLE_GROWTH * Math.max(Math.abs(a.y), Math.abs(b.y), first))
    return { between: [], cutRight: true };
  const before = l === a ? undefined : between(f, a, l, size, budget);
  const after = r === b ? undefined : between(f, r, b, size, budget);
  return {
    between: [
      ...(before?.between ?? []),
      ...(l === a ? [] : [before?.cutRight ? { ...l, cut: true } : l]),
      { ...r, cut: true },
      ...(after?.between ?? []),
    ],
    cutRight: after?.cutRight ?? false,
  };
}

/**
 * `points` (in ascending x) with its jumps cut: the samples the sampler took, and each jump between
 * two of them put in as the ends of its two sides.
 */
export function cutJumps(f: (x: number) => number, points: readonly PlotPoint[]): PlotPoint[] {
  const size = JUMP_SIZE * spreadOf(points);
  const slope = (i: number): number | undefined => {
    const [p, q] = [points[i], points[i + 1]];
    return p && q && finite(p) && finite(q) && q.x > p.x ? Math.abs(q.y - p.y) / (q.x - p.x) : undefined;
  };
  const budget = { jumps: JUMPS_PER_STEP, evals: JUMP_EVALUATIONS };
  const out: PlotPoint[] = [];
  let cutNext = false;
  points.forEach((p, i) => {
    out.push(cutNext ? { ...p, cut: true } : p);
    cutNext = false;
    const q = points[i + 1];
    const here = slope(i);
    if (q === undefined || here === undefined) return;
    const around = Math.min(slope(i - 1) ?? Infinity, slope(i + 1) ?? Infinity);
    // …or it straddles zero with the heights growing toward it from both sides, as at a pole.
    const [before, after] = [points[i - 1], points[i + 2]];
    const toward =
      p.y * q.y < 0 &&
      before !== undefined &&
      after !== undefined &&
      finite(before) &&
      finite(after) &&
      Math.abs(p.y) > Math.abs(before.y) &&
      Math.abs(q.y) > Math.abs(after.y);
    if (!toward && !(here > JUMP_SLOPE * (Number.isFinite(around) ? around : 0))) return;
    budget.jumps = JUMPS_PER_STEP;
    const found = between(f, p, q, size, budget);
    if (found === undefined) return;
    out.push(...found.between);
    cutNext = found.cutRight;
  });
  return out;
}

/** `points` cut at each of `xs`: the curve runs up to the place and starts again just past it. */
export function cutAt(f: (x: number) => number, points: readonly PlotPoint[], xs: readonly number[]): PlotPoint[] {
  if (points.length < 2) return [...points];
  const [lo, hi] = [points[0]!.x, points.at(-1)!.x];
  const gap = EXCLUDED_GAP * (hi - lo);
  let out = [...points];
  for (const c of xs.toSorted((a, b) => a - b)) {
    if (!(c - gap > lo && c + gap < hi)) continue;
    const left = out.filter((p) => p.x < c - gap);
    const right = out.filter((p) => p.x > c + gap);
    out = [...left, { x: c - gap, y: f(c - gap) }, { x: c + gap, y: f(c + gap), cut: true }, ...right];
  }
  return out;
}

/** Clause changes one curve is searched for, and the evaluations of the clause selector all of them may take. */
const SWITCHES_PER_CURVE = 200;
const SWITCH_EVALUATIONS = 20_000;

/**
 * `points` cut where `piece` (the clause a `Piecewise` selects at x) changes between two samples and
 * the value jumps: bisect on the clause to the switch, and cut there when the values either side
 * differ by more than a jump is. A switch the curve crosses continuously stays joined.
 */
export function cutPieces(
  f: (x: number) => number,
  piece: (x: number) => number,
  points: readonly PlotPoint[],
): PlotPoint[] {
  const size = JUMP_SIZE * spreadOf(points);
  const budget = { switches: SWITCHES_PER_CURVE, evals: SWITCH_EVALUATIONS };
  /** The cut inside `(l, r)` (`piece` differs at the ends), then any more past it up to `end`. */
  const search = (l: PlotPoint, r: PlotPoint, end: PlotPoint): PlotPoint[] => {
    const pl = piece(l.x);
    while (budget.evals-- > 0) {
      const x = (l.x + r.x) / 2;
      if (!(x > l.x && x < r.x)) break;
      const px = piece(x);
      if (!Number.isFinite(px)) return [];
      if (px === pl) l = { x, y: Number.NaN };
      else r = { x, y: Number.NaN };
    }
    budget.switches--;
    const [left, right] = [
      { x: l.x, y: f(l.x) },
      { x: r.x, y: f(r.x) },
    ];
    const jumps = finite(left) && finite(right) && Math.abs(right.y - left.y) > size;
    const more = piece(r.x) !== piece(end.x) && budget.switches > 0 ? search(r, end, end) : [];
    return [...(jumps ? [left, { ...right, cut: true }] : []), ...more];
  };
  const out: PlotPoint[] = [];
  points.forEach((p, i) => {
    out.push(p);
    const q = points[i + 1];
    if (q === undefined || q.cut === true || !finite(p) || !finite(q) || budget.switches <= 0) return;
    const [pp, pq] = [piece(p.x), piece(q.x)];
    if (Number.isFinite(pp) && Number.isFinite(pq) && pp !== pq) out.push(...search(p, q, q));
  });
  return out;
}

/** `points` of `f` with the cuts `exclusions` asks for; `piece` is its clause selector, where it has one. */
export function excluded(
  f: (x: number) => number,
  points: PlotPoint[],
  exclusions: Exclusions | undefined,
  piece?: (x: number) => number,
): PlotPoint[] {
  if (exclusions === "none") return points;
  if (exclusions === undefined || exclusions === "automatic") {
    const jumps = cutJumps(f, points);
    return piece === undefined ? jumps : cutPieces(f, piece, jumps);
  }
  return cutAt(f, points, exclusions);
}
