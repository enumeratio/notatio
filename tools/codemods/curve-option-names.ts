// Codemod: the curve heads of the plane take Wolfram's names for what they read, with no aliases.
//
//   node tools/codemods/curve-option-names.ts           rewrite the records and stories
//   node tools/codemods/curve-option-names.ts --check   list what it would change; exit 1 if anything
//
// In a call of `Plot`, `LogPlot`, `LogLinearPlot`, `LogLogPlot`, `ParametricPlot`, `ReImPlot`, `AbsArgPlot`,
// `ListPlot`, `ListLinePlot`, `ListLogPlot`, `ListLogLogPlot` or `DiscretePlot` (in an example's `expr` and
// `expected`, and in a component story):
// - `Label` is `PlotLabel` and `Legend` is `PlotLegends`;
// - `Samples` is `PlotPoints`, on the heads that sample an expression;
// - `XLabel -> x` and `YLabel -> y` are one `AxesLabel -> (x, y)`, where the first of them stood, `None` for the
//   axis a call does not caption; a call that also writes `AxesLabel` is listed for a hand to port, and left;
// - an option written as a `Tuple` row is written as a `Rule`.
// `Discrete` and `Mode` have no Wolfram name and stay (ours, declared).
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

/** The heads that sample an expression, whose sample count is `PlotPoints`. */
const SAMPLED = new Set(["Plot", "LogPlot", "LogLinearPlot", "LogLogPlot", "ParametricPlot", "ReImPlot", "AbsArgPlot"]);
const HEADS = new Set([...SAMPLED, "ListPlot", "ListLinePlot", "ListLogPlot", "ListLogLogPlot", "DiscretePlot"]);

/** A head's old names and what each is now. */
const renamesOf = (head: string): Readonly<Record<string, string>> => ({
  Label: "PlotLabel",
  Legend: "PlotLegends",
  ...(SAMPLED.has(head) && { Samples: "PlotPoints" }),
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

const SIDE_LABELS = ["XLabel", "YLabel"];
const byHand: string[] = [];

/** Option rows with `XLabel` and `YLabel` as one `AxesLabel -> (x, y)` where the first stood, the last of each the one read. */
function axesLabelled(head: string, rows: readonly Json[]): Json[] {
  const named = (name: string): Json => rows.map(rowOf).findLast((row) => row?.name === name)?.value;
  if (!rows.some((node) => SIDE_LABELS.includes(rowOf(node)!.name))) return [...rows];
  if (named("AxesLabel") !== undefined) {
    byHand.push(`${head}: ${SIDE_LABELS.join(" or ")} beside AxesLabel`);
    return [...rows];
  }
  const label: Json = ["Rule", "AxesLabel", ["Tuple", named("XLabel") ?? "None", named("YLabel") ?? "None"]];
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
    return ["Rule", renames[name] ?? name, value];
  });
  return [...call.slice(0, end), ...axesLabelled(call[0] as string, rows)];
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
        XLabel: "AxesLabel",
        YLabel: "AxesLabel",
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
