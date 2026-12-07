// The one table of the 3-D backend's lighting constants. The shader's copy is written from it
// (`lightingGlsl`), and `tests/graphics-3d-lighting.test.ts` reads the compiled source back against it, so
// the two cannot drift. Every constant carries the case that needs it.

import type { Triple } from "./extent.ts";

export const LIGHTING = {
  /**
   * Where the light is, in view space (x right, y up, z toward the viewer), before it is normalized. A
   * head light turned a little up and to the left: straight down the view axis a sphere is a flat disc
   * that darkens only at its rim, and a light turned off to the side puts a lit side and a shaded one on
   * every form, which is how a shape is read.
   */
  direction: [-0.35, 0.45, 0.82] as Triple,
  /**
   * The share of a face's color that is lit by nothing. With `diffuse` it sums to one, so a face turned
   * to the light shows its own color; a face turned away keeps this much, never black, so the far side of
   * a torus and the back of a fold still read.
   */
  ambient: 0.4,
  /** The share lit by the light: `diffuse * max(0, n · l)`. */
  diffuse: 0.6,
  /**
   * How far a mesh line is pushed toward the viewer in the depth the matrix writes, in the unit cube's
   * depth (the cube's own height is one). A line on the front of a sphere lies on its surface between two
   * vertices, where the faces on either side of it are tilted by up to a cell's arc, so at the default 32
   * samples the surface passes in front of the line by about a cell's tilt times the line's width; this is
   * past that, and under the gap to the sheet behind a torus's near one, so no line comes through.
   */
  meshLinePush: 0.012,
} as const;

/**
 * The named schemes `Lighting` chooses: `Neutral` is the constants above (and `Automatic`), `None` is flat color, a
 * face showing its own color from every side. A scheme is the shares of ambient and diffuse light; the shader
 * draws `None` by its `uFlat`, which is `flat` here.
 */
export const LIGHTING_SCHEMES = {
  Neutral: { ambient: LIGHTING.ambient, diffuse: LIGHTING.diffuse, flat: false },
  None: { ambient: 1, diffuse: 0, flat: true },
} as const;

export type LightingScheme = keyof typeof LIGHTING_SCHEMES;

/** The scheme a drawing's `Lighting` option names; anything but `None` is the neutral light. */
export const lightingSchemeOf = (lighting: unknown): LightingScheme => (lighting === "None" ? "None" : "Neutral");

/** The light as a unit vector. */
export function lightDirection(): Triple {
  const [x, y, z] = LIGHTING.direction;
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/**
 * How much of a face's color shows: `n` is its normal in view space. A surface is lit from both sides, so a
 * normal that faces away from the viewer is turned to face it first.
 */
export function brightness(n: Triple, scheme: LightingScheme = "Neutral"): number {
  const length = Math.hypot(n[0], n[1], n[2]) || 1;
  const s = n[2] < 0 ? -1 : 1;
  const l = lightDirection();
  const d = (s * (n[0] * l[0] + n[1] * l[1] + n[2] * l[2])) / length;
  const { ambient, diffuse } = LIGHTING_SCHEMES[scheme];
  return ambient + diffuse * Math.max(0, d);
}

/** The shader's lit factor: the one expression `brightness` mirrors, held to it by a Node test. */
export const LIT_GLSL = "AMBIENT + DIFFUSE * max(dot(n, LIGHT), 0.0)";

/**
 * How much of a face's color shows when its normal `n` is given in the drawn box's coordinates and `rotation` is
 * the view's turn (`Graphics3dFrame.rotation`): the painter's per-face light.
 */
export function faceBrightness(
  n: Triple,
  rotation: readonly [Triple, Triple, Triple],
  scheme: LightingScheme = "Neutral",
): number {
  const turned = rotation.map((row) => row[0] * n[0] + row[1] * n[1] + row[2] * n[2]) as unknown as Triple;
  return brightness(turned, scheme);
}

/** `css` at `lit` of its strength, the rest black; a face lit in full keeps its own value. */
export function shaded(css: string, lit: number): string {
  const share = Math.round(lit * 100);
  return share >= 100 ? css : `color-mix(in srgb, ${css} ${share}%, #000000)`;
}

/** A GLSL float literal: always with a decimal point, as GLSL ES 3.00 wants. */
const literal = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** The shader's copy of the table, as constants. */
export function lightingGlsl(): string {
  const l = lightDirection();
  return [
    `const vec3 LIGHT = vec3(${l.map(literal).join(", ")});`,
    `const float AMBIENT = ${literal(LIGHTING.ambient)};`,
    `const float DIFFUSE = ${literal(LIGHTING.diffuse)};`,
    `const float MESH_LINE_PUSH = ${literal(LIGHTING.meshLinePush)};`,
  ].join("\n");
}
