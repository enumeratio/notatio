// A portrait's `RegionFunction`: a predicate of the point `z` and the value `f` there, read as its margin
// (`field-margin.ts`). The margin is a tree of `Min`, `Max` and `Negate` over gaps, each gap a complex
// expression whose real part is the gap; the shader and the CPU portrait both draw only where it is positive.
// Engine-free: canonical MathJSON in.

import { emitComplexGLSL } from "@notatio/ce-patches/glsl-complex";

type Json = unknown;

/** What an expression calls the plotted value where no `Function` names it, as Wolfram's documentation does. */
export const VALUE_NAME = "f";

/** The value's name in a region's gaps, and the `vec2` holding it in the shader. */
export const PORTRAIT_VALUE = "portraitValue";

export type MarginTree =
  | { readonly op: "min" | "max"; readonly parts: readonly MarginTree[] }
  | { readonly op: "negate"; readonly part: MarginTree }
  | { readonly op: "gap"; readonly json: Json };

export interface ComplexRegion {
  readonly tree: MarginTree;
  /** Whether a gap reads the value: where none does, the region is known before the value is. */
  readonly usesValue: boolean;
}

const symbolOf = (json: Json): string | undefined =>
  typeof json === "string"
    ? json
    : typeof json === "object" &&
        json !== null &&
        !Array.isArray(json) &&
        typeof (json as { sym?: unknown }).sym === "string"
      ? (json as { sym: string }).sym
      : undefined;

/**
 * The region of a margin in canonical form, over the plot's `variable`. `params` are a `Function`'s
 * parameters, the point then the value (Wolfram's `Function[{z, f}, …]`); with none the margin is an
 * expression over `variable` and `f`, which the plot's own variable shadows.
 */
export function complexRegionOf(margin: Json, variable: string, params: readonly string[] = []): ComplexRegion {
  const names = new Map<string, string>();
  if (params.length === 0) names.set(VALUE_NAME, PORTRAIT_VALUE);
  if (params[1] !== undefined) names.set(params[1], PORTRAIT_VALUE);
  if (params[0] !== undefined) names.set(params[0], variable);
  else names.delete(variable);
  let usesValue = false;
  const renamed = (json: Json): Json => {
    if (Array.isArray(json)) return json.map((part, k) => (k === 0 ? part : renamed(part)));
    const name = symbolOf(json);
    const to = name === undefined ? undefined : names.get(name);
    if (to === PORTRAIT_VALUE) usesValue = true;
    return to ?? json;
  };
  const treeOf = (json: Json): MarginTree => {
    const head = Array.isArray(json) ? symbolOf(json[0]) : undefined;
    const args = Array.isArray(json) ? json.slice(1) : [];
    if ((head === "Min" || head === "Max") && args.length > 0)
      return { op: head === "Min" ? "min" : "max", parts: args.map(treeOf) };
    if (head === "Negate" && args.length === 1) return { op: "negate", part: treeOf(args[0]) };
    return { op: "gap", json: renamed(json) };
  };
  return { tree: treeOf(margin), usesValue };
}

/** A region's margin as the shader reads it. */
export interface RegionGLSL {
  /** Each gap, a GLSL `float` expression; `code` names the k-th `regionGap<k>`. */
  readonly gaps: readonly string[];
  /** The margin over the gaps, a GLSL `float` expression: positive inside. */
  readonly code: string;
  /** The gaps' literals, in slot order from `firstSlot`. */
  readonly literals: readonly (readonly [number, number])[];
  /** Equal shapes have equal `gaps` and `code`. */
  readonly shape: string;
  readonly usesValue: boolean;
}

/**
 * `region`'s margin in GLSL over the `vec2`s `variable` and `PORTRAIT_VALUE`, its literals in the slots from
 * `firstSlot` (those before are the plotted expression's). Undefined where a gap has no complex lowering, or
 * the two expressions have more literals than there are slots.
 */
export function regionGLSL(region: ComplexRegion, variable: string, firstSlot: number): RegionGLSL | undefined {
  const literals: (readonly [number, number])[] = [];
  const gaps: string[] = [];
  let failed = false;
  const emit = (tree: MarginTree): { code: string; shape: string } => {
    if (tree.op === "gap") {
      const gap = emitComplexGLSL(tree.json as never, variable, {
        names: [PORTRAIT_VALUE],
        firstSlot: firstSlot + literals.length,
      });
      if (gap === undefined) {
        failed = true;
        return { code: "", shape: "" };
      }
      literals.push(...gap.literals);
      gaps.push(`(${gap.code}).x`);
      return { code: `regionGap${gaps.length - 1}`, shape: gap.shape };
    }
    if (tree.op === "negate") {
      const inner = emit(tree.part);
      return { code: `(-${inner.code})`, shape: `(negate${inner.shape})` };
    }
    const parts = tree.parts.map(emit);
    return {
      code: parts.map((part) => part.code).reduce((a, b) => `${tree.op}(${a}, ${b})`),
      shape: `(${tree.op}${parts.map((part) => part.shape).join(",")})`,
    };
  };
  const { code, shape } = emit(region.tree);
  return failed ? undefined : { gaps, code, shape, literals, usesValue: region.usesValue };
}
