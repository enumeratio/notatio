// Set-partition statistics' generated reference entries (step 6b: one generator per area,
// generic driver in `../../src/statistics/generate-entries.ts`). `scripts/collect-entries.ts`
// writes them into `../../reference/`; `tests/statistics-generated.test.ts` checks they're
// current. `Successions`, `Crossings` and `Nestings` are also defined on `Permutation`, where their records are curated, so
// `omitHeads` keeps this generator out of that folder.

import { fileURLToPath } from "node:url";
import type { GeneratedEntries } from "@notatio/entry/node";
import { areaStatisticsEntries, type Sample } from "../../src/statistics/generate-entries.ts";
import { SET_PARTITIONS_FRONTIER } from "../src/statistics.frontier.ts";
import { SET_PARTITION_STATISTICS } from "../src/statistics.ts";
import { declareSetPartitions } from "../src/declare.ts";

const SAMPLES: readonly Sample[] = [
  { on: "SetPartition", list: [[1, 3], [2]], caption: "the partition $\\{1,3\\} \\mid \\{2\\}$" },
  { on: "SetPartition", list: [[1], [2, 4], [3]], caption: "the partition $\\{1\\} \\mid \\{2,4\\} \\mid \\{3\\}$" },
  {
    on: "PerfectMatching",
    list: [
      [1, 4],
      [2, 3],
      [5, 6],
    ],
    caption: "the matching $\\{1,4\\} \\mid \\{2,3\\} \\mid \\{5,6\\}$",
  },
  { on: "SetComposition", list: [[1], [3], [2]], caption: "the composition $\\{1\\} \\mid \\{3\\} \\mid \\{2\\}$" },
];

export const REFERENCE_DIR = fileURLToPath(new URL("../../reference/", import.meta.url));

export const generated: { standard: GeneratedEntries; curated: GeneratedEntries } = areaStatisticsEntries({
  subjectName: "partition",
  domain: "Set partition statistics",
  carrierNames: {
    PerfectMatching: { subjectName: "matching", domain: "Perfect matching statistics" },
    SetComposition: { subjectName: "composition", domain: "Set composition statistics" },
  },
  definitions: SET_PARTITION_STATISTICS,
  frontier: SET_PARTITIONS_FRONTIER,
  samples: SAMPLES,
  declareArea: declareSetPartitions,
  omitHeads: ["Successions", "Crossings", "Nestings"],
});
