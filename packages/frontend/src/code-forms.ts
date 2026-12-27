// A value's source in each code form compute-engine compiles to: GLSL and
// JavaScript, through `compile()`. Each only takes a numeric or
// function expression, so a list or a comparison simply has no source in that form.
// GPUShaderForm is the whole shader one of our GPU paths runs for the expression.

import type { ComputeEngine, Expression } from "@cortex-js/compute-engine";
import { compile } from "@cortex-js/compute-engine/compile";
import { emitComplexGLSL } from "@notatio/ce-patches/glsl-complex";
import { ce0204Decline, isCompileDecline } from "@notatio/engine/compiled";
import { portraitShader } from "./complex-plot.ts";
import { computeShader } from "./gpu-eval.ts";
import { toGlslFn } from "./plot-compile.ts";

export type CodeForm = "glsl" | "javascript" | "gpushader";

/** `json`'s source in each code form that can compile it. A decline throws (`fallback: false`), where the default hands
 *  back an interpreter with no `code`. */
export function codeForms(ce: ComputeEngine, json: unknown): Partial<Record<CodeForm, string>> {
  const out: Partial<Record<CodeForm, string>> = {};
  const expr = ce.box(json as never);
  const shader = gpuShader(expr);
  if (shader !== undefined) out.gpushader = shader;
  // Source that would compute a wrong value is no source (`ce0204Decline`).
  if (ce0204Decline(expr.json) !== undefined) return out;
  for (const [form, to] of [
    ["glsl", "glsl"],
    ["javascript", "javascript"],
  ] as const) {
    // GLSL has no complex type, so its free names are real; an undeclared `x` in `Abs(x)` would decline.
    if (to === "glsl") ce.pushScope();
    try {
      if (to === "glsl") for (const name of expr.unknowns) ce.declare(name, "real");
      const code = (
        compile(to === "glsl" ? ce.box(json as never) : expr, { to, fallback: false }) as { code?: unknown } | undefined
      )?.code;
      if (typeof code === "string" && code !== "") out[form] = code;
    } catch {
      // this target can't compile this expression
    } finally {
      if (to === "glsl") ce.popScope();
    }
  }
  return out;
}

/**
 * `json` compiled to JavaScript source, or undefined. A decline is expected here (a list or a held
 * head like `Factorization` has no source) and stays silent: `fallback: false` keeps compute-engine
 * from logging each one. Any other failure is still warned about.
 */
export function javascriptSource(ce: ComputeEngine, json: unknown): string | undefined {
  try {
    const expr = ce.box(json as never);
    if (ce0204Decline(expr.json) !== undefined) return undefined;
    const code = (compile(expr, { fallback: false }) as { code?: unknown } | undefined)?.code;
    return typeof code === "string" ? code : undefined;
  } catch (error) {
    if (!isCompileDecline(error)) console.warn("JavaScript code form failed:", error);
    return undefined;
  }
}

/**
 * The whole shader one of the GPU paths would run for `expr`, not just its GLSL. One unknown is a
 * complex variable, so the phase portrait's fragment shader (`<notatio-complex-plot>`); one or two
 * reals, the plot grid's fragment shader (`evalGridGPU`). Anything neither path takes has none.
 */
export function gpuShader(expr: Expression): string | undefined {
  const unknowns = [...expr.unknowns].toSorted();
  if (unknowns.length === 0 || unknowns.length > 2) return undefined;
  try {
    if (unknowns.length === 1) {
      const emitted = emitComplexGLSL(expr.json as never, unknowns[0]);
      if (emitted) return portraitShader(emitted.code);
    }
    // A lone unknown still gets a two-parameter plot function; the second is unused.
    const [vx = "x", vy = vx === "y" ? "x" : "y"] = unknowns;
    const fn = toGlslFn(expr, vx, vy);
    return fn === undefined ? undefined : computeShader(fn);
  } catch {
    return undefined;
  }
}
