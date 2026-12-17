import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseExpression } from "@notatio/formats/expression";
import { afterAll, expect, test } from "vite-plus/test";
import { boxTag } from "../src/box-tags.ts";
import { controlNames, DRAWING_SYMBOLS, markupOf, renderingOf, visualSymbol } from "../src/symbols.ts";

// A head that draws, and the component that draws it. The corpus is one expression per
// visual symbol plus the shapes that matter -- an iterator with and without a range, a
// family head with and without a member named, a Manipulate whose body is a plot and
// one whose body is a bare expression -- rendered to the tag/attributes/children a page
// would get. Golden JSON compared with `toEqual` (AGENTS.md); regenerate with
// `UPDATE_SYMBOLS=1 vp test` after an intended change.
const CORPUS = [
  "Plot(Sin(x), (x, 0, 10))",
  "Plot(Sin(x))",
  "Plot3D(x * y, (x, -1, 1), (y, -1, 1))",
  'ContourPlot(x^2 + y^2, (x, -2, 2), (y, -2, 2), XLabel -> "x", YLabel -> "y")',
  "ListContourPlot([[0, 1], [1, 0]])",
  'DensityPlot(Sin(x) * Cos(y), (x, 0, 6), (y, 0, 6), XLabel -> "x", YLabel -> "y")',
  "ListDensityPlot([[0, 1], [1, 0]])",
  "PolarPlot(1 + Cos(t), (t, 0, 2 * Pi))",
  "ListPolarPlot([[0, 1], [1.57, 2]])",
  'VectorPlot((-y, x), (x, -2, 2), (y, -2, 2), XLabel -> "x", YLabel -> "y")',
  "StreamPlot((-y, x), (x, -2, 2), (y, -2, 2))",
  "ComplexPlot(Zeta(z), z)",
  "ComplexPlot3D(1/(z^2 + 1), (z, -2 - 2 * i, 2 + 2 * i))",
  "ComplexPlot3D(Gamma(z), z)",
  "ListPlot([1, 4, 9, 16])",
  "ListLinePlot([[0, 1], [1, 3], [2, 2]])",
  "BarChart([3, 1, 4, 1, 5])",
  "Histogram([1, 2, 2, 3, 3, 3])",
  "PieChart([1, 2, 3])",
  "BoxWhiskerChart([[1, 2, 3, 4, 5], [2, 4, 6, 8]])",
  "ArrayPlot([[1, 0], [0, 1]])",
  "DiscretePlot([1, 2, 4, 8])",
  "Chart([3, 1, 4, 1, 5])",
  'Chart([1, 2, 3], "pie")',
  "ListPlot3D([[1, 2], [3, 4]])",
  "BarChart3D([[1, 2], [3, 4]])",
  "Plot3D(Sin(x) * y, (x, 0, 3), (y, 0, 3), PlotLegends -> True)",
  "Graphics3D(Line(KnotCurve(TorusKnot(2, 3))), Closed -> True, Torus -> (2, 1))",
  "GraphPlot([[1, 2], [2, 3]])",
  "TreeGraph([[1, 2], [1, 3]])",
  'LayeredGraphPlot([[1, 2], [2, 3]], PlotLabel -> "layers")',
  "TorusSquare(2, 3, Phase -> 0.32, Dials -> False)",
  "CollectionTable(Subsets(4))",
  "Manipulate(Plot(Sin(a * x), (x, 0, 10)), (a, 1, 5))",
  "Manipulate(Sin(a) + b, (a, 0, 5, 0.5), ((b, 2), 0, 3))",
  // No tuples: the controls are inferred from the free symbols, or from a bare name.
  "Manipulate(Sin(a) * b)",
  "Manipulate(Plot(Sin(a * x), (x, 0, 10)), a, (b, 0, 1))",
  // With no controls written, a bare body is drawn as the plot its axis letters imply.
  "Manipulate(Sin(a * x))",
  "Manipulate(Sin(a * x) * y + b)",
  "Manipulate(z ^ 2 + c)",
  // ...unless there is no unambiguous plot variable or no control to move it, or controls are written (a readout).
  "Manipulate(Sin(a * x), (a, 1, 5))",
  "Manipulate(Sin(x) * y)",
  "Manipulate(Sin(a * t) + b)",
  'Image("data:image/png;base64,AAA")',
  "Sin(x) + 1",
  // A cell: the held input, its forms, and the value it should come to.
  "Cell(PowerModList(3, 1/2, 11))",
  'Cell(1 + 1, InForm -> "InputForm", OutForm -> "TraditionalForm", Expected -> 2)',
  // A transcript: `DynamicModule`/`Notebook` over a `List` of `Cell`s lowers each cell
  // to its own child, in document order -- one shared scope, not one child per module.
  "DynamicModule([Cell(1 + 1), Cell(2 + 2)])",
  "Notebook([Cell(1 + 1), Cell(2 + 2)])",
  // Reactive: `TrackedSymbols` lowers to one attribute, `all` or a symbol list.
  "DynamicModule([Cell(b := a + 1), Cell(a := 5), Cell(b^2)], TrackedSymbols -> All)",
  "DynamicModule([Cell(a := 5)], TrackedSymbols -> [a, b])",
  // The controls: a variable, or a variable with its start; a range or a list; and the
  // scope that binds them when anything else reads the variable.
  "Slider(k, (0, 5))",
  "Slider((k, 2), (0, 5, 0.5))",
  "VerticalSlider(h, (0, 10, 1))",
  "Animator(t, (0, 6.28, 0.05))",
  "Knob(n, (1, 8, 1))",
  "IntervalSlider((r, (1, 3)), (0, 5, 0.5))",
  "Slider2D((p, (0.3, 0.6)), ((0, 0), (1, 1)), 0.01)",
  "SetterBar(k, [2, 3, 5, 7])",
  'RadioButtonBar((q, 2), [Labeled(1, "one"), Labeled(2, "two")])',
  "TogglerBar((s, [1, 3]), [1, 2, 3, 4, 5])",
  "Toggler(on)",
  'Toggler(size, ["a few", "several", "many"])',
  "PopupMenu(n, [4, 5, 6, 8])",
  "ListPicker(L, [2, 3, 5, 7, 11])",
  "Checkbox((c, True))",
  'ColorSlider((c, "#3451b2"))',
  "InputField((f, Sin(x)))",
  "Locator((p, (1, 0.5)))",
  "Dynamic(k^2)",
  // Layout, and the implicit scope: `k` is declared by the slider and read by the rest.
  "Row([Slider((k, 2), (0, 5)), Dynamic(k^2)])",
  'Column([Slider(k, (0, 5)), "so", k^2])',
  "Grid([[Slider(a, (0, 1)), Slider(b, (0, 1))], [a + b, a * b]])",
  'Panel(Labeled(Checkbox(on), "on?"))',
  "Row([Plot(Sin(k * x), (x, 0, 10)), Slider((k, 1), (1, 5))])",
  // Options: trailing rules, singly or in a list, leftmost winning; a drawable option
  // (`Epilog`) is a slotted child, the rest are attributes.
  "Plot(Sin(x), (x, 0, 10), PlotRange -> (-1, 1), Epilog -> Point((1, 0.5)))",
  'Plot(Sin(x), (x, 0, 10), [PlotLabel -> "sine", GridLines -> True], PlotLabel -> "no")',
  // Colors: `ColorFunction` names one of our gradients (any case, or `ColorData`, run backwards with
  // `"Reverse"`); `x`/`y` is `Plot`'s `color-by`; a Wolfram scheme we don't have is dropped; the rest are plain options.
  "Plot(Sin(x), (x, 0, 10), ColorFunction -> y)",
  'Plot(Sin(x), (x, 0, 10), ColorFunction -> "y")',
  'Plot(Sin(x), (x, 0, 10), ColorFunction -> ColorData(["Magma", "Reverse"], y))',
  'Plot([Sin(x), Cos(x)], (x, 0, 10), Discrete -> "set1")',
  'DensityPlot(Sin(x) * Cos(y), (x, 0, 6), (y, 0, 6), ColorFunction -> ColorData("Turbo"))',
  'DensityPlot(Sin(x) * Cos(y), (x, 0, 6), (y, 0, 6), ColorFunction -> "Rainbow")',
  'ArrayPlot([[1, 0], [0, 2]], ColorFunction -> "cividis")',
  'Slider(k, (0, 5), Appearance -> "Labeled")',
  // TestResultObject (@notatio/evaluation's VerificationTest): a Success with an
  // actual output, a Failure that also carries the expected value, and an Error/Aborted
  // that has no ActualOutput to show.
  // A plot labeled by prose over the variables its label declares: the label a child.
  'Labeled(Show(LatticeTiles(QuadraticIntegers(_d), ColorRules -> [IsPrime -> Teal]), Selection -> _s), StringTemplate("d = \\{_d\\}"), Bottom, Variables -> [_d -> -5, _s -> []])',
  'TestResultObject(KeyValuePair("Outcome", "Success"), KeyValuePair("Input", 1 + 1), KeyValuePair("ActualOutput", 2), KeyValuePair("AbsoluteTimeUsed", 0))',
  'TestResultObject(KeyValuePair("Outcome", "Failure"), KeyValuePair("Input", 1 + 1), KeyValuePair("ExpectedOutput", 3), KeyValuePair("ActualOutput", 2), KeyValuePair("AbsoluteTimeUsed", 0), KeyValuePair("TestID", "adds"))',
  'TestResultObject(KeyValuePair("Outcome", "Aborted"), KeyValuePair("Input", FactorInteger(n)), KeyValuePair("ExpectedOutput", Missing), KeyValuePair("AbsoluteTimeUsed", 0.05))',
];

