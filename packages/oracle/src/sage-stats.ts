// The combinatorial statistics Sage computes with its own methods, by carrier and statistic name.
// `CombinatorialStat(Carrier(x), 'Name')` and a statistic's own head both go through
// `enumeratio_stat` (run.ts), which builds the Sage object the carrier names and applies the body
// here, `x` being that object. A statistic Sage has no method for is not listed, so it stays unmapped.

/** Python lambda bodies, `x` the Sage object (`Permutation`, `Partition`, `SetPartition`, `DyckWord`, trees). */
export const SAGE_STATS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Permutation: {
    Descents: "x.number_of_descents()",
    MajorIndex: "x.major_index()",
    InverseMajorIndex: "x.imajor_index()",
    Inversions: "x.number_of_inversions()",
    NonInversions: "x.number_of_noninversions(2)",
    FixedPoints: "x.number_of_fixed_points()",
    Peaks: "x.number_of_peaks()",
    PermutationOrder: "x.order()",
    Sign: "x.sign()",
    LongestIncreasingSubsequence: "x.longest_increasing_subsequence_length()",
    Runs: "len(x.runs())",
    CycleCount: "len(x.to_cycles())",
    NontrivialCycles: "len(x.to_cycles(singletons=False))",
    LongestCycleLength: "max(x.cycle_type())",
    ShortestCycleLength: "min(x.cycle_type())",
    ConjugacyClassSize: "Partition(x.cycle_type()).conjugacy_class_size()",
    ReflectionLength: "x.absolute_length()",
    WeakExcedances: "len(x.weak_excedences())",
    RightToLeftMaxima: "x.number_of_saliances()",
    LeftToRightMaxima: "x.reverse().number_of_saliances()",
    RightToLeftMinima: "x.complement().number_of_saliances()",
    LeftToRightMinima: "x.reverse().complement().number_of_saliances()",
    OccurrencesOf123: "len(x.pattern_positions([1, 2, 3]))",
    OccurrencesOf132: "len(x.pattern_positions([1, 3, 2]))",
    OccurrencesOf213: "len(x.pattern_positions([2, 1, 3]))",
    OccurrencesOf231: "len(x.pattern_positions([2, 3, 1]))",
    OccurrencesOf312: "len(x.pattern_positions([3, 1, 2]))",
    OccurrencesOf321: "len(x.pattern_positions([3, 2, 1]))",
  },
  IntegerPartition: {
    Crank: "x.crank()",
    DurfeeSquare: "x.frobenius_rank()",
    Corners: "len(x.corners())",
    AddableCells: "len(x.addable_cells())",
    IsSelfConjugate: "int(x.is_symmetric())",
    SumOfHookLengths: "sum(sum(r) for r in x.hook_lengths())",
    WeightedSize: "x.weighted_size()",
    LargestPart: "max(x, default=0)",
    ConjugacyClassSize: "x.conjugacy_class_size()",
  },
  SetPartition: {
    Crossings: "x.number_of_crossings()",
    Nestings: "x.number_of_nestings()",
    LargestBlock: "x.max_block_size()",
    Blocks: "len(x)",
  },
  DyckPath: {
    Dinv: "x.dinv()",
    DoubleRises: "x.number_of_double_rises()",
    InitialRise: "x.number_of_initial_rises()",
    Returns: "x.number_of_touch_points()",
    TouchPointCount: "x.number_of_touch_points()",
  },
  // A word with repeated letters descends where its standardization does (equal letters ranked left to right).
  Word: {
    Descents: "x.standard_permutation().number_of_descents()",
  },
  BinaryWord: {
    Descents: "x.standard_permutation().number_of_descents()",
  },
  ParkingFunction: {
    Descents: "x.standard_permutation().number_of_descents()",
  },
  BinaryTree: {
    TreeFactorial: "x.tree_factorial()",
  },
  OrderedTree: {
    TreeFactorial: "x.tree_factorial()",
  },
};

/** The statistics table as the Python the Sage preamble defines it by. */
export function sageStatsPython(): string {
  const rows = Object.entries(SAGE_STATS).flatMap(([carrier, stats]) =>
    Object.entries(stats).map(
      ([name, body]) => `    (${JSON.stringify(carrier)}, ${JSON.stringify(name)}): lambda x: ${body},`,
    ),
  );
  return `_enumeratio_stats = {\n${rows.join("\n")}\n}`;
}

/**
 * The conversions between carriers Sage has its own method for, by the carrier asked for and the
 * carrier given. `Outer(Inner(x))` goes through `enumeratio_convert`, which builds the Sage object `Inner`
 * names and applies the body here (`x` being that object), so Sage is asked the conversion and not handed
 * the bare list back. A pair not listed has no Sage counterpart and stays unmapped. A body answers plain
 * lists, which is how every carrier's value is written.
 */
export const SAGE_CONVERSIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  BinaryTree: { DyckPath: "_enumeratio_tree_data(x.to_binary_tree())" },
  DyckPath: { BinaryTree: "list(x.to_dyck_word())" },
  IntegerComposition: {
    BinaryWord: "list(Compositions().from_subset([i + 1 for i, b in enumerate(x) if b], len(x) + 1))",
  },
  RestrictedGrowthString: { SetPartition: "list(x.to_restricted_growth_word())" },
  SetComposition: { Surjection: "[sorted(b) for b in OrderedSetPartitions().from_finite_word(x)]" },
  SetPartition: {
    RestrictedGrowthString: "sorted(sorted(b) for b in SetPartitions().from_restricted_growth_word(x))",
  },
  Surjection: { SetComposition: "list(x.to_packed_word())" },
};

/** The conversions table as the Python the Sage preamble defines it by. */
export function sageConversionsPython(): string {
  const rows = Object.entries(SAGE_CONVERSIONS).flatMap(([to, froms]) =>
    Object.entries(froms).map(
      ([from, body]) => `    (${JSON.stringify(to)}, ${JSON.stringify(from)}): lambda x: ${body},`,
    ),
  );
  return `_enumeratio_conversions = {\n${rows.join("\n")}\n}`;
}
