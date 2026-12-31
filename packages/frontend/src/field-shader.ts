// A field plot drawn per pixel: the fragment shader over a unit of `field<k>` functions (`toGlslFields`),
// and the renderer that draws it with its uniforms. The CPU route (`regionPlotBox`, `implicitPlotBox`,
// `densityPlotBox`, `contourPlotBox`) draws the same functions from a grid; this one evaluates them at
// every pixel of the view, so an edge or a color stays sharp at any zoom. Fills and edges are the same
// paints (`regionPaints`), composited the same way (`ColorMixing -> Normal`); a value's color and a
// contour line's are read from a ramp the CPU route's own scale filled (`densityScale`, `contourScale`).
// A unit is compute-engine's real GLSL (`toGlslFields`), or the real part of a complex expression over
// the analytic kernels (`complexFieldUnit`), whose literals are the block's `p`.

import { withGLSL } from "@notatio/analytic/shader";
import { type ComplexGLSL, MAX_SLOTS } from "@notatio/ce-patches/glsl-complex";
import { PORTRAIT_VALUE, type RegionGLSL } from "./complex-region.ts";
import { type Df64Mode, withDf64 } from "./df64-selftest.ts";
import type { Gpu } from "./gpu.ts";
import { hexToRgb } from "./palettes.ts";
import { compileProgram, drawFullScreen, GLSL_HEADER, useParams } from "./webgl.ts";

/** Most functions one shader draws; a plot of more takes the CPU route. */
export const MAX_FIELDS = 8;
/** Most free names (a `Manipulate`'s wildcards) a shader reads as uniforms. */
export const MAX_PARAMS = 16;
/** Most contour levels a shader's bands lie between or its lines are drawn at; a plot of more takes the CPU route. */
export const MAX_LEVELS = 64;
/** Most colors a ramp holds: a texture's row. */
export const MAX_RAMP = 2048;

/** What a field shader draws from its unit. */
export interface FieldShaderSpec {
  /**
   * `regions`: each function is a margin, filled where positive. `curves`: each is drawn where zero.
   * `density`: the one function's value is colored by its place in a range. `bands`: by the contour
   * levels at or under it. `contours`: a line is drawn where the value is on a contour level.
   */
  readonly kind: "regions" | "curves" | "density" | "bands" | "contours";
  /** How many functions are drawn: `field0` … `field<count - 1>`. */
  readonly count: number;
  /** How many trailing arguments each function takes. */
  readonly params: number;
  /** Whether `field<count>` is a `RegionFunction`'s margin, outside which nothing is drawn. */
  readonly mask: boolean;
  /** `bands`: whether each level's line is drawn over the bands. */
  readonly lines?: boolean;
}

/** Whether a shader of `spec` draws a line at each contour level. */
const linedOf = (spec: FieldShaderSpec): boolean =>
  spec.kind === "contours" || (spec.kind === "bands" && spec.lines === true);

// The block stands before the unit: a complex unit reads its literals and `shape.w` from it.
const BLOCK = /* glsl */ `
uniform Prm {
  vec4 view;  // the canvas's x0, y0, x1, y1
  vec4 shape; // the canvas's width and height in px, then a contour line's opacity, then 1.0 (a complex unit's dfOne)
  vec4 k[${MAX_PARAMS / 4}];
  vec4 fill[${MAX_FIELDS}]; // color, opacity
  vec4 edge[${MAX_FIELDS}]; // color, width in px (0: none)
  vec4 scale; // a value plot's range (least, most), then its count of levels, then a contour line's width in px
  vec4 level[${MAX_LEVELS / 4}];
  vec4 p[${MAX_SLOTS}]; // a complex unit's literals
} prm;
`;