const GOLDEN = fileURLToPath(new URL("./symbols.golden.json", import.meta.url));
const updating = process.env.UPDATE_SYMBOLS === "1";
const golden: Record<string, unknown> = updating ? {} : JSON.parse(readFileSync(GOLDEN, "utf8"));
const fresh: Record<string, unknown> = {};

for (const src of CORPUS) {
  test(`rendering: ${src}`, () => {
    const { json, errors } = parseExpression(src);
    expect(errors).toEqual([]);
    const rendering = renderingOf(json);
    const result = { rendering, markup: rendering === undefined ? undefined : markupOf(rendering) };
    if (updating) {
      fresh[src] = result;
      return;
    }
    expect(result).toEqual(golden[src]);
  });
}

afterAll(() => {
  if (updating) writeFileSync(GOLDEN, JSON.stringify(fresh, null, 2) + "\n");
});

// Tags a family shares: a member picked by an argument shape (`ListContourPlot`'s data grid
// vs `ContourPlot`'s expression + iterators) needs no `fixed` attribute of its own, unlike a
// member picked by a fixed `type` (`TreeGraph` on `graphics-box`) -- so membership is titled
// on the shared tag, not on whether `fixed` is set.
const FAMILY_TAGS = [
  "slider-box", // VerticalSlider: a SliderBox standing up
  "color-setter-box", // ColorSlider: Wolfram boxes it as a ColorSetterBox
  "graphics-3d-box", // Plot3D, ListPlot3D, BarChart3D and Graphics3D lower to their data, drawn by one element
  "graphics-box", // Plot, BarChart and kin lower to their data; Permutahedron(4) and kin display as Show(PolytopeFaces(…)); values as Show(frame(…))
];

