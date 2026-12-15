// Codemod: Epsil text stored in the tree moves to compute-engine 0.222's syntax.
//
//   node tools/codemods/epsil-0222.ts           rewrite the tracked files
//   node tools/codemods/epsil-0222.ts --check   list what it would change; exit 1 if anything
//
// Rewrites, in the Epsil text of the places below:
// - `and`, `or` and `not` as identifiers are written verbatim, in backticks (`` `and` ``): they are operators now;
// - a dictionary entry `key -> value` is `key: value` where the key is a plain name or the string of one (the same
//   string key), else `"key": value`;
// - a dictionary after a function arrow, `=> {a: 1}`, is parenthesized, `=> ({a: 1})`, and `=> {}` is `=> ({})`:
//   a block opens there now;
// - a brace in an ordinary string is escaped, `\{` and `\}` (a StringTemplate's holes too: the template wants them
//   as text), and an old `\(name)` interpolation is `{name}`.
// Everything else in the text is copied as it is. Strings (otherwise), `//`, `#` and `/* */` comments, `#"…"#` extended
// strings, `$…$` LaTeX islands and verbatim names are never read inside.
// Run it once, on text written before 0.222: a string that already interpolates (`"Hello {name}"`) would have its
// braces escaped.
//
// Where it looks, and only there:
// - the attributes `value`, `seed`, `params`, `bind`, `expect`, `epilog`, `env`, `domain`, `mask`, `extent`,
//   `center`, `plot-range`, `expr` and `source` of a `<notatio-…>` element in `.md`, `.vue` and `.html` files
//   (`seed` is a JSON array of cells; a bound `:attr` is JavaScript and is left);
// - an ```epsil or ```ep code fence in markdown;
// - a string literal in a test file (`packages/**/tests`, `web/tests`, `web/.vitepress/**/*.test.ts`) that is
//   one call, list or dictionary written out (`Head(…)`, `[…]`, `{…}`): a test title that quotes Wolfram stays.
// The oracle, census and wolfram packages and any `*wolfram*` file are skipped: they hold Wolfram text.
//
// Left to a person, and printed as `review` lines (both modes; they don't make --check fail):
// - `and:`, `or:` or `not:` as a named argument;
// - a dictionary with an entry that is not `"key" -> value` or `name -> value` (a number or a call as the key),
//   or with some entries written without an arrow; an empty `{}` after a `->`;
// - a dictionary after a `->`: a block opens after a case arrow, so it may need parentheses;
// - an old `\(…)` that holds a brace or a quote, left as written;
// - a name assigned more than once, with literals of different kinds, in one page's cells (an assignment
//   establishes the variable's type now).
// Not touched: the `epsil.in`/`epsil.out` pins in `examples.tsv` and the goldens (the printer writes them: rerun
// `collect-forms.ts` and the goldens' own `UPDATE_*` flags after the bump), prose, comments in source, and a
// record's `definition:` front matter (none holds a dictionary or the three names in the tree).
//
// After it: `vp fmt` (a rewritten string may prefer the other quote), then `vp check` and the tests.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

export interface Note {
  readonly kind: string;
  readonly detail: string;
}

/** Words that are operators in 0.222 and were names before. */
const OPERATORS = new Set(["and", "or", "not"]);
/** A `{` after one of these opens a dictionary or set, not a block. */
const VALUE_WORDS = new Set(["return", "in", "case", "yield", "throw"]);
const IDENT_START = /[\p{L}_]/u;
const IDENT_PART = /[\p{L}\p{N}_]/u;
const NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const STRING = /^"(?:[^"\\]|\\.)*"$/;
/** A key written bare: a plain ASCII name that no operator or keyword reads differently. */
const PLAIN_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set([
  ...OPERATORS,
  "in",
  "is",
  "if",
  "else",
  "let",
  "function",
  "return",
  "true",
  "false",
  "for",
  "while",
  "match",
  "case",
  "import",
  "from",
  "as",
  "do",
  "type",
  "protocol",
  "scope",
  "pure",
  "random",
  "nothing",
  "yield",
  "throw",
]);

