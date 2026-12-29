// `RegionPlot3D`: the surface of the region of space where a predicate holds. The predicate's margin, positive
// inside (`field-margin.ts`, as the plane's `RegionPlot` reads it), is sampled on the box grid `ContourPlot3D`
// uses, and the region's boundary is meshed closed (`region-surface.ts`): the margin's zero level inside the box,
// and the region's own faces on the walls it reaches. A margin joined from several comparisons, or from the pieces
// of one that bends, is sampled gap by gap, so the edges where they meet are kept (`region-creases.ts`). It lowers
// to the boxes a level surface does.

import { boxPlan3d, contourSurfaceBox, surfacePaint } from "./contour-plot-3d.ts";
import type { GapTree } from "./field-margin.ts";
import { DEFAULT_PLOT_STYLE } from "./graphics-3d-lowering.ts";
import type { FunctionOptions, SurfacePlan } from "./plot-sample.ts";
import { creasedRegionSurface, joinedMargin } from "./region-creases.ts";
import { regionSurface } from "./region-surface.ts";

/** `joined` as the settings write it: the tree that joins `count` gaps, or undefined for anything else. */
function treeOf(text: string | undefined, count: number): GapTree | undefined {
  const sound = (tree: unknown): boolean =>
    typeof tree === "number"
      ? Number.isInteger(tree) && tree >= 0 && tree < count
      : Array.isArray(tree) &&
        (tree[0] === "Negate" ? tree.length === 2 : (tree[0] === "Min" || tree[0] === "Max") && tree.length > 1) &&
        tree.slice(1).every(sound);
  try {
    const read: unknown = JSON.parse(text ?? "");
    return sound(read) ? (read as GapTree) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The plan for `RegionPlot3D` from its settings: `value` is the predicate's margin, sampled over the three
 * iterators' box on a `PlotPoints` grid; where it is joined from several gaps, `gaps` lists them and `joined` is
 * the tree that joins them, and each gap is sampled instead. A gap with a value that is not finite on the grid
 * leaves the margin meshed as one function, its creases cut off. `PlotStyle` is one color and opacity for the whole
 * surface; `ColorFunction`, of `(x, y, z)`, colors along it and wins over that color, and a gradient's name alone
 * colors by height. A predicate that names no region (`no-region`) and one that holds at no node are said, not drawn.
 */
export function regionPlan3dOf(settings: Readonly<Record<string, string>>, functions: FunctionOptions): SurfacePlan {
  const gaps = settings["gaps"];
  const sampled = gaps === undefined || settings["joined"] === undefined ? settings : { ...settings, value: gaps };
  const plan = boxPlan3d("RegionPlot3D", sampled, functions, ({ grids, view, functions: read, frame }) => {
    const tree = sampled === settings ? undefined : treeOf(settings["joined"], grids.length);
    if (sampled !== settings && tree === undefined)
      return { empty: `the gaps of ${settings["region"]} are not joined by ${settings["joined"]}` };
    const finite = grids.every(({ values }) => Array.prototype.every.call(values, Number.isFinite));
    const mesh =
      tree === undefined
        ? regionSurface(grids[0]!)
        : finite
          ? creasedRegionSurface(grids, tree)
          : regionSurface(joinedMargin(grids, tree));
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
