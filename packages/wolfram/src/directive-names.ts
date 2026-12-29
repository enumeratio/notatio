// Wolfram's named colors and style words: symbols that stand for a graphics directive (`Red` is
// `RGBColor[1, 0, 0]`, `Thick` is `Thickness[Large]`), and the size words a directive takes. Ours
// read the same names inside a `Graphics` and a `PlotStyle`, so in an argument position they are
// Wolfram's own, never a free variable. A color of ours Wolfram does not name (`Gold`, `Teal`) is
// not here, and is written in our context. `tests/to-wolfram.test.ts` holds every name to `System``.

/** The named colors. */
const COLORS = [
  "Red",
  "Green",
  "Blue",
  "Black",
  "White",
  "Gray",
  "Cyan",
  "Magenta",
  "Yellow",
  "Brown",
  "Orange",
  "Pink",
  "Purple",
];

export const DIRECTIVE_NAMES: readonly string[] = [
  ...COLORS,
  ...COLORS.filter((color) => color !== "Black" && color !== "White").map((color) => `Light${color}`),
  "Transparent",
  "Thin",
  "Thick",
  "Dashed",
  "Dotted",
  "DotDashed",
  "Tiny",
  "Small",
  "Medium",
  "Large",
];

/**
 * The words a plot's options are set to and the wrappers they take: where a fill or a legend goes
 * (`Filling -> Bottom`, `Placed(names, Below)`), the two words nearly every option takes
 * (`Automatic`, `None`), the extent words (`Mesh -> Full`, `PlotRange -> All`), and `Callout`
 * around a curve. Wolfram's own in an argument position, as the directive names are.
 */
export const PLOT_WORDS: readonly string[] = [
  "Automatic",
  "None",
  "All",
  "Full",
  "Axis",
  "Top",
  "Bottom",
  "Left",
  "Right",
  "Above",
  "Below",
  "Before",
  "After",
  "Placed",
  "Callout",
];

/**
 * The distances `DistanceFunction` is set to by name (`DistanceFunction -> ManhattanDistance`): each
 * Wolfram's function of two vectors, and its own in an argument position.
 */
export const DISTANCE_NAMES: readonly string[] = [
  "EuclideanDistance",
  "SquaredEuclideanDistance",
  "ManhattanDistance",
  "ChessboardDistance",
  "CosineDistance",
];
