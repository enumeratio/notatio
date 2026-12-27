// Graph statistics against FindStat's rows, object by object (see `crosscheck-sweep.ts`), apart from the
// distributions so a second worker runs them alongside.
import { expect, test } from "vite-plus/test";
import { findstat } from "../src/findstat-data.ts";
import { DEEP, expectPinned, sweep, updateGolden } from "./crosscheck-sweep.ts";

const graphHeads = [...new Set(findstat.filter((m) => m.on === "LabeledGraph").map((m) => m.head))];

let compared = 0;

// One test per statistic: with the whole crawl each takes its own time, and a failure names the statistic.
test.each(graphHeads)("%s agrees with FindStat's rows object by object, as far as the crawl reaches", (head) => {
  const signature = `${head}@LabeledGraph`;
  const report = sweep([signature]);
  compared += report.compared.length;
  expect(report.skipped).toEqual([]);
  console.info(
    `findstat graphs (${head}): ${report.compared.length} compared, ${Object.keys(report.disagreements).length} disagree, ${report.objects} objects read`,
  );
  if (DEEP && process.env.UPDATE_FINDSTAT_DISTRIBUTIONS === "1") return updateGolden(report);
  expectPinned(report, [signature]);
});

test("some graph statistic is compared", () => {
  expect(compared).toBeGreaterThan(0);
});
