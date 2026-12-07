// The WebGL backend of `<graphics-3d-box>`: one scene (`graphics-3d-scene.ts`) uploaded once, drawn into a
// framebuffer of its own with a depth buffer and multisampling on the page's shared context (`gpu.ts`),
// resolved, and copied to the element's 2-D canvas in the same call, as `FieldRenderer` does. A turn of the
// view is three uniforms and a draw. Lines and points are screen-space quads, so they have a width in CSS
// pixels at any zoom. Opaque primitives are drawn first; the transparent ones follow back to front by
// centroid, testing depth and not writing it.

import type { Gpu } from "./gpu.ts";
import { type Graphics3dFrame, cameraMatrix } from "./graphics-3d-frame.ts";
import { LIGHTING_SCHEMES, LIT_GLSL, lightingGlsl, lightingSchemeOf } from "./graphics-3d-lighting.ts";
import type { MarkBatch, Scene, TriangleBatch } from "./graphics-3d-scene.ts";
import { compileProgram } from "./webgl.ts";

/**
 * The clip depth of one unit of the camera's nearness. The unit cube's corners are within one unit of its
 * center in any view, framed or fitted; half a clip unit each way leaves the depth range slack for the
 * mesh line's push and a `BoxRatios` that stretches the height.
 */
export const DEPTH_SCALE = 0.5;

/** The most multisamples asked for: four is what every WebGL2 implementation offers. */
const SAMPLES = 4;

/** A side of the multisampled target is never larger than this, in device pixels. */
export const MAX_TARGET = 4096;

/**
 * The matrix that takes a unit-cube point to clip space, column-major, read off the frame's own camera: the
 * page's `[sx, sy]` become clip `x` and `y` (the canvas covers the frame's viewBox width and drawing height)
 * and its nearness becomes a clip depth that grows away from the viewer.
 */
export function clipMatrix(frame: Pick<Graphics3dFrame, "cam" | "width" | "height">): Float32Array {
  const { origin, columns } = cameraMatrix(frame.cam);
  const { width: W, height: H } = frame;
  const m = new Float32Array(16);
  columns.forEach((c, k) => {
    m[4 * k] = (2 * c[0]) / W;
    m[4 * k + 1] = (-2 * c[1]) / H;
    m[4 * k + 2] = -DEPTH_SCALE * c[2];
  });
  m[12] = (2 * origin[0]) / W - 1;
  m[13] = 1 - (2 * origin[1]) / H;
  m[14] = -DEPTH_SCALE * origin[2];
  m[15] = 1;
  return m;
}

/** The view's rotation as a column-major 3×3, for the normals. */
export function rotationMatrix(rotation: Graphics3dFrame["rotation"]): Float32Array {
  const m = new Float32Array(9);
  for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) m[3 * col + row] = rotation[row]![col]!;
  return m;
}

/** How near a unit-cube point is to the viewer (larger is nearer): transparent batches are drawn in rising order of it. */
export function batchDepth(matrix: Float32Array, p: readonly [number, number, number]): number {
  return -(matrix[2]! * p[0] + matrix[6]! * p[1] + matrix[10]! * p[2] + matrix[14]!);
}

const SURFACE_VERTEX = `#version 300 es
uniform mat4 uMatrix;
uniform mat3 uRotation;
in vec3 aPosition;
in vec3 aNormal;
in vec4 aColor;
out vec3 vNormal;
out vec4 vColor;
void main() {
  gl_Position = uMatrix * vec4(aPosition, 1.0);
  vNormal = uRotation * aNormal;
  vColor = aColor;
}`;

const FLAT_FRAGMENT = (body: string): string => `#version 300 es
precision highp float;
precision highp int;
${lightingGlsl()}
${body}`;

const SURFACE_FRAGMENT = FLAT_FRAGMENT(`uniform float uOpacity;
// 1 for Lighting -> None: a face shows its own color.
uniform float uFlat;
in vec3 vNormal;
in vec4 vColor;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNormal);
  // Both sides of a surface are lit: the normal is turned to face the viewer.
  if (n.z < 0.0) n = -n;
  float lit = mix(${LIT_GLSL}, 1.0, uFlat);
  float a = vColor.a * uOpacity;
  outColor = vec4(vColor.rgb * lit * a, a);
}`);

