// compute-engine warns once per head that sets the deprecated `broadcastable: true` flag. A
// parameter that maps over a collection is declared `broadcastable<T>` in the signature instead,
// so declaring every package into one engine raises no warning.
import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test, vi } from "vite-plus/test";
import { PACKAGE_DECLARATIONS } from "../src/engine.ts";

test("declaring every package raises no compute-engine warning", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const ce = new ComputeEngine();
    for (const [, declare] of PACKAGE_DECLARATIONS) declare(ce);
    const deprecations = warn.mock.calls.map((call) => String(call[0])).filter((text) => /deprecated/.test(text));
    expect(deprecations).toEqual([]);
  } finally {
    warn.mockRestore();
  }
});