const HOST = /* glsl */ `
RAMP
out vec4 fragColor;

// The share of the pixel where m is positive: m over its change across the pixel, about one half.
float cover(float m) {
  float w = fwidth(m);
  if (!(m == m) || !(w == w)) { return 0.0; }
  return clamp(m / max(w, 1e-30) + 0.5, 0.0, 1.0);
}

// How much of the pixel a line of 'px' along m = 0 covers: the distance to the zero set, in pixels.
float stroke(float m, float px) {
  float w = fwidth(m);
  if (!(m == m) || !(w == w) || px <= 0.0) { return 0.0; }
  float d = abs(m) / max(w, 1e-30);
  return 1.0 - smoothstep(0.5 * px - 0.5, 0.5 * px + 0.5, d);
}

// How much of the pixel a line of 'px' along m = 0 covers, g being the length of m's gradient in pixels: m over
// g is the distance to the line, whichever way it runs. Where m is flat (or g has no value) there is no line, as
// the grid draws none through a patch that lies on the level.
float strokeBy(float m, float g, float px) {
  if (!(m == m) || !(g > 0.0 && g < 3.0e38) || px <= 0.0) { return 0.0; }
  return 1.0 - smoothstep(0.5 * px - 0.5, 0.5 * px + 0.5, abs(m) / g);
}

// The share of the pixel where m is positive, w being m's change across the pixel: where m is flat (or w
// has no value) the pixel is wholly in or out, and in at zero, as the grid counts a value on a level.
float coverBy(float m, float w) {
  return w > 0.0 && w < 3.0e38 ? clamp(m / w + 0.5, 0.0, 1.0) : (m >= 0.0 ? 1.0 : 0.0);
}

// 'top' over 'under', both premultiplied.
vec4 over(vec4 under, vec3 color, float alpha) {
  return vec4(color * alpha, alpha) + under * (1.0 - alpha);
}

void main() {
  vec2 uv = gl_FragCoord.xy / prm.shape.xy;
  float x = mix(prm.view.x, prm.view.z, uv.x);
  float y = mix(prm.view.y, prm.view.w, uv.y);
  vec4 color = vec4(0.0);
BODY
  fragColor = color;
}
`;

/** The arguments of a call to a field: the point, then the parameters from their slots. */
const callOf = (k: number, params: number): string =>
  `field${k}(${["x", "y", ...Array.from({ length: params }, (_, p) => `prm.k[${p >> 2}][${p & 3}]`)].join(", ")})`;

/** The complete fragment shader for `unit` (`toGlslFields`' functions), drawn as `spec` says. */
export function fieldShader(unit: string, spec: FieldShaderSpec): string {
  const lines: string[] = [];
  const valued = spec.kind === "density" || spec.kind === "bands" || spec.kind === "contours";
  if (spec.mask) {
    lines.push(`  float inside = ${callOf(spec.count, spec.params)};`);
    // Inside is where the margin is positive, as the CPU masks its grid: zero and NaN are outside.
    lines.push("  if (!(inside == inside && inside != 0.0)) { inside = -1e-30; }");
  }
  if (valued) lines.push(...valueLines(spec));
  else for (let k = 0; k < spec.count; k++) lines.push(`  float m${k} = ${callOf(k, spec.params)};`);
  // Fills first, in order, then the edges over them: as the CPU box orders its marks.
  if (spec.kind === "regions")
    for (let k = 0; k < spec.count; k++) {
      const margin = spec.mask ? `min(m${k}, inside)` : `m${k}`;
      lines.push(`  color = over(color, prm.fill[${k}].rgb, prm.fill[${k}].a * cover(${margin}));`);
    }
  for (let k = 0; !valued && k < spec.count; k++) {
    // An edge stops at the mask: the mask's own edge is not a boundary of the region.
    const shown = spec.mask ? ` * step(0.0, inside)` : "";
    lines.push(`  color = over(color, prm.edge[${k}].rgb, stroke(m${k}, prm.edge[${k}].a)${shown});`);
  }
  const ramp = valued ? "uniform highp sampler2D ramp; // a value plot's colors, in one row" : "";
  return GLSL_HEADER + BLOCK + unit + HOST.replace("RAMP", ramp).replace("BODY", lines.join("\n"));
}

