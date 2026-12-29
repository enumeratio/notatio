// `ContourStyle` and `ContourLines` on the 2-D contour plots: the options as their lowering reads them, the lines the
// box draws with them, and the shader's paints, which are the box's lines or decline to it.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { BAND_LINE, LINE_OPACITY, LINE_WIDTH } from "../src/contour.ts";
import { onPage } from "../src/plot-color.ts";
import { colorOf, plainJson } from "../src/graphics-rules.ts";
import { fieldBoxOfData, fieldBoxOfGrids, fieldPaintsOf, fieldScalePaintsOf } from "../src/plot-lowering.ts";
import { OPTION_ISSUES, plotSettingsOf } from "../src/symbols.ts";

const ce = declaredEngine();

const settingsOf = (text: string): Record<string, string> => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return plotSettingsOf(plainJson(json as never) as never)!;
};

const [RED, BLUE] = [colorOf("Red")!, colorOf("Blue")!];
/** A contour plot as it is by default: its bands filled, its lines over them. */
const BANDS = "ContourPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2), Contours -> [-2, -1, 1, 2]";
/** Its lines alone. */
const SADDLE = `${BANDS}, ContourShading -> False`;
const CIRCLES = "ContourPlot([x^2 + y^2 == 1, x^2 + y^2 == 2, x^2 + y^2 == 3], (x, -2, 2), (y, -2, 2)";

const axis = Array.from({ length: 41 }, (_, k) => -2 + k / 10);
const gridOf = (f: (x: number, y: number) => number): number[][] => axis.map((y) => axis.map((x) => f(x, y)));
const saddle = gridOf((x, y) => x * x - y * y);
const circles = [1, 2, 3].map((r) => gridOf((x, y) => x * x + y * y - r));

interface Stroke {
  color: string;
  width: number;
  opacity: number;
  dashing: number[];
}
/** The lines of a field plot's box, in order: each `LineBox`'s `EdgeForm`. */
const strokesOf = (box: unknown): Stroke[] =>
  (box as [string, [string, unknown, { EdgeForm: [[string, number, number, number[]]] }][]])[1].map(
    ([, , { EdgeForm }]) => {
      const [[color, width, opacity, dashing]] = EdgeForm;
      return { color, width, opacity, dashing };
    },
  );

/** A contour plot's lines as its box draws them, and its shader's paints. */
const contoured = (option: string) => {
  const settings = settingsOf(`${SADDLE}${option})`);
  const strokes = strokesOf(fieldBoxOfGrids("ContourPlot", settings, [saddle], axis, axis));
  return { settings, strokes, paints: fieldScalePaintsOf("ContourPlot", settings, saddle) };
};

/** An equation plot's curves as its box draws them, and its shader's paints. */
const curved = (option: string) => {
  const settings = settingsOf(`${CIRCLES}${option})`);
  expect(settings["field"]).toBe("curves");
  const strokes = strokesOf(fieldBoxOfGrids("ContourPlot", settings, circles, axis, axis));
  return { strokes, paints: fieldPaintsOf("ContourPlot", settings, circles.length) };
};

