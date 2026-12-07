<script setup lang="ts">
import type { FunctionView as FunctionViewData } from "@notatio/frontend/function-view";
import type { Prerendered } from "@notatio/frontend/prerender";
import type { CarrierFields as CarrierFieldsData } from "../../data/carrier-fields.ts";
import { crosswalkFor, type ReferenceEntry, type ResolvedReference } from "@notatio/reference";
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import { data as components } from "../../data/components.data.ts";
import { getEntry, resolveHead } from "../../data/reference.ts";
import { fragment, setFragment } from "../fragment.ts";
import { renderBlock, renderInline, renderProse } from "../../prose.ts";
import AboutPanel from "./AboutPanel.vue";
import CarrierFields from "./CarrierFields.vue";
import Crosswalk from "./Crosswalk.vue";
import ExampleAlternatives, { type Alternative } from "./ExampleAlternatives.vue";
import FunctionView from "./FunctionView.vue";
import TryIt from "./TryIt.vue";

const props = defineProps<{
  name: string;
  entry?: ReferenceEntry;
  prerendered?: readonly (Prerendered | null | undefined)[];
  /** The manifest's typed call forms, each with the package that declares it. */
  overloads?: readonly Overload[];
  /** The typed parameters of the head's declared signature. */
  parameters?: readonly { name?: string; type: string; optional: boolean; variadic: boolean }[];
  /** The parameter Try it picks a carrier element for (`carrierSlotOf`, derived at build). */
  carrierSlot?: {
    index: number;
    picker: { carrier: string; template: string; size: { min: number; max: number; start: number }; glyph?: string };
  };
  /** The largest safe value of its size parameter, from its record. */
  maxSize?: number;
  optionValues?: Record<string, (string | number | boolean)[]>;
  /** The plot the head is drawn as over a numeric argument (`functionViewOf`, derived at build). */
  functionView?: FunctionViewData;
  /** The statistics and maps of a carrier, or of a collection's carrier. */
  fields?: CarrierFieldsData;
  /** The enumeration the record implies (`explorerOf`, derived at build); a record's own `enumerate:` is already folded in. */
  explorer?: {
    expr: string;
    columns: readonly string[];
    glyph?: string;
    pageSize: number;
    template?: string;
    size?: { name?: string; min: number; max: number; start: number };
    statistics: readonly string[];
  };
  /** The Epsil behind a statistic or family, printed as InputForm (data/definitions.ts). */
  definitions?: readonly { label: string; source: string }[];
  /** The head has an example in the plot gallery (`headsWithCards`, derived at build). */
  gallery?: boolean;
}>();

interface Overload {
  package: string;
  type?: string;
  overrides?: string;
  on?: readonly string[];
  symbols?: readonly string[];
  types?: readonly string[];
}

// Where an overload applies, when it applies to less than every call.
const scopeOf = (o: Overload): string | undefined => {
  const parts = [o.on?.length ? `on ${o.on.join(", ")}` : "", o.types?.length ? `on ${o.types.join(", ")}` : ""];
  if (o.symbols?.length) parts.push(`for symbols ${o.symbols.join(", ")}`);
  return parts.filter(Boolean).join("; ") || undefined;
};

// Each example answered at build (data/prerender.ts): its typeset HTML shows from the first
// paint, and the cell takes the answer instead of asking its kernel. The HTML gives way to the
// cell once the cell has rendered.
const rendered = reactive<Record<number, boolean>>({});
const answered = (i: number): Prerendered | undefined => props.prerendered?.[i] ?? undefined;
// The HTML isn't page data: the build writes it into the placeholders, and on the first load
// it's read back from the page before hydrating, so the two agree. A later client-side
// navigation has none, and its cells render the answers themselves.
const typesetHtml = (key: string): string =>
  import.meta.env.SSR ? "" : (document.querySelector(`span[data-prerender="${key}"]`)?.innerHTML ?? "");
const prerenderedHtml = Object.fromEntries(
  (props.prerendered ?? []).flatMap((a, i) =>
    a
      ? [
          [`${i}:in`, typesetHtml(`${i}:in`)],
          [`${i}:out`, typesetHtml(`${i}:out`)],
        ]
      : [],
  ),
);
const typeset = (i: number): boolean =>
  answered(i) !== undefined && (import.meta.env.SSR || (prerenderedHtml[`${i}:out`] ?? "") !== "");
// The route hands over the whole entry in a build; dev reads it live from the reference data.
const entry = computed(() => (import.meta.env.DEV ? getEntry(props.name) : (props.entry ?? getEntry(props.name))));

// Where this head is drawn, if it is -- symbols.ts's own head<->tag map
// (https://github.com/enumeratio/notatio/wiki/Vdom), not the record's `bindings` (a `component` binding is
// about an implementation origin, not this cross-link).
const drawnAs = computed(() => components.find((c) => c.heads.includes(props.name))?.name);

