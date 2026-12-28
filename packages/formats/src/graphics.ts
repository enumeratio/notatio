import type { Expression, ComputeEngine } from "@cortex-js/compute-engine";
import { isOptionList, ruleOf, widenSignatureKeepingNative, wrapOperator } from "@notatio/engine";

// Graphics as *values*: an `Image` head, and a `Rasterize` that makes one.
//
// Rasterizing already existed as a library call (`@notatio/raster`, used to put
// pictures in the terminal), but a raster was never something an expression could be.
// That left anything wanting to show a picture reaching for a bespoke element instead
// of a value -- so a worksheet's screen had to special-case "a portrait" rather than
// simply compositing whatever its cells evaluated to.
//
// `Image` carries a URI rather than pixels. That keeps it serializable, keeps it the
// same value in Node and in a browser, and means the thing a page draws is the thing
// the expression holds. Wolfram's `Image` holds raw pixel data and can do arithmetic on
// it; this is the shape of that idea, not yet the substance of it.

/** Turns an SVG document into encoded raster bytes. Node supplies one; see `setRasterizer`. */
export type Rasterizer = (svg: string, options?: { width?: number }) => Uint8Array;

let rasterizer: Rasterizer | undefined;

/**
 * Install the rasterizer. Node does this on import of `@notatio/formats/node`, which
 * is where the native renderer lives; without one, `Rasterize` stays symbolic rather
 * than pretending. A browser has no synchronous path to pixels -- decoding an image is
 * asynchronous -- so it simply does not install one.
 */
export function setRasterizer(fn: Rasterizer | undefined): void {
  rasterizer = fn;
}

/** Base64 for bytes, in either environment. */
function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** A `data:` URI for `bytes` of the given media type. */
export const dataUri = (bytes: Uint8Array, mimeType: string): string => `data:${mimeType};base64,${toBase64(bytes)}`;

/** An SVG document as a `data:` URI — no decoding, so it works anywhere. */
export const svgDataUri = (svg: string): string =>
  `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(svg))}`;

/** The URI an `Image` expression carries, or undefined if it is not one. */
export function imageUri(expr: Expression | undefined): string | undefined {
  const json = expr?.json as unknown;
  if (!Array.isArray(json) || json[0] !== "Image") return undefined;
  const first = json[1];
  if (typeof first === "string") return stripQuotes(first);
  if (typeof first === "object" && first !== null && "str" in first) {
    const str = (first as { str?: unknown }).str;
    if (typeof str === "string") return str;
  }
  return undefined;
}

/** MathJSON keeps a string literal in quotes; a URI should not carry them. */
const stripQuotes = (s: string): string => (s.length >= 2 && s.startsWith("'") && s.endsWith("'") ? s.slice(1, -1) : s);

/** The SVG source a value carries, if it carries one. */
function svgOf(expr: Expression): string | undefined {
  const json = expr.json as unknown;
  if (typeof json === "string") {
    const text = stripQuotes(json);
    return text.trimStart().startsWith("<svg") ? text : undefined;
  }
  if (typeof json === "object" && json !== null && "str" in json) {
    const str = (json as { str?: unknown }).str;
    if (typeof str === "string" && str.trimStart().startsWith("<svg")) return str;
  }
  return undefined;
}

/**
 * Declare the graphics heads:
 * - `Image(uri)` — a picture as a value. It is already what it is, so it evaluates to
 *   itself; what it is *for* is being drawn by whatever is showing the expression.
 * - `Rasterize(graphic)` — an SVG document rendered to pixels, as an `Image`.
 */
/**
 * The heads that draw. Each names a picture rather than a value -- Wolfram's `Plot`,
 * `Histogram`, `Manipulate` print as pictures, not formulas -- and each has a component
 * of the same name (kebab-cased, `notatio-` in front) that is its rendering; the
 * argument-to-attribute map lives with the components (`@notatio/frontend/symbols`).
 * Here they are declared so the engine can *hold* one: `Plot(Sin(x), (x, 0, 10))` is an
 * expression a REPL prints, a cell evaluates to, a worksheet composites. Evaluation
 * leaves them alone, and a `Manipulate` body keeps its free parameters because a free
 * symbol evaluates to itself.
 */
