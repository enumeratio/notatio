// A tick label is centred on its tick, so the margin holds half of an end label's width: nothing clips at the frame.

import { parseExpression } from "@notatio/formats/expression";
import { graphicsOf, type BoxNode } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { drawPlot } from "../src/plot-box.ts";
import { labelWidth } from "../src/plot-range.ts";

const ce = declaredEngine();

/** Each centred label's horizontal extent in px, and the drawing's width. */
function extents(written: string): { spans: [number, number, string][]; width: number } {
  const { json } = parseExpression(written, { ce });
  const box = boxOfExample(ce, json as never);
  const drawing = drawPlot((graphicsOf(box)?.box ?? box) as BoxNode);
  const spans: [number, number, string][] = [];
  for (const m of (drawing.list as unknown as { marks: readonly { mark: unknown }[] }).marks) {
    const t = m.mark as { head: string; text?: string; at?: number[]; look?: { anchor?: string } };
    if (t.head !== "Text" || t.look?.anchor !== "middle" || !t.at || !t.text) continue;
    const half = labelWidth(t.text) / 2;
    spans.push([t.at[0]! - half, t.at[0]! + half, t.text]);
  }
  return { spans, width: drawing.size[0] };
}

test.each([
  "LogLinearPlot(Sin(2*Pi*Log(x)), (x, 1, 10^4))",
  "LogLinearPlot(x, (x, 1, 1000))",
  "LogLinearPlot(Sin(x), (x, 0.001, 100000))",
])("%s: every centred x label sits inside the drawing", (written) => {
  const { spans, width } = extents(written);
  expect(spans.length).toBeGreaterThan(1);
  for (const [lo, hi, text] of spans) {
    expect(lo, text).toBeGreaterThanOrEqual(0);
    expect(hi, text).toBeLessThanOrEqual(width);
  }
});
