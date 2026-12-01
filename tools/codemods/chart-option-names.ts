// Codemod: chart and polar options take Wolfram's names (BL-630), with no aliases.
//
//   node tools/codemods/chart-option-names.ts           rewrite the records and stories
//   node tools/codemods/chart-option-names.ts --check   list what it would change; exit 1 if anything
//
// In a call of `BarChart`, `BarChart3D`, `PieChart`, `BoxWhiskerChart`, `Histogram`, `PolarPlot` or
// `ListPolarPlot` (in an example's `expr` and `expected`, and in a component story):
// - `Labels` is `ChartLabels` and `Label` is `PlotLabel`;
// - `ListPolarPlot`'s `Markers` is `PlotMarkers` (`True` is `Automatic`, `False` is `None`);
// - an option written as a `Tuple` row is written as a `Rule`.
// `PolarPlot`'s `Filled` and `ListPolarPlot`'s `Closed` have no Wolfram name and stay (ours, declared).
// In those heads' records, `options:` and `optionValues:` follow, and each head that reads a chart's
// labels declares `ChartLabels`. `Histogram`'s `Bins` is left: the bin spec is the second argument in
// Wolfram, and here that form computes compute-engine's counts instead of drawing.
//
// After it: `UPDATE_FORMS=1 node packages/frontend/scripts/collect-forms.ts`,
// `node packages/reference/scripts/format-records.ts`.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const check = process.argv.includes("--check");
// The checkout, not this file's place in it: a branch that predates the codemod runs it from `.scratch/`.
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const { headNames, readHead, readStories, STORIES_SUFFIX, updateHead, recordDirs, writeStories } = (await import(
  join(root, "packages/entry/src/node.ts")
)) as typeof import("../../packages/entry/src/node.ts");

type Json = unknown;

const CHART_LABELS = ["BarChart", "PieChart", "BoxWhiskerChart"];
const HEADS = new Set([...CHART_LABELS, "BarChart3D", "Histogram", "PolarPlot", "ListPolarPlot"]);
const RENAMES: Readonly<Record<string, string>> = { Labels: "ChartLabels", Label: "PlotLabel" };

const nameOf = (key: Json): string | undefined => {
  if (typeof key === "string") return /^[A-Z]\w*$/.test(key) ? key : /^'([A-Z]\w*)'$/.exec(key)?.[1];
  return undefined;
};

/** `[Tuple|Rule|KeyValuePair, Name, value]` with a capitalized name: an option row. */
const rowOf = (node: Json): { name: string; value: Json } | undefined => {
  if (!Array.isArray(node) || node.length !== 3 || !["Tuple", "Rule", "KeyValuePair"].includes(node[0] as string))
    return undefined;
  const name = nameOf(node[1]);
  return name === undefined ? undefined : { name, value: node[2] };
};

/** A call's trailing option rows, renamed and written as `Rule`s. */
function rewriteCall(call: Json[]): Json[] {
  const head = call[0] as string;
  let end = call.length;
  while (end > 1 && rowOf(call[end - 1]) !== undefined) end--;
  const rows = call.slice(end).flatMap((node): Json[] => {
    const { name, value } = rowOf(node)!;
    if (head === "ListPolarPlot" && name === "Markers")
      return [["Rule", "PlotMarkers", value === "True" ? "Automatic" : value === "False" ? "None" : value]];
    if (RENAMES[name] !== undefined) return [["Rule", RENAMES[name], value]];
    return [["Rule", name, value]];
  });
  return [...call.slice(0, end), ...rows];
}

function rewrite(node: Json): Json {
  if (!Array.isArray(node)) return node;
  const inner = node.map(rewrite);
  return typeof inner[0] === "string" && HEADS.has(inner[0]) ? rewriteCall(inner) : inner;
}

const same = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);
const changed: string[] = [];

/** The names a head's examples set as options: `Rule` rows after the positional arguments. */
function usedOptions(head: string, examples: readonly { expr: Json }[]): string[] {
  const used: string[] = [];
  const walk = (node: Json): void => {
    if (!Array.isArray(node)) return;
    if (node[0] === head)
      for (const arg of node.slice(1))
        if (Array.isArray(arg) && arg[0] === "Rule" && typeof arg[1] === "string") used.push(arg[1]);
    node.forEach(walk);
  };
  examples.forEach((e) => walk(e.expr));
  return used;
}

/** A head's `options:` after the renames, with what its examples set and the labels option a chart declares. */
function optionList(head: string, options: readonly string[], examples: readonly { expr: Json }[]): string[] {
  const out = options.map((o) => (head === "ListPolarPlot" && o === "Markers" ? "PlotMarkers" : (RENAMES[o] ?? o)));
  if (CHART_LABELS.includes(head)) out.push("ChartLabels");
  return [...new Set([...out, ...usedOptions(head, examples)])].toSorted();
}

for (const { dir } of recordDirs(join(root, "packages"))) {
  for (const head of headNames(dir)) {
    const { entry } = readHead(dir, head);
    const examples = (entry.examples ?? []).map((e) => ({
      ...e,
      expr: rewrite(e.expr),
      expected: rewrite(e.expected),
    }));
    let next = { ...entry, examples: entry.examples === undefined ? undefined : examples };
    if (HEADS.has(head)) {
      const options = optionList(head, entry.options ?? [], examples);
      const values = Object.fromEntries(
        Object.entries(entry.optionValues ?? {}).map(([k, v]) =>
          head === "ListPolarPlot" && k === "Markers" ? ["PlotMarkers", v] : [RENAMES[k] ?? k, v],
        ),
      );
      next = {
        ...next,
        ...(options.length > 0 && { options }),
        ...(entry.optionValues !== undefined && { optionValues: values }),
      };
    }
    if (next.examples === undefined) delete (next as { examples?: unknown }).examples;
    if (same(next, entry)) continue;
    changed.push(`${dir}/${head}`);
    if (!check) await updateHead(dir, head, { entry: next as typeof entry });
  }
}

const stories = join(root, "packages/components/reference");
if (existsSync(stories)) {
  for (const file of readdirSync(stories).filter((f) => f.endsWith(STORIES_SUFFIX))) {
    const name = file.slice(0, -STORIES_SUFFIX.length);
    const before = readStories(stories, name);
    const after = before.map((s) => {
      const expr = (s as { expr?: Json }).expr;
      return expr === undefined ? s : { ...s, expr: rewrite(expr) };
    });
    if (same(before, after)) continue;
    changed.push(join(stories, file));
    if (!check) await writeStories(stories, name, after as typeof before);
  }
}

for (const path of changed) console.log(path);
if (check && changed.length > 0) process.exit(1);
