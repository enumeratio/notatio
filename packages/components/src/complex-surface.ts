import { emitComplexGLSL } from "@notatio/ce-patches/glsl-complex";
import type { ComplexFunction } from "@notatio/frontend";
import {
  type ComplexSurface,
  complexGrid,
  complexSurfaceOf,
  debug,
  evalComplexGridGPU,
  loadEngineFor,
  parseComplexDomain,
  sampleComplexSurface,
} from "@notatio/frontend/core";
import { bindWildcards, canonicalOf } from "./plot-kernel.ts";

const log = debug("complex-plot-3d");

/** The slow path: substitute and `N()` per sample, on the page's engine, for a head the evaluator lacks. */
async function engineFunction(json: unknown, variable: string): Promise<ComplexFunction> {
  const engine = await loadEngineFor(json);
  const expr = engine.box(json as never);
  return ([re, im]) => {
    const w = expr.subs({ [variable]: engine.number(engine.complex(re, im)) }).N();
    return [typeof w.re === "number" ? w.re : Number.NaN, typeof w.im === "number" ? w.im : 0];
  };
}

/**
 * |f| and arg f of a `ComplexPlot3D`'s settings over its rectangle: on the GPU, through the portrait's complex
 * lowering, unless `gpu` is `false`; else on the CPU, with the base package's evaluator or, for a head it lacks,
 * the engine's own numeric evaluation. `gpu` is also the GPU's grid side, where it is a number.
 */
export async function sampleComplexSettings(
  settings: Readonly<Record<string, string>>,
  bindings: Readonly<Record<string, number>> | undefined,
): Promise<{ surface: ComplexSurface; gpu: boolean } | undefined> {
  const raw = settings["value"]?.trim();
  if (!raw) return undefined;
  const json = bindWildcards(await canonicalOf(raw), bindings);
  const variable = settings["var"] || "z";
  const domain = parseComplexDomain(settings["domain"]);
  const samples = Number(settings["samples"]) || 40;
  const maxHeight = Number(settings["max-height"]) || undefined;
  if (settings["gpu"] !== "false") {
    try {
      const emitted = emitComplexGLSL(json as never, variable);
      if (emitted) {
        const { xs, ys } = complexGrid({ domain, samples: Number(settings["gpu"]) || samples });
        const values = await evalComplexGridGPU(emitted, variable, xs, ys);
        if (values) return { surface: complexSurfaceOf(values, xs, ys, maxHeight), gpu: true };
      }
    } catch (error) {
      log("GPU sampling failed; using the CPU", raw, error);
    }
  }
  const { complexFunction } = await import("@notatio/frontend");
  const f = complexFunction(json, variable) ?? (await engineFunction(json, variable));
  return { surface: sampleComplexSurface(f, { domain, samples, maxHeight }), gpu: false };
}