const SEGMENT_VERTEX = `#version 300 es
precision highp float;
${lightingGlsl()}
const float DEPTH_SCALE = ${DEPTH_SCALE.toFixed(1)};
uniform mat4 uMatrix;
uniform vec2 uViewport;
uniform float uWidth;
uniform float uMesh;
in vec3 aA;
in vec3 aB;
in vec4 aColorA;
in vec4 aColorB;
out vec4 vColor;
void main() {
  vec4 pa = uMatrix * vec4(aA, 1.0);
  vec4 pb = uMatrix * vec4(aB, 1.0);
  vec2 sa = (pa.xy * 0.5 + 0.5) * uViewport;
  vec2 sb = (pb.xy * 0.5 + 0.5) * uViewport;
  vec2 d = sb - sa;
  float len = length(d);
  vec2 dir = len > 0.0 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float end = float((gl_VertexID >> 1) & 1);
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  float half_width = 0.5 * uWidth;
  // The ends reach half a width past the points, so segments of a polyline meet with no gap.
  vec2 at = mix(sa, sb, end) + dir * half_width * (end * 2.0 - 1.0) + nrm * half_width * side;
  float depth = mix(pa.z, pb.z, end) - uMesh * MESH_LINE_PUSH * DEPTH_SCALE;
  gl_Position = vec4(at / uViewport * 2.0 - 1.0, depth, 1.0);
  vColor = end < 0.5 ? aColorA : aColorB;
}`;

const MARK_FRAGMENT = FLAT_FRAGMENT(`uniform float uOpacity;
in vec4 vColor;
out vec4 outColor;
void main() {
  float a = vColor.a * uOpacity;
  outColor = vec4(vColor.rgb * a, a);
}`);

const POINT_VERTEX = `#version 300 es
precision highp float;
uniform mat4 uMatrix;
uniform vec2 uViewport;
uniform float uRadius;
in vec3 aPosition;
in vec4 aColor;
out vec4 vColor;
out vec2 vOffset;
void main() {
  vec4 p = uMatrix * vec4(aPosition, 1.0);
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  // A pixel of margin carries the disc's antialiased edge.
  vec2 offset = corner * (uRadius + 1.0);
  vec2 at = (p.xy * 0.5 + 0.5) * uViewport + offset;
  gl_Position = vec4(at / uViewport * 2.0 - 1.0, p.z, 1.0);
  vColor = aColor;
  vOffset = offset;
}`;

const POINT_FRAGMENT = FLAT_FRAGMENT(`uniform float uOpacity;
uniform float uRadius;
in vec4 vColor;
in vec2 vOffset;
out vec4 outColor;
void main() {
  float cover = clamp(uRadius + 0.5 - length(vOffset), 0.0, 1.0);
  float a = vColor.a * uOpacity * cover;
  outColor = vec4(vColor.rgb * a, a);
}`);

/** The multisampled target the page's frames are drawn in, and what resolves it. One per context, grown to the largest frame. */
interface Target {
  width: number;
  height: number;
  readonly framebuffer: WebGLFramebuffer;
  readonly color: WebGLRenderbuffer;
  readonly depth: WebGLRenderbuffer;
}

const targets = new WeakMap<WebGL2RenderingContext, Target>();

function targetFor(gl: WebGL2RenderingContext, width: number, height: number): Target | undefined {
  let target = targets.get(gl);
  if (target !== undefined && target.width >= width && target.height >= height) return target;
  const w = Math.max(width, target?.width ?? 0);
  const h = Math.max(height, target?.height ?? 0);
  if (w > MAX_TARGET || h > MAX_TARGET) return undefined;
  if (target !== undefined) {
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteRenderbuffer(target.color);
    gl.deleteRenderbuffer(target.depth);
  }
  const samples = Math.min(SAMPLES, gl.getParameter(gl.MAX_SAMPLES) as number);
  const framebuffer = gl.createFramebuffer();
  const color = gl.createRenderbuffer();
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, color);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteRenderbuffer(color);
    gl.deleteRenderbuffer(depth);
    targets.delete(gl);
    return undefined;
  }
  target = { width: w, height: h, framebuffer, color, depth };
  targets.set(gl, target);
  return target;
}

/** One program, its attribute and uniform locations. */
interface Shader {
  readonly program: WebGLProgram;
  attribute(name: string): number;
  uniform(name: string): WebGLUniformLocation | null;
}

