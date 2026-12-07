// Codemod: `ColorFunction` takes a gradient's name or a function, and `Reverse` is retired (BL-650, BL-666).
//
//   node tools/codemods/color-function-forms.ts           rewrite the records and stories
//   node tools/codemods/color-function-forms.ts --check   list what it would change; exit 1 if anything
//
// In a call (an example's `expr` and `expected`, a component story):
// - `ColorFunction -> "y"`, a string naming an argument, is `ColorFunction -> y`: a string is a gradient's
//   name and nothing else (the wiki's Speculative-Plotting, §10.8);
// - `Reverse -> True`, an option sharing its name with a head, is gone, and the gradient it ran backwards
//   is written as Wolfram spells that, `ColorData(["Magma", "Reverse"])`. Over an argument it is
//   `ColorData(["Magma", "Reverse"], y)`. The gradient is the `ColorFunction`'s, else the `Gradient`'s
//   (which a reversed one replaces), else `"Viridis"`, the default; `Reverse -> False` is dropped;
// - an option written as a `Tuple` row in a call it touches is written as a `Rule`.
//
// After it: `UPDATE_FORMS=1 node packages/frontend/scripts/collect-forms.ts`,
// `node packages/reference/scripts/format-records.ts`.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const check = process.argv.includes("--check");
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const { headNames, readHead, readStories, STORIES_SUFFIX, updateHead, recordDirs, writeStories } = (await import(
  join(root, "packages/entry/src/node.ts")
)) as typeof import("../../packages/entry/src/node.ts");

type Json = unknown;

/** The `Name` of an option row key, bare or as a string literal. */
const nameOf = (key: Json): string | undefined =>
  typeof key === "string" ? (/^[A-Z]\w*$/.exec(key)?.[0] ?? /^'([A-Z]\w*)'$/.exec(key)?.[1]) : undefined;

/** The text of a string literal (`"'Magma'"`), or undefined for anything else. */
const stringOf = (node: Json): string | undefined =>
  typeof node === "string" ? /^'(.*)'$/.exec(node)?.[1] : undefined;

const rowOf = (node: Json): { name: string; value: Json } | undefined => {
  if (!Array.isArray(node) || node.length !== 3 || !["Tuple", "Rule", "KeyValuePair"].includes(node[0] as string))
    return undefined;
  const name = nameOf(node[1]);
  return name === undefined ? undefined : { name, value: node[2] };
};

const capitalize = (name: string): string => name[0]!.toUpperCase() + name.slice(1);
const rule = (name: string, value: Json): Json => ["Rule", name, value];
const reversed = (gradient: string, over?: Json): Json => [
  "ColorData",
  ["List", `'${capitalize(gradient)}'`, "'Reverse'"],
  ...(over === undefined ? [] : [over]),
];

/** A string naming one argument (a letter), as the symbol it names. */
const argumentOf = (value: Json): string | undefined => {
  const text = stringOf(value);
  return text !== undefined && /^[\p{L}]$/u.test(text) ? text : undefined;
};

function rewriteCall(call: Json[]): Json[] {
  let end = call.length;
  while (end > 1 && rowOf(call[end - 1]) !== undefined) end--;
  const rows = call.slice(end).map((node) => rowOf(node)!);
  const touched = rows.some(
    (r) => r.name === "Reverse" || (r.name === "ColorFunction" && argumentOf(r.value) !== undefined),
  );
  if (!touched) return call;
  const reverse = rows.find((r) => r.name === "Reverse");
  const flipped = reverse !== undefined && reverse.value === "True";
  const gradient = rows.find((r) => r.name === "Gradient");
  let colored = false;
  const out: Json[] = [];
  for (const { name, value } of rows) {
    if (name === "Reverse") continue;
    if (name === "Gradient" && flipped && rows.some((r) => r.name === "ColorFunction")) continue;
    if (name !== "ColorFunction") {
      out.push(rule(name, value));
      continue;
    }
    colored = true;
    const arg = argumentOf(value);
    const named =
      stringOf(value) ?? (Array.isArray(value) && value[0] === "ColorData" ? stringOf(value[1]) : undefined);
    if (arg !== undefined) {
      out.push(rule(name, flipped ? reversed(stringOf(gradient?.value) ?? "viridis", arg) : arg));
    } else if (flipped && named !== undefined) out.push(rule(name, reversed(named)));
    else out.push(rule(name, value));
  }
  if (flipped && !colored) out.push(rule("ColorFunction", reversed(stringOf(gradient?.value) ?? "viridis")));
  return [...call.slice(0, end), ...out];
}

function rewrite(node: Json): Json {
  if (!Array.isArray(node)) return node;
  const inner = node.map(rewrite);
  return typeof inner[0] === "string" && /^[A-Z]/.test(inner[0]) ? rewriteCall(inner) : inner;
}

const same = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);
const changed: string[] = [];

for (const { dir } of recordDirs(join(root, "packages"))) {
  for (const head of headNames(dir)) {
    const { entry } = readHead(dir, head);
    if (entry.examples === undefined) continue;
    const examples = entry.examples.map((e) => ({ ...e, expr: rewrite(e.expr), expected: rewrite(e.expected) }));
    const next = { ...entry, examples };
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