/** The body of a value plot: the function's value at the pixel, colored from the ramp. */
function valueLines(spec: FieldShaderSpec): string[] {
  const lines = [`  float v = ${callOf(0, spec.params)};`];
  const finite = "v == v && abs(v) < 3.0e38";
  if (spec.kind === "contours") lines.push("  int levels = int(prm.scale.z);");
  else if (spec.kind === "density")
    lines.push(
      // 'normalize': the value's place in the range, a range of no width the middle; then the nearest color.
      "  float t = prm.scale.y > prm.scale.x ? clamp((v - prm.scale.x) / (prm.scale.y - prm.scale.x), 0.0, 1.0) : 0.5;",
      "  float last = float(textureSize(ramp, 0).x - 1);",
      "  vec3 paint = texelFetch(ramp, ivec2(int(floor(t * last + 0.5)), 0), 0).rgb;",
    );
  else
    lines.push(
      // The band over k levels is the ramp's k-th color; a level's edge is shared out by its cover of the pixel.
      "  float w = fwidth(v);",
      "  vec3 paint = texelFetch(ramp, ivec2(0, 0), 0).rgb;",
      "  int levels = int(prm.scale.z);",
      `  for (int k = 0; k < ${MAX_LEVELS}; k++) {`,
      "    if (k >= levels) { break; }",
      "    paint = mix(paint, texelFetch(ramp, ivec2(k + 1, 0), 0).rgb, coverBy(v - prm.level[k >> 2][k & 3], w));",
      "  }",
    );
  if (spec.kind !== "contours")
    lines.push(
      // A value that is not finite leaves its pixel clear, as its cell is; so does the mask's outside.
      `  float shown = ${finite} ? ${spec.mask ? "cover(inside)" : "1.0"} : 0.0;`,
      "  color = vec4(paint * shown, shown);",
    );
  if (linedOf(spec))
    lines.push(
      // A pixel is on a level's line where the value crosses the level within half of 'px' of it: the distance to
      // the crossing is the value's distance from the level over its gradient's length. The lines' colors follow
      // the bands' in the ramp, one a level; a line stops at the mask and where the value is not finite.
      "  float slope = length(vec2(dFdx(v), dFdy(v)));",
      `  float lined = ${finite} ? ${spec.mask ? "step(0.0, inside)" : "1.0"} : 0.0;`,
      `  int first = ${spec.kind === "bands" ? "levels + 1" : "0"};`,
      `  for (int k = 0; k < ${MAX_LEVELS}; k++) {`,
      "    if (k >= levels) { break; }",
      "    float on = strokeBy(v - prm.level[k >> 2][k & 3], slope, prm.scale.w);",
      "    vec4 ink = texelFetch(ramp, ivec2(first + k, 0), 0);",
      // A hidden line's color is clear.
      "    color = over(color, ink.rgb, ink.a * prm.shape.z * on * lined);",
      "  }",
    );
  return lines;
}

/**
 * The real part of a complex expression as a field shader's unit: `field0(x, y)` is `emitted` at x + i y, with
 * no value where its kernels cannot vouch for one. `variable` is the name `emitted` was written over. With
 * `region`, a `RegionFunction` whose literals follow `emitted`'s (`regionGLSL`), `field1` is its margin there, the
 * spec's mask. The unit's literals are `emitted.literals`, then `region.literals` (`FieldRenderer.setFields`).
 */
export const complexFieldUnit = (
  emitted: ComplexGLSL,
  variable: string,
  df64: Df64Mode = "plain",
  region?: RegionGLSL,
): string => {
  const field = (k: number, body: readonly string[], value: string): string[] => [
    `float field${k}(float fieldRe, float fieldIm) {`,
    "  uncertain = 0.0;",
    "  dfOne = prm.shape.w;",
    `  vec2 ${variable} = vec2(fieldRe, fieldIm);`,
    ...body,
    `  float fieldValue = ${value};`,
    "  return uncertain > 0.5 ? uintBitsToFloat(0x7fc00000u) : fieldValue;",
    "}",
    "",
  ];
  const margin =
    region === undefined
      ? []
      : field(
          1,
          [
            ...(region.usesValue ? [`  vec2 ${PORTRAIT_VALUE} = ${emitted.code};`] : []),
            ...region.gaps.map((gap, k) => `  float regionGap${k} = ${gap};`),
          ],
          region.code,
        );
  return withDf64(withGLSL([...field(0, [], `(${emitted.code}).x`), ...margin].join("\n")), df64);
};

