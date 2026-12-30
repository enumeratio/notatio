// List every option a component story sets that the lowering reports as unread (`optionIssuesOf`),
// one line each: file, story, head, message. Exits 1 if there is any.
//
//   node packages/components/scripts/unread-story-options.ts

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readStories, STORIES_SUFFIX } from "@notatio/entry/node";
import { optionIssuesOf } from "@notatio/frontend/symbols";

type Json = Parameters<typeof optionIssuesOf>[0];

const dir = fileURLToPath(new URL("../reference/", import.meta.url));
const lines = new Set<string>();

function walk(node: Json, where: string): void {
  if (!Array.isArray(node)) return;
  if (typeof node[0] === "string")
    for (const issue of optionIssuesOf(node)) lines.add(`${where}\t${node[0]}\t${issue}`);
  for (const child of node) walk(child as Json, where);
}

for (const file of readdirSync(dir).filter((f) => f.endsWith(STORIES_SUFFIX)))
  for (const story of readStories(dir, file.slice(0, -STORIES_SUFFIX.length)))
    if (story.expr !== undefined) walk(story.expr as Json, `${file}#${story.id}`);

for (const line of lines) console.log(line);
if (lines.size > 0) process.exit(1);
