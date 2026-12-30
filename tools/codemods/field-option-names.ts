// Codemod: the 2-D field heads' options take Wolfram's names, with no aliases.
//
//   node tools/codemods/field-option-names.ts           rewrite the records and stories
//   node tools/codemods/field-option-names.ts --check   list what it would change; exit 1 if anything
//
// In a call of `ContourPlot`, `DensityPlot`, `RegionPlot`, `ListContourPlot`, `ListDensityPlot`,
// `ComplexContourPlot`, `VectorPlot`, `StreamPlot`, `ListVectorPlot` or `ListStreamPlot` (in an example's `expr`
// and `expected`, and in a component story):
// - `Label` is `PlotLabel` and `Legend` is `PlotLegends`;
// - `ZRange -> "zmin,zmax"` is `PlotRange -> (zmin, zmax)`;
// - `N` is `VectorPoints` on the vector plots and `StreamPoints` on the stream plots;
// - `XLabel -> x` and `YLabel -> y` are one `FrameLabel -> (x, y)`, where the first of them stood, `None` for the
//   side a call does not caption; a call that also writes `FrameLabel` is listed for a hand to port, and left;
// - an option written as a `Tuple` row is written as a `Rule`.
// `Steps` has no Wolfram name and stays (ours, declared), as does `Axes -> "false"`.
// In those heads' records, `options:` and `optionValues:` follow.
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

const POINTS: Readonly<Record<string, string>> = {
  VectorPlot: "VectorPoints",
  ListVectorPlot: "VectorPoints",
  StreamPlot: "StreamPoints",
  ListStreamPlot: "StreamPoints",
};
const HEADS = new Set([
  "ContourPlot",
  "DensityPlot",
  "RegionPlot",
  "ListContourPlot",
  "ListDensityPlot",
  "ComplexContourPlot",
  ...Object.keys(POINTS),
]);

/** A head's old names and what each is now. */
const renamesOf = (head: string): Readonly<Record<string, string>> => ({
  Label: "PlotLabel",
  Legend: "PlotLegends",
  ...(head.endsWith("DensityPlot") && { ZRange: "PlotRange" }),
  ...(POINTS[head] !== undefined && { N: POINTS[head] }),
});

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

/** `ZRange`'s `"zmin,zmax"` as the pair `PlotRange` reads; another value is left as written. */
const rangeOf = (value: Json): Json => {
  const ends = typeof value === "string" ? /^'([^']*)'$/.exec(value)?.[1]?.split(",").map(Number) : undefined;
  return ends?.length === 2 && ends.every(Number.isFinite) ? ["Tuple", ...ends] : value;
};

const SIDE_LABELS = ["XLabel", "YLabel"];
const byHand: string[] = [];

/** Option rows with `XLabel` and `YLabel` as one `FrameLabel -> (x, y)` where the first stood, the last of each the one read. */
function frameLabelled(head: string, rows: readonly Json[]): Json[] {
  const named = (name: string): Json => rows.map(rowOf).findLast((row) => row?.name === name)?.value;
  if (!rows.some((node) => SIDE_LABELS.includes(rowOf(node)!.name))) return [...rows];
  if (named("FrameLabel") !== undefined) {
    byHand.push(`${head}: ${SIDE_LABELS.join(" or ")} beside FrameLabel`);
    return [...rows];
  }
  const label: Json = ["Rule", "FrameLabel", ["Tuple", named("XLabel") ?? "None", named("YLabel") ?? "None"]];
  const first = rows.findIndex((node) => SIDE_LABELS.includes(rowOf(node)!.name));
  return rows.flatMap((node, at) => (at === first ? [label] : SIDE_LABELS.includes(rowOf(node)!.name) ? [] : [node]));
}

/** A call's trailing option rows, renamed and written as `Rule`s. */
function rewriteCall(call: Json[]): Json[] {
  const renames = renamesOf(call[0] as string);
  let end = call.length;
  while (end > 1 && rowOf(call[end - 1]) !== undefined) end--;
  const rows = call.slice(end).map((node): Json => {
    const { name, value } = rowOf(node)!;
    return ["Rule", renames[name] ?? name, name === "ZRange" && renames[name] !== undefined ? rangeOf(value) : value];
  });
  return [...call.slice(0, end), ...frameLabelled(call[0] as string, rows)];
}

function rewrite(node: Json): Json {
  if (!Array.isArray(node)) return node;
  const inner = node.map(rewrite);
  return typeof inner[0] === "string" && HEADS.has(inner[0]) ? rewriteCall(inner) : inner;
}

const same = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);
const changed: string[] = [];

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
      const renames: Readonly<Record<string, string>> = {
        ...renamesOf(head),
        XLabel: "FrameLabel",
        YLabel: "FrameLabel",
      };
      const options = [...new Set((entry.options ?? []).map((o) => renames[o] ?? o))].toSorted();
      const values = Object.fromEntries(Object.entries(entry.optionValues ?? {}).map(([k, v]) => [renames[k] ?? k, v]));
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
for (const note of new Set(byHand)) console.error(`by hand: ${note}`);
if (check && changed.length > 0) process.exit(1);
