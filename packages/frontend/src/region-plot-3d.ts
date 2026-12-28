// `RegionPlot3D`: the surface of the region of space where a predicate holds. The predicate's margin, positive
// inside (`field-margin.ts`, as the plane's `RegionPlot` reads it), is sampled on the box grid `ContourPlot3D`
// uses, and the region's boundary is meshed closed (`region-surface.ts`): the margin's zero level inside the box,
// and the region's own faces on the walls it reaches. It lowers to the boxes a level surface does.

import { boxPlan3d, contourSurfaceBox, surfacePaint } from "./contour-plot-3d.ts";
import { DEFAULT_PLOT_STYLE } from "./graphics-3d-lowering.ts";
import type { FunctionOptions, SurfacePlan } from "./plot-sample.ts";
import { regionSurface } from "./region-surface.ts";

/**
 * The plan for `RegionPlot3D` from its settings: `value` is the predicate's margin, sampled over the three
 * iterators' box on a `PlotPoints` grid. `PlotStyle` is one color and opacity for the whole surface;
 * `ColorFunction`, of `(x, y, z)`, colors along it and wins over that color, and a gradient's name alone colors by
 * height. A predicate that names no region (`no-region`) and one that holds at no node are said, not drawn.
 */
export function regionPlan3dOf(settings: Readonly<Record<string, string>>, functions: FunctionOptions): SurfacePlan {
  const plan = boxPlan3d("RegionPlot3D", settings, functions, ({ grids, view, functions: read, frame }) => {
    const mesh = regionSurface(grids[0]!);
    if (mesh.triangles.length === 0)
      return { empty: `${settings["region"] ?? settings["value"]} holds nowhere on the plotted grid` };
    const style = view.plotStyle?.[0];
    const box = frame([mesh]);
    const painted = read.colorFunction !== undefined || settings["gradient"] !== undefined;
    return {
      box: contourSurfaceBox(
        [
          {
            mesh,
            color: style?.color ?? DEFAULT_PLOT_STYLE,
            opacity: style?.opacity,
            ...(painted && { paint: surfacePaint(mesh, box, view, 2, read.colorFunction) }),
          },
        ],
        box,
        view,
        "3-D region plot",
      ),
    };
  });
  const said = settings["no-region"];
  return said === undefined ? plan : { ...plan, draw: () => ({ empty: said }) };
}