function shaderOf(gl: WebGL2RenderingContext, vertex: string, fragment: string): Shader | undefined {
  const program = compileProgram(gl, fragment, vertex);
  if (program === undefined) return undefined;
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    attribute: (name) => gl.getAttribLocation(program, name),
    uniform: (name) => {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
      return uniforms.get(name) ?? null;
    },
  };
}

/** The bytes of a palette's colors: straight RGBA, one byte each. */
export type PaletteBytes = Uint8Array;

/** What a scene holds on the GPU. */
interface Resources {
  readonly vertexArray: WebGLVertexArrayObject;
  readonly positions: WebGLBuffer;
  readonly normals: WebGLBuffer;
  readonly colors: WebGLBuffer;
  readonly indices: WebGLBuffer;
  readonly segmentArray: WebGLVertexArrayObject;
  readonly segmentEnds: WebGLBuffer;
  readonly segmentColors: WebGLBuffer;
  readonly pointArray: WebGLVertexArrayObject;
  readonly pointPositions: WebGLBuffer;
  readonly pointColors: WebGLBuffer;
}

/** The counters a test reads: what was sent to the GPU, and what was drawn. */
export interface Graphics3dStats {
  /** Geometry uploads (`upload`): once per scene. */
  uploads: number;
  /** Color uploads (`setPalette`): once per theme. */
  recolors: number;
  frames: number;
}

/**
 * Draws scenes on the page's shared WebGL2 context and copies each frame to a 2-D canvas, so a page of
 * figures takes one context. One renderer holds one scene; `dispose` frees it.
 */
export class Graphics3dRenderer {
  readonly stats: Graphics3dStats = { uploads: 0, recolors: 0, frames: 0 };
  #gl: WebGL2RenderingContext;
  #surface: Shader | undefined;
  #segments: Shader | undefined;
  #points: Shader | undefined;
  #scene: Scene | undefined;
  #resources: Resources | undefined;

  constructor(gpu: Pick<Gpu, "gl">) {
    this.#gl = gpu.gl;
  }

  /** The context the renderer draws on. */
  get context(): WebGL2RenderingContext {
    return this.#gl;
  }