export const GRAPHICS_HEADS: readonly string[] = [
  "Show",
  "Plot",
  "ParametricPlot",
  "Plot3D",
  "ParametricPlot3D",
  "RevolutionPlot3D",
  "SphericalPlot3D",
  "ContourPlot3D",
  "RegionPlot3D",
  "Graphics3D",
  "ContourPlot",
  "ListContourPlot",
  "DensityPlot",
  "ListDensityPlot",
  "RegionPlot",
  "PolarPlot",
  "ListPolarPlot",
  "VectorPlot",
  "StreamPlot",
  "ListVectorPlot",
  "ListStreamPlot",
  "ComplexPlot",
  // A complex function by its parts: two curves, a curve colored by argument, two families of contours.
  "ReImPlot",
  "AbsArgPlot",
  "ComplexContourPlot",
  "ComplexPlot3D",
  "ListPlot",
  "ListLinePlot",
  "LogPlot",
  "LogLinearPlot",
  "LogLogPlot",
  "ListLogPlot",
  "ListLogLogPlot",
  "ListPlot3D",
  "ListPointPlot3D",
  "ListLinePlot3D",
  "DiscretePlot3D",
  "BarChart",
  "BarChart3D",
  "Histogram3D",
  "Histogram",
  "PieChart",
  "BoxWhiskerChart",
  "ArrayPlot",
  "DiscretePlot",
  "Chart",
  "GraphPlot",
  "TreeGraph",
  "LayeredGraphPlot",
  "Dendrogram",
  "TorusSquare",
  "CollectionTable",
  "Manipulate",
  // A scope over a stretch of document: the controls inside it and the readouts that
  // follow them share one set of local symbols. Wolfram's `DynamicModule`, which is
  // what `Manipulate` is built on.
  "DynamicModule",
  // The controls (Wolfram's Control family) and the layout that arranges them: an
  // expression over these draws as an interface, with the controls' variables bound
  // through the page (https://github.com/enumeratio/notatio/wiki/Vdom).
  "Slider",
  "VerticalSlider",
  "Animator",
  "Knob",
  "Slider2D",
  "IntervalSlider",
  "SetterBar",
  "RadioButtonBar",
  "TogglerBar",
  "Toggler",
  "PopupMenu",
  "ListPicker",
  "Checkbox",
  "ColorSlider",
  "Locator",
  "InputField",
  "Dynamic",
  "Row",
  "Column",
  "Grid",
  "Panel",
  "Tooltip",
  "PaneSelector",
  "Labeled",
  // `Graphics(primitives, options)`: primitives in a frame of their own.
  "Graphics",
  // Graphics primitives: marks a plot draws in its own coordinates (`Epilog -> Point(…)`).
  "Point",
  "Line",
  "Arrow",
  "Circle",
  "Disk",
  "Polygon",
  "Rectangle",
  // compute-engine took these out of its library in 0.204.1 and 0.204.3 (CE-1912: a host declares them).
  "Segment",
  "GeometricVector",
  "Sphere",
  "Text",
  // What a `Graphics` reads besides: more primitives, the transforms, and the directives that style them.
  "AbsoluteDashing",
  "AbsolutePointSize",
  "AbsoluteThickness",
  "Annulus",
  "Arrowheads",
  "BSplineCurve",
  "BezierCurve",
  "Dashing",
  "Directive",
  "EdgeForm",
  "FaceForm",
  "GraphicsComplex",
  "GrayLevel",
  "Hue",
  "Opacity",
  "PointSize",
  "RGBColor",
  "Rotate",
  "Scale",
  "Style",
  "Thickness",
  "Translate",
  // What a `Graphics3D` reads besides: the solids, a transform by a matrix, and two directives for a lit drawer.
  "Ball",
  "Cone",
  "Cuboid",
  "Cylinder",
  "Ellipsoid",
  "GeometricTransformation",
  "Glow",
  "Hexahedron",
  "Parallelepiped",
  "Polyhedron",
  "Prism",
  "Pyramid",
  "Specularity",
  "Tetrahedron",
  "Tube",
];

export { GRAPHICS_OPTIONS } from "./graphics-options.ts";

/**
 * The engine's own `Histogram(data, bins)` computes the bins and rejects a lone argument at
 * the signature. Wolfram's one-argument `Histogram[data]` is the picture; widen the slot so it
 * holds, and hand a call with bins straight back to the native handler. Trailing options are
 * `Rule`s, which the signature admits since compute-engine types a `Rule` as `expression<Rule>`.
 * The signature otherwise mirrors the engine's, so nothing else changes.
 */
export function declareHistogram(ce: ComputeEngine): void {
  widenSignatureKeepingNative(ce, "Histogram", "(collection<any>, (list<number> | number | expression<Rule>)*) -> any");
  wrapOperator(
    ce,
    ["Histogram", [1]],
    (ops) => ops.slice(1).every((op) => ruleOf(op.json) !== undefined || isOptionList(op.json)),
    () => () => undefined,
  );
}

