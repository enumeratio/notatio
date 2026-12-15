import { expect, test } from "vite-plus/test";
import { looksLikeEpsil, rewriteEpsil, rewriteMarkup, rewriteSource } from "./epsil-0222.ts";

const text = (src: string): string => rewriteEpsil(src).text;
const kinds = (src: string): string[] => rewriteEpsil(src).notes.map((n) => n.kind);

test("and, or and not as names are written verbatim", () => {
  expect(text("f(and, or) + not")).toBe("f(`and`, `or`) + `not`");
  expect(text("not(x)")).toBe("`not`(x)");
  expect(text("let or = 2")).toBe("let `or` = 2");
  expect(text("and := 1")).toBe("`and` := 1");
});

test("a longer name, a member, a string, a comment, a LaTeX island and a verbatim name keep their words", () => {
  expect(text("android + order + notable + Not(x) + x.and")).toBe("android + order + notable + Not(x) + x.and");
  expect(text('f("and or not")')).toBe('f("and or not")');
  expect(text("x // and or\ny # not\n/* or */ z")).toBe("x // and or\ny # not\n/* or */ z");
  expect(text("$a \\text{or} b$ + 1")).toBe("$a \\text{or} b$ + 1");
  expect(text("`and` + 1")).toBe("`and` + 1");
});

test("a named argument is left to a person", () => {
  expect(text("f(and: 1)")).toBe("f(and: 1)");
  expect(kinds("f(and: 1)")).toEqual(["named-operator-word"]);
  expect(text("x := and")).toBe("x := `and`");
});

test("a dictionary entry takes a colon, a bare name its string", () => {
  expect(text('{"a" -> 1}')).toBe('{"a": 1}');
  expect(text("{a -> 1, b -> 2}")).toBe('{"a": 1, "b": 2}');
  expect(text('{ "edges"->[["a", "b"]] }')).toBe('{ "edges": [["a", "b"]] }');
  expect(text('GraphPlot({"edges" -> [["a", "b"], ["b", "c"]]}, Directed -> True)')).toBe(
    'GraphPlot({"edges": [["a", "b"], ["b", "c"]]}, Directed -> True)',
  );
  expect(text("{and -> 1}")).toBe('{"and": 1}');
});

test("a nested dictionary, and the names in a value, are rewritten too", () => {
  expect(text('{"a" -> {"b" -> 1}, "c" -> not x}')).toBe('{"a": {"b": 1}, "c": `not` x}');
  expect(text('{"k" -> a -> b}')).toBe('{"k": a -> b}');
});

test("a rule, a pair and a call's options keep their arrows", () => {
  expect(text("Plot(Sin(x), (x, 0, 1), PlotStyle -> Red)")).toBe("Plot(Sin(x), (x, 0, 1), PlotStyle -> Red)");
  expect(text("f(x, [a -> 1, b -> 2])")).toBe("f(x, [a -> 1, b -> 2])");
  expect(text("a -> 1")).toBe("a -> 1");
  expect(text("x |-> x + 1")).toBe("x |-> x + 1");
});

test("a block and a set are not dictionaries", () => {
  expect(text("function f(x) { x -> 1 }")).toBe("function f(x) { x -> 1 }");
  expect(text("if c { a -> b } else { d -> e }")).toBe("if c { a -> b } else { d -> e }");
  expect(text("{a, b}")).toBe("{a, b}");
  expect(text("match x { case 1 -> 2 }")).toBe("match x { case 1 -> 2 }");
});

test("a dictionary after a function arrow is parenthesized", () => {
  expect(text('() => {"a" -> 1}')).toBe('() => ({"a": 1})');
  expect(text("x => {k -> x}")).toBe('x => ({"k": x})');
  expect(text('[1, 2] |> w => {"n" -> w}')).toBe('[1, 2] |> w => ({"n": w})');
});

test("a dictionary after a rule arrow keeps its place", () => {
  expect(text("Options -> {a -> 1}")).toBe('Options -> {"a": 1}');
});

test("what a person decides is reported and left", () => {
  expect(text("() => {}")).toBe("() => {}");
  expect(kinds("() => {}")).toEqual(["empty-dictionary-after-arrow"]);
  expect(text("{1 -> 2}")).toBe("{1 -> 2}");
  expect(kinds("{1 -> 2}")).toEqual(["dictionary-key"]);
  expect(text('{"a" -> 1, "b"}')).toBe('{"a" -> 1, "b"}');
  expect(kinds('{"a" -> 1, "b"}')).toEqual(["dictionary-mixed-entries"]);
  expect(text('"a {b} c"')).toBe('"a {b} c"');
  expect(kinds('"a {b} c"')).toEqual(["brace-in-string"]);
});

test("the rewrite is idempotent and leaves 0.222's own spelling", () => {
  for (const src of ['{"a" -> 1, b -> not x}', "f(and, or)", '() => {"a" -> 1}', "Sum(k, (k, 1, n))"]) {
    const once = text(src);
    expect(text(once)).toBe(once);
  }
  expect(text('{"a": 1, "b": [1, 2]}')).toBe('{"a": 1, "b": [1, 2]}');
  expect(text("() => ({})")).toBe("() => ({})");
});

