// An option's word reads the same written as a symbol or as a string: `Lighting -> Neutral` and `Lighting -> "Neutral"`.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { graphics3dSettingsOf, OPTION_ISSUES, plotSettingsOf } from "../src/symbols.ts";

const ce = declaredEngine();

const settingsOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  const plain = plainJson(json as never) as never;
  return (plotSettingsOf(plain) ?? graphics3dSettingsOf(plain))!;
};

const surface = (option: string) => `Plot3D(x*y, (x, 0, 1), (y, 0, 1), ${option})`;
const curve = (option: string) => `Plot(x, (x, 0, 1), ${option})`;
const field = (option: string) => `ContourPlot(x*y, (x, 0, 1), (y, 0, 1), ${option})`;

/** An option, a word it reads, and a setting the word must leave (undefined: the word is the default, and leaves none). */
const WORDS: [string, string, (option: string) => string, [string, string]?][] = [
  ["Lighting", "Neutral", surface, ["lighting", "Neutral"]],
  ["Lighting", "None", surface, ["lighting", "None"]],
  ["Lighting", "Automatic", surface],
  ["Gpu", "True", surface, ["gpu", "true"]],
  ["Gpu", "Automatic", surface],
  ["Mesh", "None", surface, ["mesh", "None"]],
  ["ViewPoint", "Top", surface],
  ["BoxRatios", "Automatic", surface],
  ["GridLines", "Automatic", curve, ["grid", "true"]],
  ["GridLines", "None", curve, ["grid", "false"]],
  ["PlotLegends", "None", curve, ["legend", "false"]],
  ["ContourLines", "True", field],
  ["ContourShading", "None", field, ["contour-shading", "false"]],
  ["PolarGridLines", "Automatic", (option) => `PolarPlot(t, (t, 0, 1), ${option})`, ["polar-grid-angles", "auto"]],
  ["PlotMarkers", "None", (option) => `ListPolarPlot([1, 2, 3], ${option})`, ["markers", "false"]],
];

test.each(WORDS)("%s -> %s reads the same as a symbol and as a string", (option, word, plot, setting) => {
  const symbol = settingsOf(plot(`${option} -> ${word}`));
  const string = settingsOf(plot(`${option} -> "${word}"`));
  expect(symbol[OPTION_ISSUES]).toBeUndefined();
  if (setting) expect(symbol[setting[0]]).toBe(setting[1]);
  expect(string).toEqual(symbol);
});

test("a word an option does not read is reported in either spelling", () => {
  for (const value of ["Soft", '"Soft"']) {
    const settings = settingsOf(surface(`Lighting -> ${value}`));
    expect(settings[OPTION_ISSUES]).toContain("Lighting");
    expect(settings.lighting).toBeUndefined();
  }
  expect(settingsOf(surface('Gpu -> "Sometimes"'))[OPTION_ISSUES]).toContain("Gpu");
});

test('PlotLegends -> "Expressions" is read, as its message says', () => {
  const settings = settingsOf(curve('PlotLegends -> "Expressions"'));
  expect(settings[OPTION_ISSUES]).toBeUndefined();
  expect(settings.legend).toBe("true");
});
