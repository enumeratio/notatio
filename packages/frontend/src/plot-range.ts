// What the 2-D curve plots (Plot, ParametricPlot, PolarPlot, ListPlot, ListLinePlot) share about
// their window: which samples set the automatic `PlotRange`, the padding around it, the ticks of a
// log axis, and how wide an axis' numbers are. One place, so no head keeps its own rule.

/** The Tukey fence, in interquartile ranges beyond the quartiles, past which a pole's flank is an outlier. */
const FENCE = 3;
/** A run is a pole only if it reaches past the fence by this many fence widths (the peak of sin(x)/x beside its gap at 0 is not). */
const POLE_REACH = 1;

/**
 * The window of a surface's heights for `PlotRange -> Automatic`: the heights inside the Tukey fence, so a pole's tower
 * is cut and the rest sets the window. A grid has no order to read a pole by, so every height counts alike.
 */
export function fenceWindow(values: readonly number[]): [number, number] {
  const finite = values.filter(Number.isFinite).toSorted((a, b) => a - b);
  if (finite.length === 0) return [Infinity, -Infinity];
  const at = (p: number): number => finite[Math.min(finite.length - 1, Math.floor(p * finite.length))]!;
  const [q1, q3] = [at(0.25), at(0.75)];
  const iqr = q3 - q1;
  if (!(iqr > 0)) return [finite[0]!, finite.at(-1)!];
  return [Math.max(finite[0]!, q1 - FENCE * iqr), Math.min(finite.at(-1)!, q3 + FENCE * iqr)];
}

/** The share of a plot's range left clear around it when `PlotRangePadding` gives none. */
export const RANGE_PADDING = 0.06;

/** The `p` quantile of `values` where each stands for `weights` of the domain. */
function weightedQuantile(values: readonly number[], weights: readonly number[], p: number): number {
  const order = values.map((_, i) => i).toSorted((a, b) => values[a]! - values[b]!);
  const total = weights.reduce((a, b) => a + b, 0);
  let run = 0;
  for (const i of order) {
    run += weights[i]!;
    if (run >= p * total) return values[i]!;
  }
  return values[order.at(-1)!]!;
}

/**
 * How much of a curve's domain each sample stands for: half the gap to each neighbor. A sampler
 * crowds its samples at a pole, so counting them one each would take the pole for the bulk.
 * Undefined where `xs` does not run one way (a parametric curve), and then each counts alike.
 */
export function sampleWeights(xs: readonly number[]): number[] | undefined {
  const ok = xs.filter(Number.isFinite);
  if (ok.length !== xs.length || xs.length < 2) return undefined;
  const up = xs.every((x, i) => i === 0 || x >= xs[i - 1]!);
  const down = xs.every((x, i) => i === 0 || x <= xs[i - 1]!);
  if (!up && !down) return undefined;
  return xs.map((x, i) => Math.abs((xs[Math.min(i + 1, xs.length - 1)]! - xs[Math.max(i - 1, 0)]!) / 2) || 0);
}

/** One series' heights in scaled space, in order, with `NaN` where it has no value. */
export interface RangeSeries {
  readonly values: readonly number[];
  /** Given data, or dots at chosen places: nothing in it is a pole, so every value is kept. */
  readonly whole: boolean;
  /** What each value stands for of the domain (`sampleWeights`); each counts alike when left out. */
  readonly weights?: readonly number[] | undefined;
}

/**
 * The heights that set a plot's automatic window (Wolfram's `PlotRange -> Automatic`: outlying points
 * are dropped, `All` keeps every one). A sampled curve's outliers are its poles' flanks: a run of
 * samples past the Tukey fence of the plot's heights that sits against a break (no value, or
 * the far side of the pole). A run that ends at the curve's own end is not a pole but growth
 * (`Exp` to 20), and a peak with the bulk on both sides of it that is not a break (a narrow
 * Gaussian) stays. Past the fence, the rest of the curve sets the window.
 */
export function windowValues(series: readonly RangeSeries[], all = false): number[] {
  const finite = (v: number): boolean => Number.isFinite(v);
  const sampled = series.filter((s) => !s.whole);
  const curved = sampled.flatMap((s) => s.values.filter(finite));
  const everything = series.flatMap((s) => s.values.filter(finite));
  if (all || curved.length < 4) return everything;
  const weights = sampled.flatMap((s) => s.values.flatMap((v, i) => (finite(v) ? [s.weights?.[i] ?? 1] : [])));
  const [q1, q3] = [weightedQuantile(curved, weights, 0.25), weightedQuantile(curved, weights, 0.75)];
  const iqr = q3 - q1;
  if (!(iqr > 0)) return everything;
  const [lo, hi] = [q1 - FENCE * iqr, q3 + FENCE * iqr];
  const side = (v: number): -1 | 0 | 1 => (v > hi ? 1 : v < lo ? -1 : 0);
  const kept: number[] = [];
  for (const s of series) {
    const v = s.values;
    if (s.whole) {
      kept.push(...v.filter(finite));
      continue;
    }
    for (let i = 0; i < v.length;) {
      if (!finite(v[i]!)) {
        i++;
        continue;
      }
      const here = side(v[i]!);
      if (here === 0) {
        kept.push(v[i]!);
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < v.length && finite(v[j + 1]!) && side(v[j + 1]!) === here) j++;
      // Against a break: a gap, or the far side of the pole.
      const breaks = (at: number): boolean => at >= 0 && at < v.length && (!finite(v[at]!) || side(v[at]!) === -here);
      // A pole runs off by more than the fence's own width; a finite peak beside a gap (sin(x)/x at 0) stays.
      const reach = Math.max(...v.slice(i, j + 1).map((x) => Math.abs(x - (here > 0 ? hi : lo))));
      if (!((breaks(i - 1) || breaks(j + 1)) && reach > POLE_REACH * (hi - lo))) kept.push(...v.slice(i, j + 1));
      i = j + 1;
    }
  }
  return kept.length > 0 ? kept : everything;
}

