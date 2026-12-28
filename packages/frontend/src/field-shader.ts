// A field plot drawn per pixel: the fragment shader over a unit of `field<k>` functions (`toGlslFields`),
// and the renderer that draws it with its uniforms. The CPU route (`regionPlotBox`, `implicitPlotBox`,
// `densityPlotBox`, `contourPlotBox`) draws the same functions from a grid; this one evaluates them at
// every pixel of the view, so an edge or a color stays sharp at any zoom. Fills and edges are the same
// paints (`regionPaints`), composited the same way (`ColorMixing -> Normal`); a value's color is read
// from a ramp the CPU route's own scale filled (`densityScale`, `contourScale`).

import type { Gpu } from "./gpu.ts";
import { hexToRgb } from "./palettes.ts";
import { compileProgram, drawFullScreen, GLSL_HEADER, useParams } from "./webgl.ts";

/** Most functions one shader draws; a plot of more takes the CPU route. */
export const MAX_FIELDS = 8;
/** Most free names (a `Manipulate`'s wildcards) a shader reads as uniforms. */
export const MAX_PARAMS = 16;
/** Most contour levels a shader's bands lie between; a plot of more takes the CPU route. */
export const MAX_LEVELS = 64;
/** Most colors a ramp holds: a texture's row. */
export const MAX_RAMP = 2048;

/** What a field shader draws from its unit. */
export interface FieldShaderSpec {
  /**
   * `regions`: each function is a margin, filled where positive. `curves`: each is drawn where zero.
   * `density`: the one function's value is colored by its place in a range. `bands`: by the contour
   * levels at or under it.
   */
  readonly kind: "regions" | "curves" | "density" | "bands";
  /** How many functions are drawn: `field0` … `field<count - 1>`. */
  readonly count: number;
  /** How many trailing arguments each function takes. */
  readonly params: number;
  /** Whether `field<count>` is a `RegionFunction`'s margin, outside which nothing is drawn. */
  readonly mask: boolean;
}

const HOST = /* glsl */ `
uniform Prm {
  vec4 view;  // the canvas's x0, y0, x1, y1
  vec4 shape; // the canvas's width and height in px, then two unused
  vec4 k[${MAX_PARAMS / 4}];
  vec4 fill[${MAX_FIELDS}]; // color, opacity
  vec4 edge[${MAX_FIELDS}]; // color, width in px (0: none)
  vec4 scale; // a value plot's range (least, most), then its count of levels, then one unused
  vec4 level[${MAX_LEVELS / 4}];
} prm;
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
  const valued = spec.kind === "density" || spec.kind === "bands";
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
  return GLSL_HEADER + unit + HOST.replace("RAMP", ramp).replace("BODY", lines.join("\n"));
}

/** The body of a value plot: the function's value at the pixel, colored from the ramp. */
function valueLines(spec: FieldShaderSpec): string[] {
  const lines = [`  float v = ${callOf(0, spec.params)};`];
  if (spec.kind === "density")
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
  lines.push(
    // A value that is not finite leaves its pixel clear, as its cell is; so does the mask's outside.
    `  float shown = v == v && abs(v) < 3.0e38 ? ${spec.mask ? "cover(inside)" : "1.0"} : 0.0;`,
    "  color = vec4(paint * shown, shown);",
  );
  return lines;
}

/** A value plot's colors and what places a value among them. */
export interface FieldScale {
  /** `density`: the colors from the range's least value to its most, evenly. `bands`: one per band, from the lowest. */
  readonly colors: readonly string[];
  /** `density`: the values the first and last colors stand at. */
  readonly range?: readonly [number, number];
  /** `bands`: the contour levels, rising. */
  readonly levels?: readonly number[];
}

/** How a field shader's functions are painted, in order. */
export interface FieldPaints {
  /** `regions`: each fill's color and opacity. */
  readonly fills?: readonly { readonly color: string; readonly opacity: number }[];
  /** Each edge's color (`null`: none), and the width they share, in px. */
  readonly edges: readonly (string | null)[];
  readonly width: number;
  /** `density`, `bands`: the value's colors. */
  readonly scale?: FieldScale;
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
const UNIFORM_FLOATS = LEVEL_OFFSET + MAX_LEVELS;

/** The `Prm` block for one frame. */
export function fieldUniform(
  view: FieldView,
  width: number,
  height: number,
  params: readonly number[],
  paints: FieldPaints,
): Float32Array {
  const f = new Float32Array(UNIFORM_FLOATS);
  f.set([view.x[0], view.y[0], view.x[1], view.y[1]], VIEW_OFFSET);
  f.set([width, height], SHAPE_OFFSET);
  f.set(params.slice(0, MAX_PARAMS), PARAMS_OFFSET);
  for (const [k, fill] of (paints.fills ?? []).slice(0, MAX_FIELDS).entries())
    f.set([...hexToRgb(fill.color), fill.opacity], FILL_OFFSET + 4 * k);
  for (const [k, edge] of paints.edges.slice(0, MAX_FIELDS).entries())
    if (edge !== null) f.set([...hexToRgb(edge), paints.width], EDGE_OFFSET + 4 * k);
  const levels = (paints.scale?.levels ?? []).slice(0, MAX_LEVELS);
  f.set([...(paints.scale?.range ?? [0, 0]), levels.length], SCALE_OFFSET);
  f.set(levels, LEVEL_OFFSET);
  return f;
}

/** A ramp's colors as the bytes of its texture's one row, opaque. */
export function rampBytes(colors: readonly string[]): Uint8Array {
  const bytes = new Uint8Array(4 * colors.length).fill(255);
  for (const [k, color] of colors.entries())
    bytes.set(
      hexToRgb(color).map((c) => Math.round(c * 255)),
      4 * k,
    );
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
  #ramp: WebGLTexture | undefined;
  /** The colors `#ramp` holds. */
  #ramped: readonly string[] | undefined;

  constructor(gpu: Gpu) {
    this.#gl = gpu.gl;
    this.#uniform = gpu.gl.createBuffer();
  }

  /**
   * Point the renderer at a unit. False when its shader does not compile: the plot keeps its CPU
   * drawing. A unit seen before costs nothing (`compileProgram`), so a wildcard moving never compiles.
   */
  setFields(unit: string, spec: FieldShaderSpec): boolean {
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
    useParams(gl, this.#program, this.#uniform, fieldUniform(view, width, height, params, paints));
    if (paints.scale !== undefined && !this.#bindRamp(paints.scale.colors)) return false;
    drawFullScreen(gl);
    gl.bindTexture(gl.TEXTURE_2D, null);
    target.clearRect(0, 0, width, height);
    target.drawImage(surface, 0, surface.height - height, width, height, 0, 0, width, height);
    return true;
  }

  /** Bind the ramp of `colors` to the program's sampler, filling the texture when the colors are new. False past a row's length. */
  #bindRamp(colors: readonly string[]): boolean {
    const gl = this.#gl;
    if (colors.length < 1 || colors.length > Math.min(MAX_RAMP, gl.getParameter(gl.MAX_TEXTURE_SIZE))) return false;
    this.#ramp ??= gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#ramp);
    if (this.#ramped !== colors) {
      // The bytes go up as they are: a context shared with other drawers may have left these set.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, colors.length, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rampBytes(colors));
      // One color per texel, read by index: no filtering, no mip levels.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.#ramped = colors;
    }
    gl.uniform1i(gl.getUniformLocation(this.#program!, "ramp"), 0);
    return true;
  }
}