// Where this head lives elsewhere. Rows about one call form (Zeta at two arguments is
// Hurwitz's) sit with that signature; everything else heads the page.
const references = computed(() => crosswalkFor(props.name, entry.value));
const headwide = computed(() => references.value.filter((r) => r.arity === undefined));
const forSignature = (signature: { arity?: number; call: string }): ResolvedReference[] => {
  const params = (signature.call.match(/\(([^()]*)\)/)?.[1] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const arity = signature.arity ?? params.length;
  // An oracle row is a call template over `$1`, `$2`…; on a signature the operands have
  // names, so `hurwitz_zeta($1, $2)` reads as `hurwitz_zeta(s, a)`.
  return references.value
    .filter((r) => r.arity === arity)
    .map((r) => ({
      ...r,
      identity: r.identity.replace(/\$(\d+)/g, (_m, k: string) => params[Number(k) - 1] ?? "_"),
    }));
};

// Several packages contribute the same call form; it is listed once, under its most
// descriptive text.
const GENERIC_SIGNATURE = /^(a constant, )?as compute-engine declares it$/;
const signatures = computed(() => {
  const byCall = new Map<string, NonNullable<ReferenceEntry["signatures"]>[number]>();
  for (const sig of entry.value?.signatures ?? []) {
    const seen = byCall.get(sig.call);
    if (seen === undefined || (GENERIC_SIGNATURE.test(seen.description) && !GENERIC_SIGNATURE.test(sig.description)))
      byCall.set(sig.call, sig);
  }
  return [...byCall.values()];
});

// The table on a collection's page: the build's derived explorer, else the record's own `enumerate:`.
const enumeration = computed(() => {
  const spec = props.explorer;
  if (spec !== undefined)
    return {
      expr: spec.expr,
      columns: spec.columns.join(", "),
      glyph: spec.glyph,
      pageSize: spec.pageSize,
      template: spec.template,
      size: spec.size,
      statistics: spec.statistics,
    };
  const own = entry.value?.enumerate;
  return own === undefined
    ? undefined
    : { ...own, pageSize: own.pageSize ?? 10, template: undefined, size: undefined, statistics: [] };
});

// What "Try it" lifts its controls from: the examples that stand as written, then the enumeration.
const tryItExamples = computed((): unknown[] => [
  ...(entry.value?.examples ?? [])
    .filter((ex) => ex.role !== "test" && ex.role !== "aspirational")
    .map((ex) => ex.expr),
  ...(entry.value?.enumerate ? [entry.value.enumerate.expr] : []),
]);

// notatio-out takes the MathJSON expression as a JSON string.
const toJson = (expr: unknown): string => JSON.stringify(expr);

// Record prose is markdown: `$…$` typeset from its TeX by KaTeX, `[[Head]]` a link to its page.
// A page doesn't link to itself.
const link = (name: string): string | undefined =>
  name !== props.name && getEntry(name) ? `/reference/symbol/${name}` : undefined;
// A call form in a code span (a signature), each head it calls linked.
const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const callHtml = (text: string): string =>
  escapeHtml(text).replace(/\b[A-Z][A-Za-z0-9]*(?=\()/g, (head) => {
    const href = link(head);
    return href === undefined ? head : `<a href="${href}">${head}</a>`;
  });

// `?epsil=…` (or `mathjson`, `latex`, `wolfram`) puts that expression in a live cell on the page,
// so any source quoted elsewhere can link to a running copy of itself under the head it's about.
const LIVE_SYNTAXES = ["epsil", "mathjson", "latex", "wolfram"] as const;
const live = ref<{ format: string; text: string } | undefined>();
const readLive = (): void => {
  const query = new URLSearchParams(location.search);
  const format = LIVE_SYNTAXES.find((f) => query.has(f));
  live.value = format === undefined ? undefined : { format, text: query.get(format) ?? "" };
};
const liveCell = ref<HTMLElement>();
const liveHref = (expr: unknown): string => `?mathjson=${encodeURIComponent(JSON.stringify(expr))}#live`;
const inline = (text?: string): string => renderInline(text ?? "", { link });
const block = (text: string): string => renderBlock(text, { link });
const prose = (markdown: string): string => renderProse(markdown, { link });

// What each implementation row is, for the badge tooltip and the pointer it shows.
const ORIGIN_TITLE: Record<string, string> = {
  reference: "the defining expression, in Epsil — the specification the others are checked against",
  native: "the TypeScript that actually runs",
  compiled: "produced by a compute-engine compile target",
  component: "bottoms out in a web component — the rendered element is the value",
  mapped: "the equivalent call in an external system",
};
const ENVIRONMENT_TITLE: Record<string, string> = {
  engine: "plain compute-engine evaluation; works anywhere the engine does",
  browser: "needs the DOM, and usually a custom element",
  gpu: "compiled to a shader and evaluated on the GPU",
  node: "server-side only",
  external: "another system's kernel entirely",
};
const MAPPINGS_SOURCE = "packages/oracle/src/mappings.ts";
const sourceOf = (impl: { origin: string; source?: string }): string | undefined =>
  impl.source ?? (impl.origin === "mapped" ? MAPPINGS_SOURCE : undefined);

// Why a head sits on the primitive frontier rather than reducing further.
const PRIMITIVE_REASON: Record<string, string> = {
  kernel: "a kernel — an algorithm over mutable state that would not be readable as a tree",
  numeric: "irreducibly numeric — it evaluates rather than rewrites",
  foreign: "hands off to something outside the engine entirely",
  axiom: "definitional — what other things are defined in terms of",
};

// Assertion outcome per example, reported by the cell's Out via notatio-assert
// (bubbles straight through -- the cell doesn't need to relay it).
const status = reactive<Record<number, string>>({});
const onAssert = (i: number, event: Event): void => {
  status[i] = (event as CustomEvent<{ status: string }>).detail.status;
  rendered[i] = true;
};

// Known-divergence chips, one per system the example diverges from.
const SYSTEM_LABEL: Record<string, string> = { wolfram: "Wolfram", numpy: "NumPy", sympy: "SymPy" };
const divergences = (ex: { divergence?: Record<string, string> }): { system: string; label: string; note: string }[] =>
  Object.entries(ex.divergence ?? {}).map(([system, note]) => ({
    system,
    label: SYSTEM_LABEL[system] ?? system,
    note,
  }));

// An example is a live notatio-cell; the cell owns editing, conversion and reset. We
// just track which examples are dirty (edited), for the card's classes and to hide
// what described the original value.
const dirty = reactive<Record<number, boolean>>({});
const onDirty = (i: number, event: Event): void => {
  dirty[i] = (event as CustomEvent<{ dirty: boolean }>).detail.dirty;
  if (dirty[i]) delete status[i];
};

// Other systems' runs of each example, from the head's implementations record (the loader
// attaches them; see `@notatio/oracle`).
const alternativesOf = (ex: { others?: Record<string, Alternative> }): Record<string, Alternative> | undefined =>
  ex.others && Object.keys(ex.others).length > 0 ? ex.others : undefined;
// A row's own note, preferring the entry's authored `divergence` prose over the scan's.
const notesOf = (ex: {
  others?: Record<string, { note?: string }>;
  divergence?: Record<string, string>;
}): Record<string, string> => {
  const notes: Record<string, string> = { ...ex.divergence };
  for (const [system, run] of Object.entries(ex.others ?? {})) {
    if (notes[system] === undefined && run.note) notes[system] = run.note;
  }
  return notes;
};
const sectionsOpen = ref(true);

/** A section's anchor: `Possible issues` → `#possible-issues`. */
const sectionId = (category: string): string => category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
// A linked section opens even under "close all" (`targeted`), and any other section that
// merely happens to contain the current deep-link target -- an `example/<id>` anchor, say --
// opens too (`openSections`), without forcing every section open.
const targeted = ref("");
const openSections = ref(new Set<string>());

/** Open any closed `<details class="ref-section">` ancestor of `id`, so a deep link into a
 * collapsed example category still lands on visible content. */
function openAncestorSections(id: string): void {
  const el = document.getElementById(id);
  const details = el?.closest("details.ref-section");
  if (details?.id) openSections.value.add(details.id);
}

// The URL's fragment (fragment.ts) decides what's targeted: a section, an example, or one
// case of a grouped card, which that card then shows. fragment.ts outlines and scrolls to
// it; this only makes sure it's rendered and visible.
const followFragment = async (): Promise<void> => {
  const id = fragment.value.target;
  targeted.value = id;
  if (id === "") return;
  const key = entry.value?.examples[targetedExample.value]?.group;
  if (key !== undefined) activeCase[key] = casesOf(key).indexOf(targetedExample.value);
  await nextTick();
  openAncestorSections(id);
};
watch(fragment, () => void followFragment());
onMounted(() => {
  showTests.value = new URLSearchParams(location.search).has("tests");
  readLive();
  if (live.value) void nextTick(() => liveCell.value?.scrollIntoView({ block: "center" }));
  void followFragment();
});

// Examples grouped into categories, keeping each example's original index so
// assertion status stays addressable.
const CATEGORY_ORDER = ["Basic", "Scope", "Applications", "Properties", "Possible issues", "Neat examples"];
// Examples sharing a `group` are cases of one example: a single card, where the first
// member sits, cycling through them. `activeCase` is the shown case's position per group.
const activeCase = reactive<Record<string, number>>({});
// `#example/<id>` is that example; a grouped card carries the anchor of the case it shows,
// so a link to any case lands on the card showing it.
const anchorOf = (ex: { id: string }): string => `example/${ex.id}`;
const membersOf = (key: string): number[] =>
  (entry.value?.examples ?? []).flatMap((ex, i) => (ex.group === key ? [i] : []));
const targetedExample = computed((): number =>
  targeted.value.startsWith("example/")
    ? (entry.value?.examples ?? []).findIndex((ex) => anchorOf(ex) === targeted.value)
    : -1,
);
// `?tests` shows the examples kept as data (`role: test`) along with the rest.
const showTests = ref(false);
// A link to an example that doesn't exist (an id since renamed, or the old `#example-3`).
const missingExample = computed(
  () => (targeted.value.startsWith("example/") && targetedExample.value === -1) || /^example-\d+/.test(targeted.value),
);
const shown = (ex: { role?: string }, i: number): boolean =>
  // Kept as data, not rendered -- unless a deep link or `?tests` asks for it. A row waiting
  // in triage holds our unsettled answer, so it isn't shown even then.
  ex.role !== "triage" && (ex.role !== "test" || showTests.value || i === targetedExample.value);
const toggleTests = (): void => {
  showTests.value = !showTests.value;
  const url = new URL(location.href);
  if (showTests.value) url.searchParams.set("tests", "");
  else url.searchParams.delete("tests");
  history.replaceState(history.state, "", url);
};
const casesOf = (key: string): number[] => membersOf(key).filter((i) => shown(entry.value!.examples[i]!, i));
const cycle = (key: string, cases: readonly number[], step: number): void => {
  const was = entry.value!.examples[cases[activeCase[key] ?? 0]!]!;
  activeCase[key] = ((activeCase[key] ?? 0) + step + cases.length) % cases.length;
  // A card the URL names keeps naming the case it shows.
  if (fragment.value.target === anchorOf(was)) {
    setFragment(anchorOf(entry.value!.examples[cases[activeCase[key]]!]!));
  }
};
const grouped = computed(() => {
  const list = entry.value?.examples ?? [];
  type Card = {
    ex: (typeof list)[number];
    i: number;
    first: number;
    key?: string;
    cases: number[];
  };
  const byCategory = new Map<string, Card[]>();
  const placed = new Set<string>();
  list.forEach((first, f) => {
    if (!shown(first, f)) return;
    const key = first.group;
    if (key !== undefined && placed.has(key)) return;
    let card: Card = { ex: first, i: f, first: f, cases: [f] };
    if (key !== undefined) {
      placed.add(key);
      const cases = casesOf(key);
      const i = cases[Math.min(activeCase[key] ?? 0, cases.length - 1)]!;
      card = { ex: list[i]!, i, first: f, key, cases };
    }
    const category = first.category ?? "Basic";
    const group = byCategory.get(category) ?? [];
    group.push(card);
    byCategory.set(category, group);
  });
  const rank = (c: string): number => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  return [...byCategory.entries()]
    .toSorted(([a], [b]) => rank(a) - rank(b))
    .map(([category, items]) => ({ category, items }));
});
// Examples kept as data (grid points, edge cases) that the page leaves out.
const testCount = computed(() => (entry.value?.examples ?? []).filter((ex) => ex.role === "test").length);
</script>

<template>
  <div v-if="entry" class="reference-entry">
    <p v-if="entry.stub === 'engine'" class="ref-stub">
      Generated from the engine's own definition: compute-engine's symbol, which we neither extend nor document by hand.
      <template v-if="!entry.examples.length">No examples yet — the crosswalk is the reason it has a page.</template>
    </p>
    <p v-else-if="entry.stub === 'carrier' && entry.domain !== 'Carrier domains'" class="ref-stub">
      A name from the enumeratio catalogue with no kernel of its own yet; this page carries its crosswalk only.
    </p>
    <p v-else-if="entry.stub === 'carrier'" class="ref-stub">
      A carrier domain from <a href="/reference/domains/">the domains catalogue</a>; the signature is its storage shape.
      What is known about it elsewhere is mostly recorded against the collections that enumerate it, and says so.
    </p>
    <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
    <p v-html="inline(entry.summary)"></p>

    <Crosswalk :references="headwide" />

    <div v-if="signatures.length" id="signatures" class="ref-signatures">
      <div v-for="(sig, i) in signatures" :key="i" class="ref-signature">
        <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
        <code v-html="callHtml(sig.call)"></code>
        <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
        <span v-if="sig.description !== entry.summary" class="ref-sig-desc" v-html="inline(sig.description)"></span>
        <Crosswalk v-if="forSignature(sig).length" :references="forSignature(sig)" inline />
      </div>
    </div>
    <p v-else id="signatures" class="ref-sig">
      <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
      <code v-html="callHtml(entry.signature)"></code>
    </p>

    <details v-if="overloads?.length" id="typed-signatures" class="ref-typed" open>
      <summary>Typed signatures</summary>
      <table>
        <thead>
          <tr>
            <th>Type</th>
            <th>Package</th>
            <th>Applies</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(o, i) in overloads" :key="i">
            <td>
              <code>{{ o.type ?? "untyped" }}</code>
            </td>
            <td>
              <code>{{ o.package }}</code>
              <span v-if="o.overrides" class="ref-typed-note"
                >replaces <code>{{ o.overrides }}</code></span
              >
            </td>
            <td>{{ scopeOf(o) ?? "always" }}</td>
          </tr>
        </tbody>
      </table>
    </details>

    <section v-if="live" id="live" ref="liveCell" class="ref-live">
      <h2>Live</h2>
      <ClientOnly>
        <notatio-cell
          :key="`${live.format}:${live.text}`"
          :format="live.format"
          :value="live.text"
          :out-form="entry.outForm ?? 'standard'"
          :evaluate.prop="entry.outEvaluate !== false"
          :resolveHead.prop="resolveHead"
        ></notatio-cell>
      </ClientOnly>
    </section>

    <p class="ref-meta">
      <span>Domain: {{ entry.domain }}</span>
      <template v-if="drawnAs">
        <span class="sep">·</span>
        <span
          >Drawn as
          <a :href="`/reference/component/${drawnAs}`"
            ><code>{{ drawnAs }}</code></a
          ></span
        >
      </template>
      <template v-if="gallery">
        <span class="sep">·</span>
        <a href="/explore/plots/">all plots</a>
      </template>
    </p>

    <details v-if="entry.body || entry.details?.length" id="details" class="ref-details" open>
      <summary>Details</summary>
      <!-- The record's body, as markdown; a record written without one has only its details. -->
      <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
      <div v-if="entry.body" class="ref-body" v-html="prose(entry.body)"></div>
      <ul v-else>
        <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
        <li v-for="(d, i) in entry.details" :key="i" v-html="block(d)"></li>
      </ul>
    </details>

    <section v-if="definitions?.length" id="definition" class="ref-definition">
      <h2>Definition</h2>
      <p class="ref-definition-note">Epsil, as the implementation runs it.</p>
      <template v-for="d in definitions" :key="d.label">
        <p class="ref-definition-label">
          <code>{{ d.label }}</code>
        </p>
        <pre><code>{{ d.source }}</code></pre>
      </template>
    </section>

    <CarrierFields v-if="fields" :fields="fields" />

    <section v-if="enumeration" id="enumeration">
      <h2>Enumeration</h2>
      <ClientOnly>
        <notatio-collection-table
          :expr="enumeration.expr"
          :columns="enumeration.columns"
          :glyph="enumeration.glyph"
          :page-size="enumeration.pageSize"
          :template="enumeration.template"
          :size="enumeration.size?.start"
          :size-min="enumeration.size?.min"
          :size-max="enumeration.size?.max"
          :statistics.prop="enumeration.statistics ?? []"
        ></notatio-collection-table>
      </ClientOnly>
    </section>

    <TryIt
      v-if="parameters?.length || explorer?.template"
      :name="name"
      :examples="tryItExamples"
      :parameters="parameters ?? []"
      :explorer="explorer"
      :carrier-slot="carrierSlot"
      :max-size="maxSize"
      :option-values="optionValues"
    />

    <FunctionView :name="name" :view="functionView" />

    <p v-if="missingExample" class="ref-stub">
      No example here is called <code>{{ targeted }}</code
      >; the link may be from before examples were renamed.
    </p>

    <div v-if="grouped.length || testCount" class="ref-examples-head">
      <h2>Examples</h2>
      <span v-if="testCount" class="ref-hidden-count">
        {{ testCount }} more kept as data, checked against the oracles
        <button @click="toggleTests">{{ showTests ? "hide" : "show" }}</button>
      </span>
      <span class="ref-view">
        <button v-if="grouped.length > 1" @click="sectionsOpen = !sectionsOpen">
          {{ sectionsOpen ? "close all" : "open all" }}
        </button>
      </span>
    </div>
    <details
      v-for="group in grouped"
      :key="group.category"
      class="ref-section"
      :class="{ 'is-bare': grouped.length <= 1 }"
      :id="sectionId(group.category)"
      :open="sectionsOpen || sectionId(group.category) === targeted || openSections.has(sectionId(group.category))"
    >
      <summary class="ref-category">
        {{ group.category }}
        <a class="ref-anchor" :href="`#${sectionId(group.category)}`" :aria-label="`Link to ${group.category}`">#</a>
      </summary>
      <div
        v-for="{ ex, i, first, key, cases } in group.items"
        :key="key ?? i"
        :id="anchorOf(ex)"
        class="ref-example"
        :class="{
          'is-mismatch': status[i] === 'mismatch' && ex.role !== 'aspirational' && !dirty[i],
          'is-diagnostic': status[i] === 'error' && ex.role !== 'aspirational',
          'is-planned': ex.role === 'aspirational',
          'is-divergent': divergences(ex).length > 0 && !dirty[i],
          'is-edited': dirty[i],
        }"
      >
        <div v-if="key && cases.length > 1" class="ref-cases">
          <button aria-label="Previous case" @click="cycle(key, cases, -1)">‹</button>
          <span>{{ cases.indexOf(i) + 1 }} / {{ cases.length }}</span>
          <button aria-label="Next case" @click="cycle(key, cases, 1)">›</button>
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
        <p v-if="ex.caption" class="ref-caption" v-html="inline(ex.caption)"></p>
        <a class="ref-open" :href="liveHref(ex.expr)" title="Open this expression in a live cell">live ↗</a>
        <!-- eslint-disable vue/no-v-html -- typeset at build from the recorded answer -->
        <div v-if="typeset(i) && !rendered[i]" class="ref-prerendered">
          <span class="ref-io-label">In</span
          ><span :data-prerender="`${i}:in`" v-html="prerenderedHtml[`${i}:in`]"></span>
          <span class="ref-io-label">Out</span
          ><span :data-prerender="`${i}:out`" v-html="prerenderedHtml[`${i}:out`]"></span>
        </div>
        <!-- eslint-enable vue/no-v-html -->
        <ClientOnly>
          <notatio-cell
            :key="i"
            :class="{ 'ref-cell-pending': typeset(i) && !rendered[i] }"
            :prerendered.prop="answered(i)"
            format="mathjson"
            :value="toJson(ex.expr)"
            :out-form="entry.outForm ?? 'standard'"
            :evaluate.prop="entry.outEvaluate !== false"
            :expect="entry.outEvaluate === false || ex.volatile ? '' : toJson(ex.expected)"
            :planned.prop="entry.outEvaluate !== false && ex.role === 'aspirational'"
            :resolveHead.prop="resolveHead"
            @notatio-dirty="onDirty(i, $event)"
            @notatio-assert="onAssert(i, $event)"
          >
            <span v-if="ex.role === 'aspirational'" slot="aside" class="ref-planned-badge">not yet implemented</span>
            <ExampleAlternatives
              v-else-if="alternativesOf(ex)"
              slot="aside"
              :anchor="anchorOf(ex)"
              :alternatives="alternativesOf(ex)!"
              :notes="notesOf(ex)"
            />
            <span v-for="d in divergences(ex)" v-else :key="d.system" slot="aside" class="ref-divergent-badge">
              differs from {{ d.label }}
            </span>
          </notatio-cell>
        </ClientOnly>
        <template v-if="!dirty[i] && !alternativesOf(ex)">
          <template v-for="d in divergences(ex)" :key="d.system">
            <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
            <p class="ref-divergence-note" v-html="inline(d.note)"></p>
          </template>
        </template>
        <!-- The value is held to one known from outside our evaluation (tests/known.test.ts). -->
        <p v-if="ex.source" class="ref-known">Known value · {{ ex.source }}</p>
      </div>
    </details>

    <AboutPanel :name="name" :entry="entry" :references="references" />

    <section v-if="entry.primitive || entry.bindings?.length" id="implementation">
      <h2>Implementation</h2>
      <p v-if="entry.primitive" class="ref-primitive">
        <span class="ref-badge is-primitive">primitive · {{ entry.primitive }}</span>
        <span class="ref-primitive-reason">{{ PRIMITIVE_REASON[entry.primitive] }}</span>
      </p>
      <div v-for="(impl, i) in entry.bindings ?? []" :key="i" class="ref-impl" :data-origin="impl.origin">
        <div class="ref-impl-head">
          <span class="ref-badge ref-origin" :title="ORIGIN_TITLE[impl.origin]">
            {{ impl.origin }}
          </span>
          <span v-if="impl.environment" class="ref-badge ref-env" :title="ENVIRONMENT_TITLE[impl.environment]">
            {{ impl.environment }}
          </span>
          <code class="ref-impl-form">{{ impl.form }}</code>
          <code v-if="sourceOf(impl)" class="ref-impl-source">{{ sourceOf(impl) }}</code>
        </div>
        <ClientOnly>
          <notatio-out
            v-if="impl.expr !== undefined"
            label="Def"
            :value="toJson(impl.expr)"
            format="mathjson"
            form="tree"
            raw
            :resolveHead.prop="resolveHead"
          />
        </ClientOnly>
        <notatio-code v-if="impl.code" :language="impl.form" :value="impl.code" />
        <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
        <p v-if="impl.produces" class="ref-impl-note" v-html="`Produces ${inline(impl.produces)}.`"></p>
        <!-- eslint-disable-next-line vue/no-v-html -- prose is trusted local data -->
        <p v-if="impl.note" class="ref-impl-note" v-html="inline(impl.note)"></p>
      </div>
    </section>

    <p v-if="entry.seeAlso?.length" class="ref-see">
      See also:
      <template v-for="(n, i) in entry.seeAlso" :key="n">
        <a :href="`/reference/symbol/${n}`"
          ><code>{{ n }}</code></a
        ><span v-if="i < entry.seeAlso.length - 1">, </span>
      </template>
    </p>
  </div>
  <div v-else>
    <p>Unknown reference entry: {{ name }}</p>
  </div>
</template>

<style scoped>
/* The summary is the page's lede. */
.reference-entry > p:first-of-type:not(.ref-stub),
.reference-entry > .ref-stub + p {
  font-size: 1.3rem;
  line-height: 1.5;
  color: var(--ink);
  margin-top: 0;
}
.ref-live {
  margin: 1.5rem 0;
  padding: 0.75rem 1rem;
  border: 1px solid var(--blue);
  border-radius: var(--radius-2);
}
.ref-open {
  float: right;
  margin-left: 0.5rem;
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  color: var(--ink-3);
  text-decoration: none;
  opacity: 0;
  transition: opacity 0.15s;
}
.ref-example:hover .ref-open,
.ref-open:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .ref-open {
    opacity: 1;
  }
}
.ref-open:hover {
  color: var(--vp-c-brand-1);
}
.ref-live h2 {
  margin: 0 0 0.5rem;
  padding: 0;
  border: 0;
  font-size: 1rem;
}
.ref-prerendered {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 0.25rem 0.75rem;
  align-items: baseline;
  margin: 0.25rem 0;
}
/* A formula wider than the column scrolls in its own box, not the page (the live cell does the same). */
.ref-prerendered > span:not(.ref-io-label) {
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
}
.ref-io-label {
  font-family: var(--font-code);
  font-size: 0.75rem;
  color: var(--ink-3);
  min-width: 2.5rem;
}
.ref-cell-pending {
  display: none;
}
/* Signatures: each call form on its own ruled row, the call in mono and what it means beside it. */
.ref-sig code {
  font-size: 1.05rem;
}
.ref-signatures {
  margin: 1.5rem 0;
  border-top: 1.5px solid var(--ink);
  border-bottom: 1.5px solid var(--ink);
}
.ref-signature {
  padding: 0.6rem 0;
  line-height: 1.5;
}
.ref-signature + .ref-signature {
  border-top: var(--hairline);
}
.ref-signature > code,
.ref-sig > code {
  font-size: 0.95rem;
  font-weight: 500;
  background: none;
  padding: 0;
}
.ref-sig-desc {
  margin-left: 0.75rem;
  font-family: var(--font-prose);
  font-size: 1.05rem;
  color: var(--ink-2);
}
.ref-typed {
  margin: 0.75rem 0;
}
.ref-typed summary,
.ref-details summary {
  cursor: pointer;
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-3);
}
.ref-typed table {
  display: table;
  font-size: 0.85rem;
  margin: 0.5rem 0;
}
.ref-typed-note {
  margin-left: 0.5rem;
  color: var(--vp-c-text-3);
}
.ref-details {
  margin: 1rem 0;
}
/* Collapsible example sections; no chrome, aligned with the examples. */
.ref-section {
  margin: 0.5rem 0;
}
.ref-section > summary.ref-category {
  cursor: pointer;
  list-style: none;
}
.ref-section > summary.ref-category::-webkit-details-marker {
  display: none;
}
.ref-section > summary.ref-category::before {
  content: "▾";
  display: inline-block;
  margin-right: 0.35rem;
  color: var(--rubric);
  transition: transform 0.15s;
}
.ref-section:not([open]) > summary.ref-category::before {
  transform: rotate(-90deg);
}
.ref-anchor {
  margin-left: 0.35rem;
  color: var(--vp-c-brand-1);
  opacity: 0;
  text-decoration: none;
  transition: opacity 0.15s;
}
.ref-section > summary:hover .ref-anchor,
.ref-anchor:focus {
  opacity: 1;
}
.ref-section {
  scroll-margin-top: calc(var(--vp-nav-height) + 1rem);
}
/* Deep-link targets (example/<id>, signatures, details, enumeration, implementation):
   space for the fixed nav bar, and a brief flash when landed on via hash. */