/** `[lo, hi]` with `fraction` of its span added on each side; a single value widens by one each way. */
export function paddedWindow(lo: number, hi: number, fraction = RANGE_PADDING): [number, number] {
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const pad = (hi - lo) * fraction;
  return [lo - pad, hi + pad];
}

// ── Numbers on an axis ──────────────────────────────────────────────────────────────────────

/** An axis number's width as a share of its font size, in the monospace face ticks are set in. */
const CHAR_WIDTH = 0.62;
/** The gap between an axis' numbers and the axis, and the room kept past the widest, in px. */
const LABEL_GAP = 4;
const LABEL_ROOM = 3;

/** The px a tick label of `text` takes at `size`. */
export const labelWidth = (text: string, size = 10): number => Math.ceil(text.length * CHAR_WIDTH * size);

/** The left margin that holds every label of `texts` whole, at least `floor` px. */
export function leftMarginFor(texts: readonly string[], floor: number, size = 10): number {
  return Math.max(floor, ...texts.map((t) => labelWidth(t, size) + LABEL_GAP + LABEL_ROOM));
}

/**
 * The left and right margins that keep every x label whole. Labels are centred on their tick, which
 * stands at `fraction` (0 to 1) across the plot area, so the one at an end hangs half its width past
 * the area. `left` and `right` are the margins already needed.
 */
export function xMarginsFor(
  labels: readonly { readonly text: string; readonly fraction: number }[],
  width: number,
  left: number,
  right: number,
  size = 10,
): [number, number] {
  let [mL, mR] = [left, right];
  // Each margin moves the other's ticks, so settle in a few passes.
  for (let pass = 0; pass < 3; pass++) {
    for (const { text, fraction: f } of labels) {
      const half = labelWidth(text, size) / 2;
      // Right edge mL + f(width - mL - mR) + half <= width; left edge of the same label >= 0.
      if (f > 0) mR = Math.max(mR, (mL + f * (width - mL) + half - width) / f);
      if (f < 1) mL = Math.max(mL, (half - f * (width - mR)) / (1 - f));
    }
  }
  return [Math.ceil(mL), Math.ceil(mR)];
}

/** A log axis' ticks over the values `[lo, hi]` (not their logs): where a number is labeled, and where a minor tick stands. */
export interface LogTicks {
  readonly major: number[];
  readonly minor: number[];
}

/** The most labels a log axis carries. */
const LOG_LABELS = 7;

/**
 * Ticks for a log axis: a label at each power of ten across a wide range; across a narrow one (a
 * decade or two) at 1, 2 and 5 times a power; with minor ticks at 2 to 9 times a power between them.
 * The same from any base: the values are the axis' own, not its logs.
 */
export function logTicks(lo: number, hi: number): LogTicks {
  if (!(lo > 0) || !(hi > lo) || !Number.isFinite(hi)) return { major: [], minor: [] };
  const [d0, d1] = [Math.floor(Math.log10(lo)), Math.ceil(Math.log10(hi))];
  const within = (v: number): boolean => v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9);
  const at = (mantissas: readonly number[]): number[] => {
    const out: number[] = [];
    for (let d = d0; d <= d1; d++) for (const m of mantissas) out.push(Number((m * 10 ** d).toPrecision(12)));
    return out.filter(within);
  };
  const decades = d1 - d0;
  // Every `step`th power of ten when there are more than the axis can label.
  const step = Math.max(1, Math.ceil(decades / (LOG_LABELS - 1)));
  let major = at([1]).filter((v) => (Math.round(Math.log10(v)) - d0) % step === 0);
  if (decades <= 2 || major.length < 2) major = at([1, 2, 5]);
  if (major.length < 2)
    major = at([1, 2, 3, 4, 5, 6, 7, 8, 9]).filter((v, k, all) => k % Math.ceil(all.length / 5) === 0);
  const minor = step > 1 ? [] : at([1, 2, 3, 4, 5, 6, 7, 8, 9]).filter((v) => !major.includes(v));
  return { major, minor };
}