/** A value plot's colors and what places a value among them. */
export interface FieldScale {
  /** `density`: the colors from the range's least value to its most, evenly. `bands`: one per band, from the lowest. */
  readonly colors: readonly string[];
  /** `density`: the values the first and last colors stand at. */
  readonly range?: readonly [number, number];
  /** `bands`, `contours`: the contour levels, rising. */
  readonly levels?: readonly number[];
  /**
   * Each level's line, where lines are drawn: its color (`null`: a line over bands that is hidden), and the opacity
   * they share. Their width is the paints'. A color is CSS as a page draws it, which `paintsOnPage` reads as
   * `#rrggbb` before a frame.
   */
  readonly lines?: { readonly colors: readonly (string | null)[]; readonly opacity: number };
}

/** The colors of a scale's ramp, in the order its shader reads them: the value's colors, then the lines'. */
export const rampColors = (scale: FieldScale): readonly (string | null)[] =>
  scale.lines === undefined ? scale.colors : [...scale.colors, ...scale.lines.colors];

/** How a field shader's functions are painted, in order. */
export interface FieldPaints {
  /** `regions`: each fill's color and opacity. */
  readonly fills?: readonly { readonly color: string; readonly opacity: number }[];
  /** Each edge's color (`null`: none), and the width they and a scale's lines share, in px. */
  readonly edges: readonly (string | null)[];
  readonly width: number;
  /** `density`, `bands`, `contours`: the value's colors and its levels' lines. */
  readonly scale?: FieldScale;
}

/**
 * `paints` with its lines' colors as `#rrggbb`, which a frame is drawn from: `hexOf` reads each CSS color where the
 * page stands (its foreground, which a level's own color is mixed toward).
 */
export function paintsOnPage(paints: FieldPaints, hexOf: (css: readonly string[]) => readonly string[]): FieldPaints {
  const lines = paints.scale?.lines;
  if (paints.scale === undefined || lines === undefined) return paints;
  const hex = hexOf(lines.colors.filter((color) => color !== null))[Symbol.iterator]();
  const colors = lines.colors.map((color) => (color === null ? null : (hex.next().value as string)));
  return { ...paints, scale: { ...paints.scale, lines: { ...lines, colors } } };
}

/** The plane a canvas shows: its edges, left to right and bottom to top. */
export interface FieldView {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}

const VIEW_OFFSET = 0;
const SHAPE_OFFSET = 4;
const PARAMS_OFFSET = 8;
const FILL_OFFSET = PARAMS_OFFSET + MAX_PARAMS;
const EDGE_OFFSET = FILL_OFFSET + MAX_FIELDS * 4;
const SCALE_OFFSET = EDGE_OFFSET + MAX_FIELDS * 4;
const LEVEL_OFFSET = SCALE_OFFSET + 4;
const SLOTS_OFFSET = LEVEL_OFFSET + MAX_LEVELS;
const UNIFORM_FLOATS = SLOTS_OFFSET + MAX_SLOTS * 4;

/** The `Prm` block for one frame; `literals` are a complex unit's, in slot order. */
export function fieldUniform(
  view: FieldView,
  width: number,
  height: number,
  params: readonly number[],
  paints: FieldPaints,
  literals: ComplexGLSL["literals"] = [],
): Float32Array {
  const f = new Float32Array(UNIFORM_FLOATS);
  f.set([view.x[0], view.y[0], view.x[1], view.y[1]], VIEW_OFFSET);
  f.set([width, height, paints.scale?.lines?.opacity ?? 0, 1], SHAPE_OFFSET);
  for (const [k, literal] of literals.slice(0, MAX_SLOTS).entries()) f.set(literal, SLOTS_OFFSET + 4 * k);
  f.set(params.slice(0, MAX_PARAMS), PARAMS_OFFSET);
  for (const [k, fill] of (paints.fills ?? []).slice(0, MAX_FIELDS).entries())
    f.set([...hexToRgb(fill.color), fill.opacity], FILL_OFFSET + 4 * k);
  for (const [k, edge] of paints.edges.slice(0, MAX_FIELDS).entries())
    if (edge !== null) f.set([...hexToRgb(edge), paints.width], EDGE_OFFSET + 4 * k);
  const levels = (paints.scale?.levels ?? []).slice(0, MAX_LEVELS);
  const lineWidth = paints.scale?.lines === undefined ? 0 : paints.width;
  f.set([...(paints.scale?.range ?? [0, 0]), levels.length, lineWidth], SCALE_OFFSET);
  f.set(levels, LEVEL_OFFSET);
  return f;
}