/** The end of the string, comment, LaTeX island or verbatim name that starts at `i`, or -1 when none does. */
function skipOpaque(s: string, i: number): number {
  const c = s[i];
  if (c === '"') {
    let j = i + 1;
    while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, s.length);
  }
  if (c === "`") {
    const j = s.indexOf("`", i + 1);
    return j < 0 ? s.length : j + 1;
  }
  if (c === "$") {
    let j = i + 1;
    while (j < s.length && s[j] !== "$") j += s[j] === "\\" ? 2 : 1;
    return j < s.length ? j + 1 : -1;
  }
  if (c === "#") {
    // An extended string, #"x^{2}"# or #"""…"""#, is opaque.
    const hashes = /^#+(?=")/.exec(s.slice(i, i + 16));
    if (hashes !== null) {
      const marks = hashes[0];
      const closer = s.startsWith('"""', i + marks.length) ? `"""${marks}` : `"${marks}`;
      const j = s.indexOf(closer, i + marks.length + 1);
      return j < 0 ? s.length : j + closer.length;
    }
  }
  if (c === "#" || (c === "/" && s[i + 1] === "/")) {
    const j = s.indexOf("\n", i);
    return j < 0 ? s.length : j;
  }
  if (c === "/" && s[i + 1] === "*") {
    const j = s.indexOf("*/", i + 2);
    return j < 0 ? s.length : j + 2;
  }
  return -1;
}