#signatures,
#details,
#definition,
#enumeration,
#implementation,
.ref-example {
  scroll-margin-top: calc(var(--vp-nav-height) + 1rem);
}
.ref-section.is-bare > summary {
  display: none;
}
.ref-details ul {
  margin: 0.5rem 0 0;
  padding-left: 1.1rem;
}
.ref-details li,
.ref-body {
  margin: 0.3rem 0;
  color: var(--ink);
}
.ref-body :deep(p) {
  margin: 0.75rem 0;
}
.ref-body :deep(ul) {
  margin: 0.5rem 0 0;
  padding-left: 1.1rem;
}
.ref-definition-note,
.ref-definition-label {
  margin: 0.4rem 0 0;
  color: var(--ink-2);
  font-size: 0.95rem;
}
.ref-definition pre {
  margin: 0.25rem 0 0.75rem;
  padding: 0.75rem 1rem;
  overflow-x: auto;
  background: var(--paper-sunken);
  border: var(--hairline);
  border-radius: var(--radius-2);
  font-size: 0.85rem;
  line-height: 1.6;
}
.ref-stub {
  color: var(--ink-2);
  font-size: 0.95rem;
  border-left: 2px solid var(--rule-strong);
  padding-left: 1rem;
}
.ref-meta {
  font-family: var(--font-ui);
  color: var(--ink-3);
  font-size: var(--text-sm);
}
/* An example is a ruled entry, not a card: caption, then In and Out, on the page's own paper.
   Its state shows as a rule in the left margin. */