/** A ramp's colors as the bytes of its texture's one row: each opaque, and clear where there is none. */
export function rampBytes(colors: readonly (string | null)[]): Uint8Array {
  const bytes = new Uint8Array(4 * colors.length);
  for (const [k, color] of colors.entries())
    if (color !== null) bytes.set([...hexToRgb(color).map((c) => Math.round(c * 255)), 255], 4 * k);
  return bytes;
}

/** Whether a plot of `count` functions over `params` free names fits one shader. */
export const fitsFieldShader = (count: number, params: number, mask: boolean): boolean =>
  count >= 1 && count + (mask ? 1 : 0) <= MAX_FIELDS && params <= MAX_PARAMS;

/**
 * Draws field shaders on the page's shared WebGL2 context and copies each frame to a 2-D canvas, so
 * a page of plots takes one context, not one each.
 */
export class FieldRenderer {
  #gl: WebGL2RenderingContext;
  #uniform: WebGLBuffer;
  #program: WebGLProgram | undefined;
  /** The current unit's literals, where it is a complex one. */
  #literals: ComplexGLSL["literals"] = [];
  #ramp: WebGLTexture | undefined;
  /** The scale whose colors `#ramp` holds. */
  #ramped: FieldScale | undefined;

  constructor(gpu: Gpu) {
    this.#gl = gpu.gl;
    this.#uniform = gpu.gl.createBuffer();
  }

  /**
   * Point the renderer at a unit. False when its shader does not compile: the plot keeps its CPU
   * drawing. A unit seen before costs nothing (`compileProgram`), so a wildcard moving never compiles.
   * `literals` are a complex unit's (`complexFieldUnit`).
   */
  setFields(unit: string, spec: FieldShaderSpec, literals: ComplexGLSL["literals"] = []): boolean {
    this.#literals = literals;
    this.#program = compileProgram(this.#gl, fieldShader(unit, spec));
    return this.#program !== undefined;
  }

  /**
   * Draw one frame of the current unit over `view`, filling `target`'s canvas. False when nothing was
   * drawn (the context is lost, or the canvas has no pixels).
   */
  render(target: CanvasRenderingContext2D, view: FieldView, params: readonly number[], paints: FieldPaints): boolean {
    const gl = this.#gl;
    const { width, height } = target.canvas;
    if (!this.#program || gl.isContextLost() || width < 1 || height < 1) return false;
    // The shared surface only grows; a frame is drawn in its lower left corner.
    const surface = gl.canvas;
    if (surface.width < width) surface.width = width;
    if (surface.height < height) surface.height = height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    useParams(gl, this.#program, this.#uniform, fieldUniform(view, width, height, params, paints, this.#literals));
    if (paints.scale !== undefined && !this.#bindRamp(paints.scale)) return false;
    drawFullScreen(gl);
    gl.bindTexture(gl.TEXTURE_2D, null);
    target.clearRect(0, 0, width, height);
    target.drawImage(surface, 0, surface.height - height, width, height, 0, 0, width, height);
    return true;
  }

  /** Bind `scale`'s ramp to the program's sampler, filling the texture when the scale is new. False past a row's length. */
  #bindRamp(scale: FieldScale): boolean {
    const gl = this.#gl;
    const colors = rampColors(scale);
    if (colors.length < 1 || colors.length > Math.min(MAX_RAMP, gl.getParameter(gl.MAX_TEXTURE_SIZE))) return false;
    this.#ramp ??= gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#ramp);
    if (this.#ramped !== scale) {
      // The bytes go up as they are: a context shared with other drawers may have left these set.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, colors.length, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rampBytes(colors));
      // One color per texel, read by index: no filtering, no mip levels.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.#ramped = scale;
    }
    gl.uniform1i(gl.getUniformLocation(this.#program!, "ramp"), 0);
    return true;
  }
}