/** The `}` that closes the `{` at `open`, or -1. */
function matchClose(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const end = skipOpaque(s, i);
    if (end >= 0) {
      i = end - 1;
      continue;
    }
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** The pieces of `s` between the commas at depth 0. */
function splitTop(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const end = skipOpaque(s, i);
    if (end >= 0) {
      i = end - 1;
      continue;
    }
    if ("([{".includes(s[i]!)) depth++;
    else if (")]}".includes(s[i]!)) depth--;
    else if (s[i] === "," && depth === 0) {
      parts.push(s.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(s.slice(start));
  return parts;
}

/** The first `->` at depth 0 (not `|->`, `-->` or `->>`), or -1. */
function firstArrow(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const end = skipOpaque(s, i);
    if (end >= 0) {
      i = end - 1;
      continue;
    }
    if ("([{".includes(s[i]!)) depth++;
    else if (")]}".includes(s[i]!)) depth--;
    else if (depth === 0 && s[i] === "-" && s[i + 1] === ">" && !"|-".includes(s[i - 1] ?? " ") && s[i + 2] !== ">")
      return i;
  }
  return -1;
}

/** Whether a `{` at `i` can only open a dictionary: nothing before it ends an operand. */
function opensDictionary(s: string, i: number): boolean {
  let k = i - 1;
  while (k >= 0 && /\s/.test(s[k]!)) k--;
  if (k < 0) return true;
  const c = s[k]!;
  if (IDENT_PART.test(c)) {
    let j = k;
    while (j > 0 && IDENT_PART.test(s[j - 1]!)) j--;
    return VALUE_WORDS.has(s.slice(j, k + 1));
  }
  return !')]}"`'.includes(c);
}

const afterFunctionArrow = (s: string, i: number): boolean => /=>\s*$/.test(s.slice(Math.max(0, i - 24), i));
const afterArrow = (s: string, i: number): boolean => /->\s*$/.test(s.slice(Math.max(0, i - 24), i));

/**
 * An ordinary string literal with its braces literal in 0.222: `{` and `}` become `\{` and `\}` (a StringTemplate's
 * holes included: the template reads them as text), and the old interpolation `\(name)` becomes `{name}`.
 * An escape is copied as it is, so a string already written with `\{` keeps it.
 */
function escapeBraces(literal: string, notes: Note[]): string {
  let out = "";
  for (let i = 0; i < literal.length; i++) {
    const c = literal[i]!;
    if (c === "\\" && literal[i + 1] === "(") {
      let depth = 0;
      let j = i + 1;
      for (; j < literal.length; j++) {
        if (literal[j] === "(") depth++;
        else if (literal[j] === ")" && --depth === 0) break;
      }
      const inner = literal.slice(i + 2, j);
      if (j < literal.length && !/[{}"]/.test(inner)) {
        notes.push({ kind: "old-interpolation", detail: literal.slice(i, j + 1) });
        out += `{${inner}}`;
        i = j;
        continue;
      }
      notes.push({ kind: "old-interpolation-left", detail: literal });
    }
    if (c === "\\") {
      out += c + (literal[i + 1] ?? "");
      i++;
    } else out += c === "{" || c === "}" ? `\\${c}` : c;
  }
  return out;
}

/** A key as 0.222 writes it: `k` for the string "k" (and for a bare name read as that string), else a quoted string. */
function keyWritten(key: string): string {
  const name = STRING.test(key) ? key.slice(1, -1) : key;
  return PLAIN_KEY.test(name) && !RESERVED.has(name) ? name : STRING.test(key) ? key : JSON.stringify(key);
}

/** `src`, an Epsil text, in 0.222's syntax; what it could not decide goes in `notes`. */
function transform(src: string, notes: Note[]): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const end = skipOpaque(src, i);
    if (end >= 0) {
      const piece = src.slice(i, end);
      out += src[i] === '"' ? escapeBraces(piece, notes) : piece;
      i = end;
      continue;
    }
    const c = src[i]!;
    if (IDENT_START.test(c) && !(i > 0 && (IDENT_PART.test(src[i - 1]!) || src[i - 1] === "."))) {
      let j = i + 1;
      while (j < src.length && IDENT_PART.test(src[j]!)) j++;
      const word = src.slice(i, j);
      if (OPERATORS.has(word)) {
        let k = j;
        while (k < src.length && /[ \t]/.test(src[k]!)) k++;
        if (src[k] === ":" && src[k + 1] !== "=" && src[k + 1] !== ":") {
          notes.push({ kind: "named-operator-word", detail: src.slice(i, k + 1) });
          out += word;
        } else out += `\`${word}\``;
      } else out += word;
      i = j;
      continue;
    }
    if (c === "{") {
      const close = matchClose(src, i);
      if (close >= 0) {
        const inner = src.slice(i + 1, close);
        if (opensDictionary(src, i)) {
          const items = splitTop(inner);
          const entries = items.filter((item) => item.trim() !== "");
          const arrows = entries.filter((item) => firstArrow(item) >= 0);
          const keysRead = arrows.every((item) => {
            const key = item.slice(0, firstArrow(item)).trim();
            return STRING.test(key) || NAME.test(key);
          });
          if (entries.length === 0 && afterFunctionArrow(src, i) && inner.trim() === "") {
            out += "({})"; // `=> {}` was an empty dictionary; it is an empty block now
            i = close + 1;
            continue;
          } else if (entries.length === 0 && afterArrow(src, i)) {
            notes.push({ kind: "empty-dictionary-after-arrow", detail: "{}" });
          } else if (arrows.length > 0 && arrows.length === entries.length && keysRead) {
            const written = items
              .map((item) => {
                const arrow = firstArrow(item);
                if (arrow < 0) return item;
                const lead = /^\s*/.exec(item)![0];
                const keyText = item.slice(lead.length, arrow).trim();
                const value = item.slice(arrow + 2);
                return `${lead}${keyWritten(keyText)}:${/^\s/.test(value) ? "" : " "}${transform(value, notes)}`;
              })
              .join(",");
            if (afterArrow(src, i)) notes.push({ kind: "dictionary-after-arrow", detail: `{${inner}}` });
            out += afterFunctionArrow(src, i) ? `({${written}})` : `{${written}}`;
            i = close + 1;
            continue;
          } else if (arrows.length > 0) {
            notes.push({
              kind: arrows.length === entries.length ? "dictionary-key" : "dictionary-mixed-entries",
              detail: `{${inner}}`,
            });
          }
        }
        out += `{${transform(inner, notes)}}`;
        i = close + 1;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** Epsil text in 0.222's syntax, and the notes of what a person has to decide. */
export function rewriteEpsil(text: string): { readonly text: string; readonly notes: readonly Note[] } {
  const notes: Note[] = [];
  return { text: transform(text, notes), notes };
}

/** The index of the bracket that closes the one at `open`, or -1. */
function matchBracket(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const end = skipOpaque(s, i);
    if (end >= 0) {
      i = end - 1;
      continue;
    }
    if ("([{".includes(s[i]!)) depth++;
    else if (")]}".includes(s[i]!) && --depth === 0) return i;
  }
  return -1;
}

/**
 * Whether the whole string is one call, list, tuple or dictionary written out: Epsil, not a sentence.
 * A test title that starts with a call (`RF(t) = 1 and …`) closes its first bracket before the end.
 */
export function looksLikeEpsil(text: string): boolean {
  const t = text.trim();
  const open = /^[\p{L}_][\p{L}\p{N}_.]*\s*\(|^[[({]/u.exec(t);
  return open !== null && matchBracket(t, open[0].length - 1) === t.length - 1;
}

const ATTRIBUTES = new Set([
  "value",
  "seed",
  "params",
  "bind",
  "expect",
  "epilog",
  "env",
  "domain",
  "mask",
  "extent",
  "center",
  "plot-range",
  "expr",
  "source",
]);

const decodeEntities = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** `s` back into an attribute quoted with `quote`, as the original `raw` escaped: only the entities it used. */
function encodeAttribute(s: string, quote: string, raw: string): string {
  let out = s;
  if (raw.includes("&amp;")) out = out.replace(/&/g, "&amp;");
  if (raw.includes("&lt;")) out = out.replace(/</g, "&lt;");
  if (raw.includes("&gt;")) out = out.replace(/>/g, "&gt;");
  return out.replace(new RegExp(quote, "g"), quote === '"' ? "&quot;" : "&#39;");
}

const jsonCells = (cells: readonly string[]): string => `[${cells.map((cell) => JSON.stringify(cell)).join(", ")}]`;

/** A markdown, Vue or HTML file with its notatio elements' Epsil attributes and ```epsil fences rewritten. */
export function rewriteMarkup(source: string): {
  readonly text: string;
  readonly notes: readonly (Note & { line: number })[];
} {
  const notes: (Note & { line: number })[] = [];
  const lineOf = (index: number): number => source.slice(0, index).split("\n").length;
  const note =
    (index: number) =>
    (n: Note): void => {
      notes.push({ ...n, line: lineOf(index) });
    };
  const assigned = new Map<string, Set<string>>();
  const trackAssignments = (cell: string, at: number): void => {
    const m = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*:=\s*(\S)/u.exec(cell);
    if (m === null) return;
    const first = m[2]!;
    const kind = /[\d.+-]/.test(first) ? "number" : first === '"' ? "string" : first === "[" ? "list" : "other";
    const kinds = assigned.get(m[1]!) ?? new Set<string>();
    kinds.add(kind);
    assigned.set(m[1]!, kinds);
    if (kinds.size > 1)
      note(at)({ kind: "assignment-type", detail: `${m[1]} is assigned a ${[...kinds].join(" and a ")}` });
  };

  const tag = /<notatio-[a-z0-9-]+((?:\s+[^\s=>/]+(?:=(?:"[^"]*"|'[^']*'))?)*)\s*\/?>/g;
  let text = source.replace(tag, (element: string, attributes: string, at: number) => {
    const attribute = /(\s+)([^\s=>/]+)=(?:"([^"]*)"|'([^']*)')/g;
    return element.replace(
      attribute,
      (whole: string, space: string, name: string, double?: string, single?: string) => {
        if (!ATTRIBUTES.has(name)) return whole;
        const quote = double === undefined ? "'" : '"';
        const raw = double ?? single ?? "";
        const value = decodeEntities(raw);
        let cells: string[] | undefined;
        if (name === "seed") {
          try {
            const parsed: unknown = JSON.parse(value);
            if (Array.isArray(parsed) && parsed.every((cell) => typeof cell === "string")) cells = parsed as string[];
          } catch {
            // not JSON: read as one text
          }
        }
        for (const cell of cells ?? [value]) trackAssignments(cell, at);
        const here: Note[] = [];
        const next =
          cells === undefined ? transform(value, here) : jsonCells(cells.map((cell) => transform(cell, here)));
        here.forEach(note(at));
        if (next === value) return whole;
        return `${space}${name}=${quote}${encodeAttribute(next, quote, raw)}${quote}`;
      },
    );
  });
  text = text.replace(
    /(```(?:epsil|ep)\n)([\s\S]*?)(```)/g,
    (whole: string, open: string, body: string, close: string, at: number) => {
      const here: Note[] = [];
      const next = transform(body, here);
      here.forEach(note(at));
      return next === body ? whole : `${open}${next}${close}`;
    },
  );
  return { text, notes };
}

/** The value of a simple string literal body, or undefined when it has an escape this codemod does not read. */
function decodeLiteral(body: string): string | undefined {
  if ([...body.matchAll(/\\(.)/gs)].some((m) => !"\\\"'`n".includes(m[1]!))) return undefined;
  return body.replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c));
}

const encodeLiteral = (value: string, quote: string): string =>
  value
    .replace(/\\/g, "\\\\")
    .replace(new RegExp(quote, "g"), `\\${quote}`)
    .replace(/\n/g, quote === "`" ? "\n" : "\\n");

/** A TypeScript test file with its Epsil string literals (see the header) rewritten. */
export function rewriteSource(source: string): {
  readonly text: string;
  readonly notes: readonly (Note & { line: number })[];
} {
  const notes: (Note & { line: number })[] = [];
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    if (c === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      out += source.slice(i, stop);
      i = stop;
    } else if (c === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop);
      i = stop;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < source.length && source[j] !== c) j += source[j] === "\\" ? 2 : 1;
      const literal = source.slice(i, j + 1);
      const body = source.slice(i + 1, j);
      const value = c === "`" && body.includes("${") ? undefined : decodeLiteral(body);
      let written = literal;
      if (value !== undefined && looksLikeEpsil(value)) {
        const here: Note[] = [];
        const next = transform(value, here);
        const line = source.slice(0, i).split("\n").length;
        for (const n of here) notes.push({ ...n, line });
        if (next !== value) written = `${c}${encodeLiteral(next, c)}${c}`;
      }
      out += written;
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return { text: out, notes };
}

const SKIPPED = /(^|\/)(oracle|census|wolfram)\/|wolfram/;
const TEST_SOURCE = /^(packages\/.+\/tests\/|web\/tests\/).+\.ts$|^web\/\.vitepress\/.+\.test\.ts$/;
const MARKUP = /\.(md|vue|html)$/;

if (import.meta.main) {
  const check = process.argv.includes("--check");
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter(
      (path) => path !== "" && path !== "pnpm-lock.yaml" && !path.startsWith("tools/codemods/") && !SKIPPED.test(path),
    );

  const changed: string[] = [];
  const review: string[] = [];
  for (const path of files) {
    const isMarkup = MARKUP.test(path);
    if (!isMarkup && !TEST_SOURCE.test(path)) continue;
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue; // deleted in the working tree
    }
    if (text.includes("\0")) continue;
    const result = isMarkup ? rewriteMarkup(text) : rewriteSource(text);
    for (const n of result.notes)
      review.push(`review ${path}:${n.line} ${n.kind}: ${n.detail.replace(/\s+/g, " ").slice(0, 120)}`);
    if (result.text === text) continue;
    changed.push(path);
    if (!check) writeFileSync(path, result.text);
  }

  for (const line of review) console.log(line);
  if (check) {
    for (const path of changed) console.log(`would change ${path}`);
    if (changed.length > 0) {
      console.error("run: node tools/codemods/epsil-0222.ts (see tools/codemods/pending.ts)");
      process.exit(1);
    }
  } else {
    console.log(`epsil-0222: ${changed.length} files rewritten, ${review.length} to review`);
  }
}