.ref-example {
  margin: 0;
  padding: 1rem 0 1rem 1rem;
  border-top: var(--hairline);
  border-left: 2px solid transparent;
}
/* Snapshot assertion failed -- result diverged from the pinned expected value. */
.ref-example.is-mismatch {
  border-left-color: var(--red);
  background: var(--red-wash);
}
/* compute-engine returned a diagnostic (an Error atom) rather than a value. */
.ref-example.is-diagnostic {
  border-left-color: var(--ochre);
  background: var(--ochre-wash);
}
/* A borrowed target compute-engine doesn't reproduce yet -- a capability gap. */
.ref-example.is-planned {
  border-left: 2px dashed var(--blue);
}
.ref-known {
  margin: 0.25rem 0 0;
  font-family: var(--font-ui);
  color: var(--ink-3);
  font-size: var(--text-xs);
}
.ref-planned-badge {
  margin-left: 0.5rem;
  padding: 0.05rem 0.45rem;
  border-radius: var(--radius-1);
  background: var(--blue-wash);
  color: var(--blue);
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  white-space: nowrap;
}
/* The reader has changed the input. */
.ref-example.is-edited {
  border-left: 2px dashed var(--rule-strong);
}
/* The caption describes the original, not the edit. */
.ref-example.is-edited .ref-caption {
  opacity: 0.45;
}
/* A deliberate, documented divergence from another system (the result is correct). */
.ref-example.is-divergent {
  border-left: 2px solid var(--ochre);
}
.ref-divergent-badge {
  margin-left: 0.5rem;
  padding: 0.05rem 0.45rem;
  border-radius: var(--radius-1);
  background: var(--ochre-wash);
  color: var(--ochre);
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  white-space: nowrap;
}
.ref-divergence-note {
  margin: 0.35rem 0 0;
  color: var(--ink-2);
  font-size: 0.9rem;
}
.ref-category {
  margin: 2rem 0 0.6rem;
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-2);
}
.ref-hidden-count {
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  color: var(--ink-3);
  margin-right: auto;
  margin-left: 0.75rem;
}
/* The section's rule runs the column, so the head carries it rather than its h2. */
.ref-examples-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 3.5rem;
  padding-top: 1.5rem;
  border-top: var(--hairline);
}
.ref-examples-head h2 {
  margin: 0 0 1rem;
  padding: 0;
  border: 0;
}
.ref-view {
  display: flex;
  gap: 0.6rem;
  font-size: 0.75rem;
}
.ref-view button {
  color: var(--vp-c-text-3);
  cursor: pointer;
}
.ref-view button:hover {
  color: var(--vp-c-brand-1);
}
.ref-cases {
  float: right;
  display: flex;
  gap: 0.3rem;
  align-items: center;
  color: var(--vp-c-text-2);
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
.ref-cases button {
  padding: 0 0.35rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: var(--radius-1);
}
.ref-cases button:hover {
  color: var(--vp-c-brand-1);
}
.ref-caption {
  margin: 0 0 0.5rem;
  color: var(--ink-2);
  font-size: 1rem;
  line-height: 1.45;
}
/* Implementation rows: what the head is made of, one per implementation. */
.ref-badge {
  display: inline-block;
  padding: 0.05rem 0.45rem;
  border-radius: var(--radius-1);
  font-family: var(--vp-font-family-mono);
  font-size: 0.72rem;
  line-height: 1.5;
  white-space: nowrap;
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-2);
}
.ref-badge.ref-origin {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}
.ref-badge.is-primitive {
  background: var(--ochre-wash);
  color: var(--ochre);
}
.ref-primitive {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  color: var(--vp-c-text-2);
  font-size: 0.9rem;
}
.ref-impl {
  margin: 0;
  padding: 0.9rem 0 0.9rem 1rem;
  border-top: var(--hairline);
  border-left: 2px solid transparent;
}
/* The reference row is the specification -- set it apart from the rows checked against it. */
.ref-impl[data-origin="reference"] {
  border-left-color: var(--blue);
}
.ref-impl-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.5rem;
}
.ref-impl-form {
  font-size: 0.85rem;
}
.ref-impl-source {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--vp-c-text-2);
  font-size: 0.8rem;
}
.ref-impl notatio-out {
  display: block;
  margin: 0.5rem 0 0;
}
.ref-impl notatio-code {
  display: block;
  margin: 0.5rem 0 0;
}
.ref-impl-note {
  margin: 0.35rem 0 0;
  color: var(--ink-2);
  font-size: 0.9rem;
}
</style>
