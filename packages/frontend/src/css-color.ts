// The CSS colors a box holds, read as numbers, for a drawer that cannot hand them to a stylesheet (a
// canvas, a shader). The forms the plot code writes are read here: hex, `rgb()`, a few names, `var()` with its
// fallback, `currentColor`, and `color-mix()` in sRGB or OKLab, which is how a gradient mark is kept legible
// (`plot-color.ts`'s `onPage`). Anything else answers undefined, and the page asks the browser.

import { oklabToRgb, rgbToOklab } from "./palettes.ts";

/** Red, green and blue in 0..255, and alpha in 0..1. */
export type Rgba = readonly [number, number, number, number];

/** What the page says a color depends on. */
export interface ColorEnvironment {
  /** The value of a custom property (`--notatio-fg`), or undefined where it is not set. */
  readonly variable: (name: string) => string | undefined;
  /** The text color `currentColor` stands for. */
  readonly current: string;
}

/** Nesting a `var()` may reach before it is taken for a cycle. */
const MAX_DEPTH = 8;

const NAMED: Readonly<Record<string, Rgba>> = {
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  transparent: [0, 0, 0, 0],
};

/** `text` split at the top-level commas (not those inside a parenthesis). */
function splitArguments(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(text.slice(start).trim());
  return out;
}

/** The inside of `name(...)` when `text` is exactly that call. */
function call(text: string, name: string): string | undefined {
  const lower = text.toLowerCase();
  if (!lower.startsWith(`${name}(`) || !text.endsWith(")")) return undefined;
  return text.slice(name.length + 1, -1);
}

const channel = (token: string, whole: number): number | undefined => {
  const v = token.endsWith("%") ? (Number(token.slice(0, -1)) / 100) * whole : Number(token);
  return Number.isFinite(v) ? v : undefined;
};

function hex(text: string): Rgba | undefined {
  const digits = text.slice(1);
  if (!/^[\da-f]+$/i.test(digits) || ![3, 4, 6, 8].includes(digits.length)) return undefined;
  const full =
    digits.length <= 4
      ? digits
          .split("")
          .map((d) => d + d)
          .join("")
      : digits;
  const n = (k: number): number => Number.parseInt(full.slice(2 * k, 2 * k + 2), 16);
  return [n(0), n(1), n(2), full.length === 8 ? n(3) / 255 : 1];
}

function rgb(inside: string): Rgba | undefined {
  const parts = inside.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return undefined;
  const [r, g, b] = parts.slice(0, 3).map((p) => channel(p, 255));
  const a = parts[3] === undefined ? 1 : channel(parts[3], 1);
  if (r === undefined || g === undefined || b === undefined || a === undefined) return undefined;
  return [
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b)),
    Math.max(0, Math.min(1, a)),
  ];
}

/** `color-mix(in <space>, a p%, b q%)`, with CSS's weights: unstated is the rest, and a sum under 100% thins the alpha. */
function mix(inside: string, env: ColorEnvironment, depth: number): Rgba | undefined {
  const [space, ...stops] = splitArguments(inside);
  if (space === undefined || stops.length !== 2) return undefined;
  const kind = /^in\s+(srgb|oklab)$/i.exec(space.trim())?.[1]?.toLowerCase();
  if (kind === undefined) return undefined;
  const parsed = stops.map((stop) => {
    const m = /^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/s.exec(stop.trim());
    const color = m?.[1] === undefined ? undefined : resolveAt(m[1], env, depth + 1);
    return color === undefined ? undefined : { color, weight: m?.[2] === undefined ? undefined : Number(m[2]) };
  });
  if (parsed[0] === undefined || parsed[1] === undefined) return undefined;
  let [p, q] = [parsed[0].weight, parsed[1].weight];
  if (p === undefined && q === undefined) [p, q] = [50, 50];
  else if (p === undefined) p = 100 - q!;
  else if (q === undefined) q = 100 - p;
  const total = p! + q!;
  if (!(total > 0)) return undefined;
  const [wp, wq] = [p! / total, q! / total];
  const [a, b] = [parsed[0].color, parsed[1].color];
  const alpha = a[3] * wp + b[3] * wq;
  // Premultiplied: a transparent color adds none of its own channels.
  const premixed = (k: number, space: (c: Rgba) => readonly number[]): number =>
    alpha === 0 ? 0 : (space(a)[k]! * a[3] * wp + space(b)[k]! * b[3] * wq) / alpha;
  const srgb = (c: Rgba): readonly number[] => [c[0] / 255, c[1] / 255, c[2] / 255];
  const lab = (c: Rgba): readonly number[] => rgbToOklab([c[0] / 255, c[1] / 255, c[2] / 255]);
  const channels =
    kind === "srgb"
      ? [0, 1, 2].map((k) => premixed(k, srgb))
      : oklabToRgb([premixed(0, lab), premixed(1, lab), premixed(2, lab)] as [number, number, number]);
  const [r, g, bl] = channels.map((v) => Math.max(0, Math.min(255, v * 255)));
  return [r!, g!, bl!, alpha * Math.min(1, total / 100)];
}

function resolveAt(css: string, env: ColorEnvironment, depth: number): Rgba | undefined {
  if (depth > MAX_DEPTH) return undefined;
  const text = css.trim();
  if (text === "") return undefined;
  if (text.startsWith("#")) return hex(text);
  const lower = text.toLowerCase();
  if (lower === "currentcolor") return resolveAt(env.current, { ...env, current: "" }, depth + 1);
  const named = NAMED[lower];
  if (named !== undefined) return named;
  const inside = call(text, "rgb") ?? call(text, "rgba");
  if (inside !== undefined) return rgb(inside);
  const mixed = call(text, "color-mix");
  if (mixed !== undefined) return mix(mixed, env, depth);
  const variable = call(text, "var");
  if (variable !== undefined) {
    const comma = variable.indexOf(",");
    const name = (comma < 0 ? variable : variable.slice(0, comma)).trim();
    const fallback = comma < 0 ? undefined : variable.slice(comma + 1);
    const value = env.variable(name);
    return value !== undefined && value.trim() !== ""
      ? resolveAt(value, env, depth + 1)
      : fallback === undefined
        ? undefined
        : resolveAt(fallback, env, depth + 1);
  }
  return undefined;
}

/** `css` as numbers, or undefined where it is a form this does not read. */
export const resolveColor = (css: string, env: ColorEnvironment): Rgba | undefined => resolveAt(css, env, 0);