test("every visual symbol's tag is its name, kebab-cased, or its family's", () => {
  const kebab = (head: string): string => "notatio-" + head.replace(/([a-z])([A-Z0-9])/g, "$1-$2").toLowerCase();
  for (const s of DRAWING_SYMBOLS) {
    // `Notebook` is Wolfram's name for the transcript configuration -- a `DynamicModule`
    // whose body is a `List` of `Cell`s -- so it deliberately shares `DynamicModule`'s
    // tag rather than getting a `notatio-notebook` of its own.
    if (s.head === "Notebook") {
      expect(s.tag).toBe("dynamic-module-box");
      continue;
    }
    if (s.tag === kebab(s.head) || s.tag === boxTag(`${s.head}Box`)) continue;
    expect(FAMILY_TAGS, s.head).toContain(s.tag);
  }
  expect(visualSymbol("Sin")).toBeUndefined();
  expect(visualSymbol("Plot")?.tag).toBe("graphics-box");
});

test("a polytope displays as its faces in a Show, as a Polyhedron does as Graphics3D", () => {
  const rendering = renderingOf(parseExpression("Permutahedron(4)").json);
  expect(rendering?.tag).toBe("graphics-box");
  expect(rendering?.attributes.value).toMatch(/^Show\(\s*PolytopeFaces\(Permutahedron\(4\)\)/);
});

test("a combinatorial value displays as its frame's Show, and only when its frame reads it", () => {
  const rendering = renderingOf(parseExpression("Permutation([3, 1, 2])").json);
  expect(rendering?.tag).toBe("graphics-box");
  expect(rendering?.attributes.value).toMatch(/^Show\(\s*StrandDiagram\(Permutation\(\[3, 1, 2\]\)\)/);
  expect(renderingOf(parseExpression("Subset(A, B)").json)).toBeUndefined();
});

test("the controls' variables are collected, and only where they are declared", () => {
  const { json } = parseExpression("Row([Slider(k, (0, 5)), Dynamic(k^2), Checkbox(on)])");
  expect([...controlNames(json)].toSorted()).toEqual(["k", "on"]);
  expect(controlNames(parseExpression("Sin(k)").json).size).toBe(0);
});

test("a braid displays as its strand diagram in a Show", () => {
  const rendering = renderingOf(parseExpression("Braid(3, [1, -2, 1])").json);
  expect(rendering?.tag).toBe("graphics-box");
  expect(rendering?.attributes.value).toMatch(/^Show\(\s*StrandDiagram\(Braid\(3, \[1, -2, 1\]\)\)/);
});