/** Graphics heads whose arguments are held as written, not canonicalised: see `declareGraphics`. */
const HELD_GRAPHICS: ReadonlySet<string> = new Set([
  "Show",
  "Variable",
  "Graphics",
  "Graphics3D",
  "ReImPlot",
  "AbsArgPlot",
  "ComplexContourPlot",
]);

/**
 * Typed as its coordinates' list: structures' `Midpoint` of two points dispatches on that type
 * (an undeclared head is `unknown`, and `(any*) -> any` hides it).
 */
const LIST_VALUED: ReadonlySet<string> = new Set(["Point"]);

export function declareGraphics(ce: ComputeEngine): void {
  // Inert: no `evaluate`, so the expression stays what it says, while its arguments
  // are canonicalised as usual -- an iterator typed as `(x, 0, 10)` in LaTeX arrives as a
  // `Tuple`, not a `Delimiter`, and a free parameter stays a free symbol. A head the
  // engine already knows (its own `Histogram`) is handled below rather than redeclared.
  for (const head of GRAPHICS_HEADS) {
    if (ce.lookupDefinition(head) || HELD_GRAPHICS.has(head)) continue;
    ce.declare(head, { signature: LIST_VALUED.has(head) ? "(any*) -> list<any>" : "(any*) -> any" });
  }

  // A `Show`'s layers are a spec its element reads as written: `IsPrime -> Teal` in a layer's
  // `ColorRules` names a property, which canonicalising would read as compute-engine's own
  // `IsPrime` applied to nothing. A `Variable(…)` declaration is held for the same reason
  // (`Where -> IsSquareFree && !IsSquare` names tests, not booleans).
  for (const head of HELD_GRAPHICS) {
    if (!ce.lookupDefinition(head)) ce.declare(head, { signature: "(any*) -> any", lazy: true });
  }

  declareHistogram(ce);

  // A cell holds its input: `Cell(1 + 1)` is the pair "1 + 1 → 2", not a cell of 2.
  if (!ce.lookupDefinition("Cell")) {
    // Its input is opaque, so `Cell(a := 5)` holds the assignment as written.
    ce.declare("Cell", {
      signature: "(any, any*) -> any",
      lazy: true,
      operands: (ops) => ops.map((_, i) => ({ kind: i === 0 ? "opaque" : "raw" })),
    });
  }

  // `Notebook([Cell(...), ...])` -- Wolfram's transcript: a `DynamicModule` configured
  // with a `List` of `Cell`s as its body, evaluated in document order in one shared scope
  // (`@notatio/frontend/transcript`). Held like `Cell`, for the same reason: the cells
  // are evaluated by whatever renders the notebook, one at a time, not by boxing the whole
  // tree at once. Variadic (`any*`), matching `DynamicModule` above: `Notebook` takes the
  // same trailing options (`TrackedSymbols`, `Evaluator`, …) `DynamicModule` does -- a
  // single-argument `(any) -> any` signature canonicalised `Notebook(cells, Evaluator ->
  // "Worker")` straight to an `unexpected-argument` error, silently dropping the option
  // (and, since the rendered element never saw `evaluator="worker"`, silently falling
  // back to local, page-thread evaluation).
  if (!ce.lookupDefinition("Notebook")) {
    ce.declare("Notebook", { signature: "(any*) -> any", lazy: true });
  }

  ce.declare("Image", {
    signature: "(string, number?, number?) -> expression",
    // A literal: evaluating it further would only take it apart.
    evaluate: (ops) => ce.box(["Image", ...ops.map((o) => o.json)] as never),
  });

  ce.declare("Rasterize", {
    signature: "(any, number?) -> expression",
    evaluate: (ops) => {
      const source = ops[0];
      if (!source) return undefined;
      // Already a picture: nothing to do.
      if (imageUri(source) !== undefined) return source;
      const svg = svgOf(source);
      if (svg === undefined) return undefined;
      if (!rasterizer) {
        // No pixels available here, but the document is still a picture a page can
        // draw, so hand back an Image rather than nothing.
        return ce.box(["Image", { str: svgDataUri(svg) }] as never);
      }
      const width = ops[1]?.re;
      const png = rasterizer(svg, Number.isFinite(width) ? { width } : undefined);
      return ce.box(["Image", { str: dataUri(png, "image/png") }] as never);
    },
  });
}