test("an attribute of a notatio element is rewritten, its quote kept", () => {
  const md = [
    "# Page",
    '<notatio-cell value=\'GraphPlot({"edges" -> [["a", "b"]]}, Directed -> True)\' />',
    '<notatio-cell value="f(and, or)" label="not and or" />',
    '<notatio-cell value="Sin(x)" />',
  ].join("\n");
  expect(rewriteMarkup(md).text).toBe(
    [
      "# Page",
      '<notatio-cell value=\'GraphPlot({"edges": [["a", "b"]]}, Directed -> True)\' />',
      '<notatio-cell value="f(`and`, `or`)" label="not and or" />',
      '<notatio-cell value="Sin(x)" />',
    ].join("\n"),
  );
});

test("an attribute with entities is decoded, rewritten and encoded as it was", () => {
  const md = '<notatio-cell value="f(&quot;a&quot; &amp;&amp; not x)" />';
  expect(rewriteMarkup(md).text).toBe('<notatio-cell value="f(&quot;a&quot; &amp;&amp; `not` x)" />');
  const dict = '<notatio-cell value="{&quot;a&quot; -> 1}" />';
  expect(rewriteMarkup(dict).text).toBe('<notatio-cell value="{&quot;a&quot;: 1}" />');
});

test("a worksheet's seed is a JSON array of cells", () => {
  const md = `<notatio-worksheet seed='["a := 2", "f(and)", "Sin(a * x)"]' />`;
  expect(rewriteMarkup(md).text).toBe(`<notatio-worksheet seed='["a := 2", "f(\`and\`)", "Sin(a * x)"]' />`);
});

test("prose, bound attributes and other elements are not read", () => {
  const md = [
    '<notatio-manipulate prose="a {k} or not b" value="f(x)" />',
    '<notatio-cell :value="and + 1" />',
    '<div value="and or" />',
  ].join("\n");
  const result = rewriteMarkup(md);
  expect(result.text).toBe(md);
  expect(result.notes).toEqual([]);
});

test("an epsil fence is rewritten and another fence is not", () => {
  const md = ["```epsil", "g = () => {a -> 1}", "```", "", "```ts", "const o = { a -> 1 };", "```"].join("\n");
  expect(rewriteMarkup(md).text).toBe(
    ["```epsil", 'g = () => ({"a": 1})', "```", "", "```ts", "const o = { a -> 1 };", "```"].join("\n"),
  );
});

test("a name assigned a number and then a string is reported", () => {
  const md = ['<notatio-cell value="a := 5" />', "<notatio-cell value='a := \"x\"' />"].join("\n");
  const { text, notes } = rewriteMarkup(md);
  expect(text).toBe(md);
  expect(notes.map((n) => [n.kind, n.line])).toEqual([["assignment-type", 2]]);
  expect(rewriteMarkup('<notatio-cell value="a := 5" />\n<notatio-cell value="a := 6" />').notes).toEqual([]);
});

test("a test file's Epsil literals are rewritten, a title that quotes Wolfram is not", () => {
  const ts = [
    `  graph: 'GraphPlot({"edges" -> [["a", "b"]]}, Directed -> True)',`,
    `  expect(shape("{a -> 1}")).toEqual(["Dictionary"]);`,
    `  expect(shape('f(x, {"a" -> 1})')).toEqual(["f"]);`,
    `test("a quartic (wolframscript: {-4, {x -> -Sqrt[2]}})", () => {});`,
    `// a comment: {"a" -> 1}`,
    "const t = `Plot(${f}, {a -> 1})`;",
  ].join("\n");
  expect(rewriteSource(ts).text).toBe(
    [
      `  graph: 'GraphPlot({"edges": [["a", "b"]]}, Directed -> True)',`,
      `  expect(shape("{\\"a\\": 1}")).toEqual(["Dictionary"]);`,
      `  expect(shape('f(x, {"a": 1})')).toEqual(["f"]);`,
      `test("a quartic (wolframscript: {-4, {x -> -Sqrt[2]}})", () => {});`,
      `// a comment: {"a" -> 1}`,
      "const t = `Plot(${f}, {a -> 1})`;",
    ].join("\n"),
  );
});

test("only a whole call, list or dictionary reads as Epsil", () => {
  expect(looksLikeEpsil('Plot(Sin(x), {"a" -> 1})')).toBe(true);
  expect(looksLikeEpsil("{a -> 1}")).toBe(true);
  expect(looksLikeEpsil("[1, 2, 3]")).toBe(true);
  expect(looksLikeEpsil("a quartic with two minima (wolframscript: {0, {x -> 0}})")).toBe(false);
  expect(looksLikeEpsil("f(x")).toBe(false);
  expect(looksLikeEpsil("f(x))(")).toBe(false);
  expect(looksLikeEpsil("RF(t) = RD(t), and RJ(t) = t^(-3/2)")).toBe(false);
  expect(looksLikeEpsil("PrimePi(10^14) through evaluate() and N(), OEIS A006880 (BL-156)")).toBe(false);
  expect(looksLikeEpsil("[...] or (...)")).toBe(false);
});
