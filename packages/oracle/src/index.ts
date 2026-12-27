export { CARRIER_NAMES } from "./carrier-names-data.ts";
export { DEFINED_NAMES } from "./defined-names-data.ts";
export { emit, type Emitted, type MathJSON, unmappedHeads } from "./emit.ts";
export { type KernelVersion, kernelVersion, sameRelease } from "./kernel-pin.ts";
export { MAPPINGS, type Mapping, mappedHeads, mappingFor, mappingsFromBindings } from "./mappings.ts";
export { restoreNames } from "./reserved.ts";
export { ITEM_SECONDS, juliaFlags, type Prelude, preludeFor, type Result, runIn } from "./run.ts";
export {
  type Bounds,
  type BoundedResult,
  KernelKilled,
  memoryCapMb,
  runBounded,
  runKernel,
} from "@notatio/utils/bounded";
export {
  isSymbolicSystem,
  isWolframFamily,
  SYMBOLIC_SYSTEMS,
  SYSTEMS,
  type System,
  type SymbolicSystem,
  type SystemSpec,
  wiredSystems,
} from "./systems.ts";
export {
  alignFunctions,
  equivalentFunctions,
  interpretSymbolicAgreement,
  echoedPart,
  echoesInput,
  leavesCall,
  lookThroughConditions,
  parametersAsArbitraryIntegers,
  notNumeric,
  rootsAsPowers,
  SYMBOLIC_SECONDS,
  Undecided,
  symbolicAgreementSource,
} from "./symbolic.ts";
export { agreementBound, agreesWithZero } from "./bound.ts";
export {
  asNumber,
  compare,
  compareCombination,
  compareCombinations,
  compareMachine,
  compareHeldCall,
  comparePythonStructured,
  linearCombination,
  normalise,
  parsePadic,
  parsePython,
  type Verdict,
} from "./compare.ts";
export {
  type Approximate,
  agreesWithZeroLeaf,
  compareTrees,
  factorizationAsPairs,
  isNumericValue,
  type Leaf,
  reduce,
  scaled,
  solutionSet,
  symbolic,
  type Tree,
  UNCONSTRAINED,
  valuesOnly,
} from "./structural.ts";
export {
  bothDecline,
  oursDeclines,
  ourShape,
  type OurShape,
  type Refusal,
  refusesByError,
  theirRefusal,
} from "./refusal.ts";
export { readFromWolfram, requireWolframKernel, WolframUnavailable } from "./kernel-availability.ts";
export { DIVERGENCE_KINDS, type Divergence, type DivergenceKind } from "./divergence.ts";
export {
  collectRecords,
  type DocumentationGroup,
  fetchWolframData,
  FUNCTION_PROPERTIES,
  type FormulaRecord,
  type FunctionRecord,
  type IdentityInstance,
  type RelationInstance,
  type RelationRecord,
  RELATION_PROPERTIES,
  type LanguageRecord,
  type WolframDataRecord,
  type WolframDataSource,
  wolframDataNames,
} from "./wolfram-data.ts";
