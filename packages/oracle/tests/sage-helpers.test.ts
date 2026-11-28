import { spawnSync } from "node:child_process";
import { expect, test } from "vite-plus/test";
import { symbolicAgreementSource } from "../src/symbolic.ts";
import { runIn } from "../src/run.ts";

// The Sage helpers run in Sage; a machine without it (the gate) skips them.
const hasSage = spawnSync("sage", ["--version"], { stdio: "ignore" }).status === 0;

test.skipIf(!hasSage)(
  "a root list too long for Sage to build is refused up front, and costs only its own item",
  async () => {
    const [many, few, none, unit] = await runIn("sage", [
      "enumeratio_power_mod_list(0, (1/2), ((3)^40))",
      "enumeratio_power_mod_list(0, (1/2), ((3)^6))",
      "enumeratio_power_mod_list(2, (1/2), 7)",
      "enumeratio_power_mod_list(8, (-1/2), 12)",
    ]);
    expect(many).toEqual({ error: expect.stringContaining("roots to list") });
    // 3^3 square roots of 0 mod 3^6: the bound lets a list this size through.
    expect(few).toHaveProperty("value");
    expect((few as { value: string }).value).toMatch(/^\[0, 27, 54,/);
    expect(none).toMatchObject({ value: "[3, 4]" });
    // A negative power of a non-unit has no root, as in ours.
    expect(unit).toMatchObject({ value: "[]" });
  },
  120_000,
);

test.skipIf(!hasSage)(
  "a helper is visible inside the lambda a broadcast emit writes",
  async () => {
    const [threaded] = await runIn("sage", [
      "enumeratio_broadcast(lambda _a0, _a1: enumeratio_gcd(_a0, _a1), [2, 4], [6, 8])",
    ]);
    expect(threaded).toMatchObject({ value: "[2, 4]" });
  },
  120_000,
);

test.skipIf(!hasSage)(
  "a profinite number of modulus 0 prints as its rational, any other as ours spells it",
  async () => {
    const [rational, profinite] = await runIn("sage", ["Qhat((1/3), 0)", "Qhat(100, 24)"]);
    expect(rational).toMatchObject({ value: "1/3" });
    expect(profinite).toMatchObject({ value: '["ProfiniteNumber", 4, 24]' });
  },
  120_000,
);

const X = 'SR.var("x")';

test.skipIf(!hasSage)(
  "a series agrees only where it is a sum of integer powers Sage's own expansion stands for, to a relative 2^-150",
  async () => {
    const taylor = `${X} - ${X}^3/6`;
    const [agrees, small, tiny, root, absolute, power, laurent] = await runIn("sage", [
      `enumeratio_series_agree(sin(${X}), ${taylor}, ${X}, 0, 5, None)`,
      // A wrong coefficient of 1e-12 is no zero, and neither is 1/14!.
      `enumeratio_series_agree(sin(${X}), ${taylor} + ${X}^4/10^12, ${X}, 0, 5, None)`,
      `enumeratio_series_agree(sin(${X}), ${taylor} + ${X}^4/factorial(14), ${X}, 0, 5, None)`,
      // Sage's series of an expression that is no power series is 1 + O(x^n): it stands for nothing.
      `enumeratio_series_agree(sqrt(${X}), 1, ${X}, 0, 4, None)`,
      `enumeratio_series_agree(sqrt(${X}^2), 1, ${X}, 0, 4, None)`,
      `enumeratio_series_agree(${X}^(3/2), 1, ${X}, 0, 4, None)`,
      `enumeratio_series_agree(cot(${X}), 1/${X} - ${X}/3 - ${X}^3/45, ${X}, 0, 4, None)`,
    ]);
    expect([agrees, small, tiny, root, absolute, power, laurent]).toMatchObject([
      { value: "True" },
      { value: "False" },
      { value: "False" },
      { value: "None" },
      { value: "None" },
      { value: "None" },
      { value: "True" },
    ]);
  },
  120_000,
);

test.skipIf(!hasSage)(
  "an antiderivative agrees only where the difference is constant at points of both signs",
  async () => {
    const poles = `(${X}+13/4)*(${X}+7/3)*(${X}+1/2)`;
    const [constant, wrong, oneSided] = await runIn("sage", [
      `enumeratio_antiderivative_agree(-cos(${X}), 1 - cos(${X}), [${X}])`,
      `enumeratio_antiderivative_agree(-cos(${X}), cos(${X}), [${X}])`,
      // The difference is -1 wherever it is defined, but it is undefined at every negative sample point.
      `enumeratio_antiderivative_agree(log(1/(${poles})), 1 - log(${poles}), [${X}])`,
    ]);
    expect([constant, wrong, oneSided]).toMatchObject([{ value: "True" }, { value: "False" }, { value: "None" }]);
  },
  120_000,
);

test.skipIf(!hasSage)(
  "a transform's answer variable is sampled after the call, not passed to it as a number",
  async () => {
    const laplace = symbolicAgreementSource(
      "sage",
      ["LaplaceTransform", ["Power", "t", 3], "t", "s"],
      ["Divide", 6, ["Power", "s", 4]],
      ["t", "s"],
    );
    const inverse = symbolicAgreementSource(
      "sage",
      ["InverseLaplaceTransform", ["Divide", 1, ["Power", "s", 2]], "s", "t"],
      "t",
      ["s", "t"],
    );
    expect(laplace).toBeDefined();
    expect(inverse).toBeDefined();
    expect(await runIn("sage", [laplace!, inverse!])).toMatchObject([{ value: "True" }, { value: "True" }]);
  },
  120_000,
);

test.skipIf(!hasSage)(
  "a graph prints as the sorted vertices and edge keys ours reduces to, a line graph's edge labels numbered",
  async () => {
    const [cycle, directed, line, pair] = await runIn("sage", [
      "enumeratio_graph(graphs.CycleGraph(3))",
      'DiGraph([[1, 2, 3], [(1, 2), (3, 2)]], format="vertices_and_edges")',
      "enumeratio_graph(graphs.StarGraph(2)).line_graph()",
      "[enumeratio_graph(graphs.CycleGraph(3)), enumeratio_graph(graphs.CompleteGraph(2))]",
    ]);
    expect(cycle).toMatchObject({ value: '["Graph",[1,2,3],["1-2","1-3","2-3"]]' });
    expect(directed).toMatchObject({ value: '["Graph",[1,2,3],["1->2","3->2"]]' });
    expect(line).toMatchObject({ value: '["Graph",[1,2],["1-2"]]' });
    expect(pair).toMatchObject({ value: '[["Graph",[1,2,3],["1-2","1-3","2-3"]], ["Graph",[1,2],["1-2"]]]' });
  },
  120_000,
);

test.skipIf(!hasSage)(
  "Quotient rounds a Gaussian quotient to even in each part, and IntegerPart truncates each part toward 0",
  async () => {
    const [tie, ratio, real, truncated, negative, plain] = await runIn("sage", [
      "enumeratio_quotient(5 + 5*I, 2)",
      "enumeratio_quotient(7 + 5*I, 2 + I)",
      "enumeratio_quotient(-7, 2)",
      "enumeratio_integer_part(2.5 + 3.7*I)",
      "enumeratio_integer_part(-2.5 - 3.7*I)",
      "enumeratio_integer_part(-7/2)",
    ]);
    expect(tie).toMatchObject({ value: "(2.0+2.0j)" });
    expect(ratio).toMatchObject({ value: "(4.0+1.0j)" });
    expect(real).toMatchObject({ value: "-4" });
    expect(truncated).toMatchObject({ value: expect.stringMatching(/^\(2\.0\+3\.0j\)$/) });
    expect(negative).toMatchObject({ value: expect.stringMatching(/^\(-2\.0-3\.0j\)$/) });
    expect(plain).toMatchObject({ value: "-3" });
  },
  120_000,
);

test.skipIf(!hasSage)(
  "the statistics, digits, divisor sums and residue classes Sage's own functions refuse as emitted are spelled for them",
  async () => {
    const [mean, median, total, sigma, squarefree, composite, digits, pair, crt, path] = await runIn("sage", [
      "enumeratio_mean([[1, 10], [2, 20], [3, 30]])",
      "enumeratio_median([[[3, 7], [2, 1]], [[5, 19], [12, 4]]])",
      "enumeratio_total([[1, 2], [3, 4]])",
      "enumeratio_sigma(28, -1)",
      `enumeratio_is_squarefree(${X}^2 - 3)`,
      "enumeratio_is_squarefree(12)",
      'enumeratio_from_digits("1011011", 2)',
      "enumeratio_from_digits([[1, 4, 1, 5], 1])",
      "enumeratio_crt(Mod(1, 4), Mod(3, 6))",
      'enumeratio_path_graph([SR.var("a"), SR.var("b")])',
    ]);
    expect([mean, median, total, sigma, squarefree, composite, digits, pair, crt]).toMatchObject([
      { value: "[2, 20]" },
      { value: "[[4, 13], [7, 5/2]]" },
      { value: "[4, 6]" },
      { value: "2" },
      { value: "True" },
      { value: "False" },
      { value: "91" },
      { value: "283/200" },
      { value: "ResidueClass(9, 12)" },
    ]);
    expect(path).toMatchObject({ value: '["Graph",["a","b"],["\\"a\\"-\\"b\\""]]' });
  },
  120_000,
);

test.skipIf(!hasSage)(
  "integer-only functions are given the continuations the records state, and a sum over integer bounds is formed term by term",
  async () => {
    const [
      fib,
      lucas,
      catalan,
      subfactorial,
      double,
      next,
      valuation,
      root,
      none,
      sigma,
      cf,
      period,
      bernoulli,
      symbolic,
    ] = await runIn("sage", [
      "N(enumeratio_fibonacci(1.5))",
      "N(enumeratio_lucas(11/3), 30)",
      "enumeratio_catalan(5/2)",
      "N(enumeratio_subfactorial(4.5))",
      "N(enumeratio_double_factorial(2.5))",
      "enumeratio_next_prime(7/2)",
      "enumeratio_valuation(8*I, 1 + I)",
      "enumeratio_power_mod(4, 1/2, 7)",
      "enumeratio_power_mod(2, 1/2, 5)",
      "enumeratio_sigma(12, 1/2)",
      "enumeratio_continued_fraction_value([SR.var('a'), SR.var('b'), SR.var('c')])",
      "enumeratio_continued_fraction_value([3, [1, 1, 1, 1, 6]])",
      "enumeratio_summation(lambda _k: bernoulli(_k), 0, 4)",
      'enumeratio_summation(lambda _k: _k * SR.var("x"), 1, 3)',
    ]);
    expect(fib).toMatchObject({ value: expect.stringMatching(/^0\.92044206525992/) });
    expect(lucas).toMatchObject({ value: expect.stringMatching(/^5\.923962/) });
    expect(catalan).toMatchObject({ value: expect.stringMatching(/^3\.10427927/) });
    expect(subfactorial).toMatchObject({ value: expect.stringMatching(/^\(19\.2558318407425/) });
    expect(double).toMatchObject({ value: expect.stringMatching(/^2\.4070694561160/) });
    expect(next).toMatchObject({ value: "5" });
    expect(valuation).toMatchObject({ value: "6" });
    expect(root).toMatchObject({ value: "2" });
    expect(none).toHaveProperty("error", expect.stringContaining("no root"));
    expect(sigma).toMatchObject({ value: expect.stringMatching(/^12\.0598/) });
    expect(cf).toMatchObject({ value: expect.stringContaining("b + 1/c") });
    expect(period).toMatchObject({ value: expect.stringMatching(/^3\.60555127/) });
    expect(bernoulli).toMatchObject({ value: "19/30" });
    expect(symbolic).toMatchObject({ value: "6*x" });
  },
  240_000,
);

test.skipIf(!hasSage)(
  "a series at infinity is expanded in 1/x, and a point Ginac cannot expand goes to Maxima's taylor",
  async () => {
    const [polynomial, arctan, log, agrees, wrong, none] = await runIn("sage", [
      `enumeratio_series((${X}^2 + ${X} + 1) * (${X} + 1), ${X}, oo, 6)`,
      `enumeratio_series(arctan(${X}), ${X}, oo, 3)`,
      `enumeratio_series(log(${X}), ${X}, -2, 1)`,
      `enumeratio_series_agree(arccoth(${X}), 1/${X} + 1/(3*${X}^3), ${X}, oo, 4, None)`,
      `enumeratio_series_agree(arccoth(${X}), 1/${X} + 1/(2*${X}^3), ${X}, oo, 4, None)`,
      // Neither route expands this: Sage's own error stands.
      `enumeratio_series(erfc(${X}), ${X}, oo, 3)`,
    ]);
    expect(polynomial).toMatchObject({ value: "x^3 + 2*x^2 + 2*x + 1" });
    expect(arctan).toMatchObject({ value: "1/2*pi - 1/x + 1/3/x^3" });
    expect(log).toMatchObject({ value: expect.stringContaining("I*pi") });
    expect(agrees).toMatchObject({ value: "True" });
    expect(wrong).toMatchObject({ value: "False" });
    expect(none).toHaveProperty("error");
  },
  120_000,
);