test("ContourStyle and ContourLines reach the settings, and Automatic and True leave the plot's own", () => {
  for (const call of [SADDLE, CIRCLES, "ListContourPlot([[1, 2], [3, 4]]"]) {
    expect(settingsOf(`${call}, ContourStyle -> Red)`)["contour-style"]).toBe('"Red"');
    expect(settingsOf(`${call}, ContourStyle -> (Red, Blue))`)["contour-style"]).toBe('["List","Red","Blue"]');
    expect(settingsOf(`${call}, ContourStyle -> [Red, Blue])`)["contour-style"]).toBe('["List","Red","Blue"]');
    expect(settingsOf(`${call}, ContourStyle -> None)`)["contour-style"]).toBe('"None"');
    expect(settingsOf(`${call}, ContourLines -> False)`)["contour-lines"]).toBe("false");
    for (const option of ["ContourStyle -> Automatic", "ContourLines -> True", "ContourLines -> Automatic"]) {
      const settings = settingsOf(`${call}, ${option})`);
      expect([settings["contour-style"], settings["contour-lines"], settings[OPTION_ISSUES]]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    }
    for (const [option, attribute] of [
      ["ContourLines", "contour-lines"],
      ["ContourStyle", "contour-style"],
    ] as const) {
      const unread = settingsOf(`${call}, ${option} -> 3)`);
      expect(unread[attribute]).toBeUndefined();
      expect(unread[OPTION_ISSUES]).toContain(option);
    }
  }
});

test("ContourShading: the bands are filled unless it is False or None, and an equation's curves have none", () => {
  const kinds = (call: string, option: string) => {
    const settings = settingsOf(`${call}${option})`);
    return [settings["contour-shading"], settings[OPTION_ISSUES]];
  };
  const data = "[[0, 1, 2], [1, 2, 3], [2, 3, 4]]";
  for (const call of [BANDS, `ListContourPlot(${data}`]) {
    for (const option of ["", ", ContourShading -> True", ", ContourShading -> Automatic"])
      expect(kinds(call, option)).toEqual([undefined, undefined]);
    for (const option of [", ContourShading -> False", ", ContourShading -> None"])
      expect(kinds(call, option)).toEqual(["false", undefined]);
    // A list of colors is not read: it is said, and the bands keep the plot's own.
    const [shading, issue] = kinds(call, ", ContourShading -> [Red, Blue]");
    expect(shading).toBeUndefined();
    expect(issue).toContain("ContourShading");
  }
  const rasters = (box: unknown): number => JSON.stringify(box).split('"RasterBox"').length - 1;
  const drawn = (option: string): unknown =>
    fieldBoxOfGrids("ContourPlot", settingsOf(`${BANDS}${option})`), [saddle], axis, axis);
  expect(rasters(drawn(""))).toBe(1);
  expect(fieldScalePaintsOf("ContourPlot", settingsOf(`${BANDS})`), saddle)!.scale!.colors).toHaveLength(5);
  for (const option of [", ContourShading -> False", ", ContourShading -> None"]) {
    expect(rasters(drawn(option))).toBe(0);
    expect(strokesOf(drawn(option))).toHaveLength(4);
  }
  expect(rasters(fieldBoxOfData("ListContourPlot", settingsOf(`ListContourPlot(${data})`)))).toBe(1);
  expect(
    rasters(fieldBoxOfData("ListContourPlot", settingsOf(`ListContourPlot(${data}, ContourShading -> None)`))),
  ).toBe(0);
  // An equation's curve is a line whatever the shading says.
  for (const option of ["", ", ContourShading -> True"]) {
    const box = fieldBoxOfGrids("ContourPlot", settingsOf(`${CIRCLES}${option})`), circles, axis, axis);
    expect(rasters(box)).toBe(0);
    expect(strokesOf(box)).toHaveLength(3);
  }
});

test("one style draws every level's line, and the shader's lines are the box's", () => {
  const plain = contoured("");
  expect(plain.strokes).toHaveLength(4);
  for (const stroke of plain.strokes)
    expect([stroke.width, stroke.opacity, stroke.dashing]).toEqual([LINE_WIDTH, LINE_OPACITY, []]);

  // A color is drawn as written, opaque; the width stays the plot's own.
  const red = contoured(", ContourStyle -> Red");
  expect(red.strokes).toEqual(plain.strokes.map((stroke) => ({ ...stroke, color: RED, opacity: 1 })));
  expect(red.paints!.scale!.lines).toEqual({ colors: [RED, RED, RED, RED], opacity: 1 });
  expect(red.paints!.width).toBe(LINE_WIDTH);

  // A thickness alone keeps each level's color and the lines' opacity.
  const thick = contoured(", ContourStyle -> AbsoluteThickness(3)");
  expect(thick.strokes).toEqual(plain.strokes.map((stroke) => ({ ...stroke, width: 3 })));
  expect(thick.paints!.scale!.lines).toEqual({ ...plain.paints!.scale!.lines, opacity: LINE_OPACITY });
  // A level's own color reaches the shader as the page draws it; a written one as it is.
  expect(plain.paints!.scale!.lines!.colors).toEqual(plain.strokes.map((stroke) => onPage(stroke.color)));
  expect(thick.paints!.width).toBe(3);

  const styled = contoured(", ContourStyle -> Directive(Opacity(0.4, Blue), Thick)");
  expect(styled.strokes).toEqual(plain.strokes.map(() => ({ color: BLUE, width: 2.5, opacity: 0.4, dashing: [] })));
  expect(styled.paints!.scale!.lines).toEqual({ colors: [BLUE, BLUE, BLUE, BLUE], opacity: 0.4 });
  expect(styled.paints!.width).toBe(2.5);
});

test("a color a style writes is drawn as it is, and a level's own as the page draws the gradient's", () => {
  const scaled = (option: string): unknown[] => {
    const box = fieldBoxOfGrids("ContourPlot", settingsOf(`${SADDLE}${option})`), [saddle], axis, axis);
    return (box as [string, [string, unknown, { ColorScale?: boolean }][]])[1].map(([, , look]) => look.ColorScale);
  };
  expect(scaled("")).toEqual([true, true, true, true]);
  expect(scaled(", ContourStyle -> Thick")).toEqual([true, true, true, true]);
  expect(scaled(", ContourStyle -> (Red, Thick)")).toEqual([undefined, true, undefined, true]);
});

test("a list of styles is cycled over the levels in rising order", () => {
  const { strokes, settings } = contoured(", ContourStyle -> (Red, Blue, Thick)");
  expect(strokes.map((stroke) => stroke.color).slice(0, 2)).toEqual([RED, BLUE]);
  expect(strokes[3]!.color).toBe(RED);
  // The third style has no color: its level keeps its own, at the lines' opacity.
  expect(strokes[2]).toEqual({ ...contoured("").strokes[2]!, width: 2.5 });
  expect(settings["contour-style"]).toBe('["List","Red","Blue","Thick"]');

  // Colors alone are the shader's too, a level each.
  const colors = contoured(", ContourStyle -> (Red, Blue)");
  expect(colors.paints!.scale!.levels).toEqual([-2, -1, 1, 2]);
  expect(colors.paints!.scale!.lines!.colors).toEqual([RED, BLUE, RED, BLUE]);
  expect(colors.paints!.scale!.lines!.colors).toEqual(colors.strokes.map((stroke) => stroke.color));

  // A level whose style writes no color keeps its own, mixed as the page draws it, beside the written ones.
  const mixed = contoured(", ContourStyle -> (Red, Opacity(1))");
  expect(mixed.paints!.scale!.lines!.colors).toEqual(
    mixed.strokes.map((stroke, k) => (k % 2 === 0 ? RED : onPage(stroke.color))),
  );
});

test("None in a list hides the lines it falls to, on the box and on the shader", () => {
  const plain = contoured("");
  for (const list of ["(Red, None, Blue)", "[Red, None, Blue]"]) {
    const { settings, strokes, paints } = contoured(`, ContourStyle -> ${list}`);
    expect(settings["contour-style"]).toBe('["List","Red","None","Blue"]');
    expect(settings[OPTION_ISSUES]).toBeUndefined();
    // Levels -2, -1, 1, 2 take red, none, blue, red: the second draws no line.
    expect(strokes.map((stroke) => stroke.color)).toEqual([RED, BLUE, RED]);
    expect(paints!.scale!.levels).toEqual([-2, 1, 2]);
    expect(paints!.scale!.lines).toEqual({ colors: [RED, BLUE, RED], opacity: 1 });
  }
  // The lines left keep the plot's own look where their style says nothing.
  const some = contoured(", ContourStyle -> (None, Thick)");
  expect(some.strokes).toEqual([plain.strokes[1]!, plain.strokes[3]!].map((stroke) => ({ ...stroke, width: 2.5 })));
  expect(some.paints!.scale!.levels).toEqual([-1, 2]);
  expect(some.paints!.width).toBe(2.5);
  // The lines drawn share a width, whatever a hidden one's would have been; differing ones stay on the box.
  expect(contoured(", ContourStyle -> (Red, None, Directive(Blue, Thick))").paints).toBeUndefined();
  expect(contoured(", ContourStyle -> (Red, None, Directive(Blue, Thick))").strokes).toHaveLength(3);

  // Every entry `None` draws no line, as `ContourStyle -> None` does.
  const none = contoured(", ContourStyle -> (None, None)");
  expect(none.settings[OPTION_ISSUES]).toBeUndefined();
  expect(none.strokes).toEqual([]);
  expect(none.paints).toBeUndefined();

  // An entry that is no style is still unread.
  const unread = settingsOf(`${SADDLE}, ContourStyle -> (Red, None, 3))`);
  expect(unread["contour-style"]).toBeUndefined();
  expect(unread[OPTION_ISSUES]).toContain("ContourStyle");
});

test("None in a list hides an equation's curve, which the shader gives no edge", () => {
  const { strokes, paints } = curved(", ContourStyle -> (Red, None, Blue)");
  expect(strokes.map((stroke) => stroke.color)).toEqual([RED, BLUE]);
  expect(paints).toEqual({ edges: [RED, null, BLUE], width: LINE_WIDTH });
  const hidden = curved(", ContourStyle -> (None, None)");
  expect(hidden.strokes).toEqual([]);
  expect(hidden.paints).toBeUndefined();
});

test("lines a shader cannot draw stay on the box: dashes, and widths or opacities that differ by level", () => {
  const dashed = contoured(", ContourStyle -> Dashed");
  expect(dashed.strokes.every((stroke) => stroke.dashing.length === 2)).toBe(true);
  expect(dashed.paints).toBeUndefined();
  for (const option of [
    ", ContourStyle -> (Red, Directive(Blue, Dashed))",
    ", ContourStyle -> (Red, Thick)",
    ", ContourStyle -> (Red, Opacity(0.4, Blue))",
  ]) {
    const { strokes, paints } = contoured(option);
    expect(strokes).toHaveLength(4);
    expect(paints).toBeUndefined();
  }
});

test("ContourStyle -> None and ContourLines -> False draw no line, on the box alone", () => {
  for (const option of [
    ", ContourStyle -> None",
    ", ContourLines -> False",
    ", ContourStyle -> Red, ContourLines -> False",
  ]) {
    const { strokes, paints } = contoured(option);
    expect(strokes).toEqual([]);
    expect(paints).toBeUndefined();
  }
  expect(contoured(", ContourStyle -> Red, ContourLines -> True").strokes).toHaveLength(4);
});

/** A filled contour plot's bands and the lines over them as its box draws them, and its shader's paints. */
const banded = (option: string) => {
  const settings = settingsOf(`${BANDS}${option})`);
  const [raster, ...lines] = (fieldBoxOfGrids("ContourPlot", settings, [saddle], axis, axis) as [string, unknown[]])[1];
  expect(JSON.stringify(raster)).toContain("RasterBox");
  return { raster, strokes: strokesOf(["", lines]), paints: fieldScalePaintsOf("ContourPlot", settings, saddle) };
};

test("filled bands carry a thin, dark, half-clear line a level, on the box and the shader alike", () => {
  const { strokes, paints } = banded("");
  const thin = { color: BAND_LINE.color, width: BAND_LINE.width, opacity: BAND_LINE.opacity, dashing: [] };
  expect(strokes).toEqual([thin, thin, thin, thin]);
  expect(BAND_LINE).toEqual({ color: "#000000", opacity: 0.5, width: 0.5 });
  // The lines' color is the same on any page: the bands under them are.
  expect(paints!.scale!.lines).toEqual({ colors: strokes.map(() => "#000000"), opacity: 0.5 });
  expect(paints!.width).toBe(0.5);
  expect(paints!.scale!.levels).toEqual([-2, -1, 1, 2]);
  expect(paints!.scale!.colors).toHaveLength(5);
});

test("ContourStyle styles the lines over the bands, which stay as they are", () => {
  const plain = banded("");
  const red = banded(", ContourStyle -> Red");
  expect(red.raster).toEqual(plain.raster);
  expect(red.strokes).toEqual(plain.strokes.map((stroke) => ({ ...stroke, color: RED, opacity: 1 })));
  expect(red.paints!.scale).toEqual({ ...plain.paints!.scale, lines: { colors: [RED, RED, RED, RED], opacity: 1 } });
  // A look that names no color keeps the dark, half-clear line.
  const thick = banded(", ContourStyle -> Thick");
  expect(thick.strokes).toEqual(plain.strokes.map((stroke) => ({ ...stroke, width: 2.5 })));
  expect(thick.paints).toEqual({ ...plain.paints, width: 2.5 });
  // A hidden level keeps its band's edge and its place among the shader's levels, with no color for its line.
  const some = banded(", ContourStyle -> (None, Red)");
  expect(some.raster).toEqual(plain.raster);
  expect(some.strokes.map((stroke) => stroke.color)).toEqual([RED, RED]);
  expect(some.paints!.scale).toEqual({ ...plain.paints!.scale, lines: { colors: [null, RED, null, RED], opacity: 1 } });
  // Lines a shader cannot draw leave the whole plot to the box.
  for (const option of [", ContourStyle -> Dashed", ", ContourStyle -> (Red, Thick)"]) {
    expect(banded(option).strokes).toHaveLength(4);
    expect(banded(option).paints).toBeUndefined();
  }
});

test("ContourStyle -> None and ContourLines -> False leave filled bands bare, on both routes", () => {
  const plain = banded("");
  for (const option of [
    ", ContourStyle -> None",
    ", ContourLines -> False",
    ", ContourStyle -> Red, ContourLines -> False",
    ", ContourStyle -> (None, None)",
  ]) {
    const { raster, strokes, paints } = banded(option);
    expect(raster).toEqual(plain.raster);
    expect(strokes).toEqual([]);
    expect(paints).toEqual({
      edges: [],
      width: 0,
      scale: { colors: plain.paints!.scale!.colors, levels: [-2, -1, 1, 2] },
    });
  }
});

test("an equation's curves take the styles in order, and the shader's edges are the box's", () => {
  const plain = curved("");
  expect(plain.strokes).toHaveLength(3);
  expect(plain.paints).toEqual({ edges: plain.strokes.map((stroke) => stroke.color), width: LINE_WIDTH });

  const styled = curved(", ContourStyle -> (Red, Blue)");
  expect(styled.strokes.map((stroke) => stroke.color)).toEqual([RED, BLUE, RED]);
  expect(styled.paints).toEqual({ edges: [RED, BLUE, RED], width: LINE_WIDTH });

  const thick = curved(", ContourStyle -> Thick");
  expect(thick.strokes).toEqual(plain.strokes.map((stroke) => ({ ...stroke, width: 2.5 })));
  expect(thick.paints).toEqual({ ...plain.paints, width: 2.5 });

  // A shader's edge is opaque, solid and of the one width.
  for (const option of [
    ", ContourStyle -> Opacity(0.4, Red)",
    ", ContourStyle -> Dashed",
    ", ContourStyle -> (Red, Thick)",
  ]) {
    const { strokes, paints } = curved(option);
    expect(strokes).toHaveLength(3);
    expect(paints).toBeUndefined();
  }
  expect(curved(", ContourStyle -> Opacity(0.4, Red)").strokes[0]).toEqual({
    color: RED,
    width: LINE_WIDTH,
    opacity: 0.4,
    dashing: [],
  });
  for (const option of [", ContourStyle -> None", ", ContourLines -> False"]) {
    const { strokes, paints } = curved(option);
    expect(strokes).toEqual([]);
    expect(paints).toBeUndefined();
  }
});

test("ListContourPlot's lines take the same styles", () => {
  const data = "[[0, 1, 2, 3], [1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]]";
  const strokes = (option: string) =>
    strokesOf(
      fieldBoxOfData(
        "ListContourPlot",
        settingsOf(`ListContourPlot(${data}, Contours -> [1.5, 3.5], ContourShading -> False${option})`),
      ),
    );
  expect(strokes("")).toHaveLength(2);
  expect(strokes(", ContourStyle -> (Red, Dashed)").map((stroke) => [stroke.color, stroke.dashing.length])).toEqual([
    [RED, 0],
    [strokes("")[1]!.color, 2],
  ]);
  expect(strokes(", ContourStyle -> (None, Red)")).toEqual([{ ...strokes("")[1]!, color: RED, opacity: 1 }]);
  expect(strokes(", ContourStyle -> None")).toEqual([]);
  expect(strokes(", ContourLines -> False")).toEqual([]);
});

test("a filled ListContourPlot carries the same lines over its bands", () => {
  const data = "[[0, 1, 2, 3], [1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]]";
  const marks = (option: string) => {
    const settings = settingsOf(`ListContourPlot(${data}, Contours -> [1.5, 3.5]${option})`);
    const [raster, ...lines] = (fieldBoxOfData("ListContourPlot", settings) as [string, unknown[]])[1];
    expect(JSON.stringify(raster)).toContain("RasterBox");
    return strokesOf(["", lines]);
  };
  const thin = { color: BAND_LINE.color, width: BAND_LINE.width, opacity: BAND_LINE.opacity, dashing: [] };
  expect(marks("")).toEqual([thin, thin]);
  expect(marks(", ContourStyle -> (None, Red)")).toEqual([{ ...thin, color: RED, opacity: 1 }]);
  expect(marks(", ContourStyle -> None")).toEqual([]);
  expect(marks(", ContourLines -> False")).toEqual([]);
});