  /**
   * Send `scene` to the GPU, in place of the last. False when a program does not compile or the context is
   * lost: the figure keeps its painter.
   */
  upload(scene: Scene): boolean {
    const gl = this.#gl;
    if (gl.isContextLost()) return false;
    this.#surface ??= shaderOf(gl, SURFACE_VERTEX, SURFACE_FRAGMENT);
    this.#segments ??= shaderOf(gl, SEGMENT_VERTEX, MARK_FRAGMENT);
    this.#points ??= shaderOf(gl, POINT_VERTEX, POINT_FRAGMENT);
    if (!this.#surface || !this.#segments || !this.#points) return false;
    this.#free();
    const buffer = (data: ArrayBufferView, target: number = gl.ARRAY_BUFFER): WebGLBuffer => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    };
    const dynamic = (bytes: number): WebGLBuffer => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
      return b;
    };
    const vertexArray = gl.createVertexArray();
    gl.bindVertexArray(vertexArray);
    const positions = buffer(scene.positions);
    const surface = this.#surface;
    const attribute = (
      shader: Shader,
      name: string,
      size: number,
      type: number,
      normalized: boolean,
      stride: number,
      offset: number,
      divisor = 0,
    ): void => {
      const location = shader.attribute(name);
      if (location < 0) return;
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, type, normalized, stride, offset);
      gl.vertexAttribDivisor(location, divisor);
    };
    attribute(surface, "aPosition", 3, gl.FLOAT, false, 0, 0);
    const normals = buffer(scene.normals);
    attribute(surface, "aNormal", 3, gl.FLOAT, false, 0, 0);
    const colors = dynamic(scene.colors.length * 4);
    attribute(surface, "aColor", 4, gl.UNSIGNED_BYTE, true, 0, 0);
    const indices = buffer(scene.indices, gl.ELEMENT_ARRAY_BUFFER);

    // The instanced marks' attribute pointers are set per batch (a batch starts at its own offset).
    const segmentArray = gl.createVertexArray();
    gl.bindVertexArray(segmentArray);
    const segmentEnds = buffer(scene.segmentEnds);
    const segmentColors = dynamic(scene.segmentColors.length * 4);
    const pointArray = gl.createVertexArray();
    gl.bindVertexArray(pointArray);
    const pointPositions = buffer(scene.pointPositions);
    const pointColors = dynamic(scene.pointColors.length * 4);
    gl.bindVertexArray(null);
    this.#resources = {
      vertexArray,
      positions,
      normals,
      colors,
      indices,
      segmentArray,
      segmentEnds,
      segmentColors,
      pointArray,
      pointPositions,
      pointColors,
    };
    this.#scene = scene;
    this.stats.uploads++;
    return gl.getError() === gl.NO_ERROR;
  }

  /** Give the scene's palette its colors (`bytes`: four per entry, straight RGBA), and recolor what is drawn. */
  setPalette(bytes: PaletteBytes): void {
    const scene = this.#scene;
    const resources = this.#resources;
    if (!scene || !resources) return;
    const gl = this.#gl;
    const expand = (ids: Uint32Array): Uint8Array => {
      const out = new Uint8Array(ids.length * 4);
      for (let k = 0; k < ids.length; k++) out.set(bytes.subarray(4 * ids[k]!, 4 * ids[k]! + 4), 4 * k);
      return out;
    };
    const send = (buffer: WebGLBuffer, data: Uint8Array): void => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    };
    send(resources.colors, expand(scene.colors));
    send(resources.segmentColors, expand(scene.segmentColors));
    send(resources.pointColors, expand(scene.pointColors));
    this.stats.recolors++;
  }

  /**
   * Draw the scene as `frame` sees it into `target`'s canvas, whose width and height are the device pixels
   * it covers; `scale` is the device pixels in a CSS pixel, which widths and sizes are given in. False when
   * nothing was drawn (the context is lost, or there is nothing uploaded, or the target is too large).
   */
  render(target: CanvasRenderingContext2D, frame: Graphics3dFrame, scale: number): boolean {
    const gl = this.#gl;
    const scene = this.#scene;
    const resources = this.#resources;
    const { width, height } = target.canvas;
    if (!scene || !resources || !this.#surface || !this.#segments || !this.#points) return false;
    if (gl.isContextLost() || width < 1 || height < 1) return false;
    const buffer = targetFor(gl, width, height);
    if (buffer === undefined) return false;
    // The shared surface only grows; a frame is copied from its lower left corner.
    const surface = gl.canvas;
    if (surface.width < width) surface.width = width;
    if (surface.height < height) surface.height = height;

    const matrix = clipMatrix(frame);
    const rotation = rotationMatrix(frame.rotation);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const opaque = (opacity: number): boolean => opacity >= 1;
    const farFirst = <T extends { readonly centroid: readonly [number, number, number] }>(batches: readonly T[]): T[] =>
      batches.toSorted((p, q) => batchDepth(matrix, p.centroid) - batchDepth(matrix, q.centroid));

    // Opaque primitives write depth, in any order.
    const flat = LIGHTING_SCHEMES[lightingSchemeOf(frame.options.Lighting)].flat;
    this.#drawTriangles(
      scene.triangles.filter((b) => opaque(b.opacity)),
      matrix,
      rotation,
      flat,
    );
    this.#drawSegments(
      scene.segments.filter((b) => opaque(b.opacity)),
      matrix,
      [width, height],
      scale,
    );
    this.#drawPoints(
      scene.points.filter((b) => opaque(b.opacity)),
      matrix,
      [width, height],
      scale,
    );

    // Then the transparent ones, farthest first, testing depth and leaving it.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.#drawTriangles(farFirst(scene.triangles.filter((b) => !opaque(b.opacity))), matrix, rotation, flat);
    this.#drawSegments(farFirst(scene.segments.filter((b) => !opaque(b.opacity))), matrix, [width, height], scale);
    this.#drawPoints(farFirst(scene.points.filter((b) => !opaque(b.opacity))), matrix, [width, height], scale);

    // Resolve the samples into the page's shared surface and copy the frame out.
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, buffer.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    target.clearRect(0, 0, width, height);
    target.drawImage(surface, 0, surface.height - height, width, height, 0, 0, width, height);
    this.stats.frames++;
    return !gl.isContextLost();
  }

  #drawTriangles(batches: readonly TriangleBatch[], matrix: Float32Array, rotation: Float32Array, flat: boolean): void {
    const gl = this.#gl;
    const shader = this.#surface!;
    const resources = this.#resources!;
    if (batches.length === 0) return;
    gl.useProgram(shader.program);
    gl.uniformMatrix4fv(shader.uniform("uMatrix"), false, matrix);
    gl.uniformMatrix3fv(shader.uniform("uRotation"), false, rotation);
    gl.uniform1f(shader.uniform("uFlat"), flat ? 1 : 0);
    gl.bindVertexArray(resources.vertexArray);
    for (const batch of batches) {
      gl.uniform1f(shader.uniform("uOpacity"), batch.opacity);
      gl.drawElements(gl.TRIANGLES, batch.count, gl.UNSIGNED_INT, batch.first * 4);
    }
  }

  #drawSegments(
    batches: readonly MarkBatch[],
    matrix: Float32Array,
    viewport: readonly [number, number],
    scale: number,
  ): void {
    const gl = this.#gl;
    const shader = this.#segments!;
    const resources = this.#resources!;
    if (batches.length === 0) return;
    gl.useProgram(shader.program);
    gl.uniformMatrix4fv(shader.uniform("uMatrix"), false, matrix);
    gl.uniform2f(shader.uniform("uViewport"), viewport[0], viewport[1]);
    gl.bindVertexArray(resources.segmentArray);
    const stride = 24;
    const colorStride = 8;
    const [a, b, ca, cb] = ["aA", "aB", "aColorA", "aColorB"].map((name) => shader.attribute(name)) as [
      number,
      number,
      number,
      number,
    ];
    for (const batch of batches) {
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.segmentEnds);
      for (const [location, offset] of [
        [a, 0],
        [b, 12],
      ] as const) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 3, gl.FLOAT, false, stride, batch.first * stride + offset);
        gl.vertexAttribDivisor(location, 1);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.segmentColors);
      for (const [location, offset] of [
        [ca, 0],
        [cb, 4],
      ] as const) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 4, gl.UNSIGNED_BYTE, true, colorStride, batch.first * colorStride + offset);
        gl.vertexAttribDivisor(location, 1);
      }
      gl.uniform1f(shader.uniform("uWidth"), batch.size * scale);
      gl.uniform1f(shader.uniform("uMesh"), batch.mesh ? 1 : 0);
      gl.uniform1f(shader.uniform("uOpacity"), batch.opacity);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
    }
  }

  #drawPoints(
    batches: readonly MarkBatch[],
    matrix: Float32Array,
    viewport: readonly [number, number],
    scale: number,
  ): void {
    const gl = this.#gl;
    const shader = this.#points!;
    const resources = this.#resources!;
    if (batches.length === 0) return;
    gl.useProgram(shader.program);
    gl.uniformMatrix4fv(shader.uniform("uMatrix"), false, matrix);
    gl.uniform2f(shader.uniform("uViewport"), viewport[0], viewport[1]);
    gl.bindVertexArray(resources.pointArray);
    const [position, color] = [shader.attribute("aPosition"), shader.attribute("aColor")];
    for (const batch of batches) {
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.pointPositions);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 12, batch.first * 12);
      gl.vertexAttribDivisor(position, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.pointColors);
      gl.enableVertexAttribArray(color);
      gl.vertexAttribPointer(color, 4, gl.UNSIGNED_BYTE, true, 4, batch.first * 4);
      gl.vertexAttribDivisor(color, 1);
      gl.uniform1f(shader.uniform("uRadius"), batch.size * scale);
      gl.uniform1f(shader.uniform("uOpacity"), batch.opacity);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
    }
  }

  #free(): void {
    const gl = this.#gl;
    const r = this.#resources;
    if (r === undefined) return;
    if (!gl.isContextLost()) {
      for (const b of [
        r.positions,
        r.normals,
        r.colors,
        r.indices,
        r.segmentEnds,
        r.segmentColors,
        r.pointPositions,
        r.pointColors,
      ])
        gl.deleteBuffer(b);
      for (const v of [r.vertexArray, r.segmentArray, r.pointArray]) gl.deleteVertexArray(v);
    }
    this.#resources = undefined;
    this.#scene = undefined;
  }

  /** Free what the scene holds on the GPU. */
  dispose(): void {
    this.#free();
  }
}

/** The shaders' sources, which a Node test reads back against the lighting table. */
export const SHADER_SOURCES = { surface: SURFACE_FRAGMENT, segment: SEGMENT_VERTEX } as const;
