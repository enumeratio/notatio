// Engine-free, so a page that only draws can read it without loading compute-engine.

import recorded from "../generated/graphics-options.json" with { type: "json" };

/**
 * The options of the layers a `Show` holds that have no record of their own: they are written only
 * inside a `Show`, so they have no page. A head with a record declares its options there.
 */
const LAYER_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  LatticeTiles: ["ColorRules", "ColorMixing", "BoundaryStyle", "Embedding"],
  StrandDiagram: ["ColorRules", "ColorMixing", "BoundaryStyle"],
  CellDiagram: ["ColorRules", "ColorMixing", "BoundaryStyle"],
  TreeDiagram: ["ColorRules", "ColorMixing", "BoundaryStyle"],
  PathDiagram: ["ColorRules", "ColorMixing", "BoundaryStyle"],
  PolytopeFaces: ["ColorRules", "ColorMixing", "BoundaryStyle", "MeshCellLabel", "PlotLabel"],
};

/**
 * The options a graphics head declares: its record's `options` (built into
 * generated/graphics-options.json), or a layer's above. An argument `Name -> v` is an option of
 * its head exactly when `Name` is listed for that head; any other rule is an argument, so a layer's
 * `ColorRules -> [IsPrime -> Teal]` keeps `IsPrime -> Teal` as a rule. The markup reader reads a
 * child element named for one of these as that option (`<Show><PlotLabel>…</PlotLabel></Show>`).
 * Wolfram's names where Wolfram has the option; `ColorMixing`, `Selection` and `GestureHandling`
 * are ours.
 */
export const GRAPHICS_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  ...(recorded as Record<string, readonly string[]>),
  ...LAYER_OPTIONS,
};

const NONE: ReadonlySet<string> = new Set();
const sets = new Map<string, ReadonlySet<string>>();

/** The options `head` declares, as a set: empty for a head that declares none. */
export function declaredOptions(head: string): ReadonlySet<string> {
  const names = GRAPHICS_OPTIONS[head];
  if (names === undefined) return NONE;
  let set = sets.get(head);
  if (set === undefined) sets.set(head, (set = new Set(names)));
  return set;
}

/** The options whose value is a function of a point of the figure (`ColorFunction -> Hue(z)`). */
export const FUNCTION_OPTIONS: ReadonlySet<string> = new Set([
  "ColorFunction",
  "MeshFunctions",
  "RegionFunction",
  "StreamColorFunction",
  "VectorColorFunction",
]);

/** What a head's function-valued options are written over (the wiki's Speculative-Plotting, §10.8). */
export interface FunctionNames {
  /** Names the call leaves free that an expression may use; the call's own variables shadow them. */
  readonly coordinates: readonly string[];
  /** A `Function`'s parameters bind to these by position, in Wolfram's order. */
  readonly args: readonly string[];
}

const FIELD: FunctionNames = { coordinates: ["z"], args: ["x", "y", "z"] };
const HEIGHT: FunctionNames = { coordinates: ["z"], args: ["x", "y", "z"] };
/**
 * A vector field's color: the point, the vector there and its length, in Wolfram's order. The length has no name an
 * expression can use (`norm` reads as `Norm`), so it is a `Function`'s fifth argument only.
 */
const VECTOR: FunctionNames = { coordinates: ["x", "y", "vx", "vy"], args: ["x", "y", "vx", "vy", "norm"] };
const NAMES: Readonly<Record<string, FunctionNames>> = {
  Plot: { coordinates: ["y"], args: ["x", "y"] },
  Plot3D: HEIGHT,
  ListPlot3D: HEIGHT,
  // The point and the value there, both complex, in Wolfram's order; the point's own name is the call's variable.
  ComplexPlot: { coordinates: ["f"], args: ["z", "f"] },
  // `z` and `f(z)` as Re, Im, Abs, Arg: the point's `(x, y, r, θ)` and the value's `(u, v, ρ, φ)`.
  ComplexPlot3D: {
    coordinates: ["x", "y", "r", "θ", "u", "v", "ρ", "φ"],
    args: ["x", "y", "r", "θ", "u", "v", "ρ", "φ"],
  },
  ParametricPlot3D: { coordinates: ["x", "y", "z"], args: ["x", "y", "z", "u", "v"] },
  SphericalPlot3D: { coordinates: ["x", "y", "z", "r"], args: ["x", "y", "z", "θ", "φ", "r"] },
  RevolutionPlot3D: { coordinates: ["x", "y", "z", "r"], args: ["x", "y", "z", "t", "θ", "r"] },
  // A level surface's point and the function's value there. The value has no name an expression can use (the function
  // is the call's own argument), so it is a `Function`'s fourth argument only.
  ContourPlot3D: { coordinates: ["x", "y", "z"], args: ["x", "y", "z", "f"] },
  RegionPlot3D: { coordinates: ["x", "y", "z"], args: ["x", "y", "z"] },
  ContourPlot: FIELD,
  DensityPlot: FIELD,
  RegionPlot: FIELD,
  VectorPlot: VECTOR,
  StreamPlot: VECTOR,
  ListVectorPlot: VECTOR,
  ListStreamPlot: VECTOR,
};

/** What a field plot's `ColorFunction` is a function of: the value alone, scaled to 0..1 over the plot's values. */
const VALUE: FunctionNames = { coordinates: ["z"], args: ["z"] };
/** The options whose names are not their head's (`head.Option`): a field plot colors by value, and cuts by `(x, y, z)`. */
const OPTION_NAMES: Readonly<Record<string, FunctionNames>> = {
  "ContourPlot.ColorFunction": VALUE,
  "DensityPlot.ColorFunction": VALUE,
  // The value alone, where it is real: a `Function`'s one argument. It has no name an expression can use (`z` is the
  // call's own point).
  "ComplexContourPlot.ColorFunction": { coordinates: [], args: ["f"] },
  // The surface is cut by the point and the value there, both complex, as the portrait is.
  "ComplexPlot3D.RegionFunction": { coordinates: ["f"], args: ["z", "f"] },
};

/** The names `head`'s function-valued options are over, `option`'s where it has names of its own; undefined for a head that reads none. */
export const functionNamesOf = (head: string, option?: string): FunctionNames | undefined =>
  OPTION_NAMES[`${head}.${option}`] ?? NAMES[head];

/** The names an option's value binds on `head`, so they are no wildcard and no control: its coordinates. */
export function boundByOption(head: string, option: string): readonly string[] {
  return FUNCTION_OPTIONS.has(option) ? (functionNamesOf(head, option)?.coordinates ?? []) : [];
}
