<script setup lang="ts">
import { isCrosswalkSystem, SOURCES } from "@notatio/reference";
import { computed, ref, watch } from "vue";
import { fragment, setFragment } from "../fragment.ts";

// Another system's run of one example: the source it was given and what came back. Same
// vocabulary as the implementations records (`OtherSystemRun`, packages/entry/src/types.ts).
export interface Alternative {
  readonly input: string;
  readonly output: string;
  readonly verdict: "agree" | "disagree" | "inconclusive" | "error";
  readonly kind?: string;
  /** Set on a `kind: "ours"` row: the issue tracking our side's gap. */
  readonly issue?: number;
}

const props = defineProps<{
  alternatives: Record<string, Alternative>;
  notes?: Record<string, string>;
  /** The example's anchor: `#<anchor>=<system>` opens that system's tab. */
  anchor?: string;
}>();

// Tabs are narrow: the short name where the crosswalk's label is long.
const SHORT: Record<string, string> = { wolfram: "Wolfram", sage: "Sage" };
const label = (system: string): string => SHORT[system] ?? (isCrosswalkSystem(system) ? SOURCES[system].label : system);
const MARK: Record<Alternative["verdict"], string> = {
  agree: "",
  disagree: "≠",
  inconclusive: "∅",
  error: "!",
};
const TITLE: Record<Alternative["verdict"], string> = {
  agree: "agrees",
  disagree: "gives a different answer",
  inconclusive: "leaves it unevaluated",
  error: "raises an error",
};

const systems = computed(() => Object.keys(props.alternatives));
const active = ref<string | undefined>();
const named = (): boolean => props.anchor !== undefined && fragment.value.target === props.anchor;
watch(
  fragment,
  (f) => {
    if (named() && f.sub !== undefined && f.sub in props.alternatives) active.value = f.sub;
  },
  { immediate: true },
);
const toggle = (system: string): void => {
  active.value = active.value === system ? undefined : system;
  // Only an example the URL already names records its tab there.
  if (named()) setFragment(props.anchor!, active.value);
};
const shown = computed(() => (active.value === undefined ? undefined : props.alternatives[active.value]));
</script>

<template>
  <div class="alt">
    <div class="alt-tabs" role="tablist">
      <button
        v-for="system in systems"
        :key="system"
        role="tab"
        class="alt-tab"
        :class="[`is-${alternatives[system]!.verdict}`, { 'is-active': active === system }]"
        :aria-selected="active === system"
        :title="`${label(system)} ${TITLE[alternatives[system]!.verdict]}`"
        @click="toggle(system)"
      >
        {{ label(system) }}
        <span v-if="MARK[alternatives[system]!.verdict]" class="alt-mark">{{
          MARK[alternatives[system]!.verdict]
        }}</span>
      </button>
    </div>
    <div v-if="shown" class="alt-panel" role="tabpanel">
      <div class="alt-row">
        <span class="alt-label">In</span><code>{{ shown.input }}</code>
      </div>
      <div class="alt-row">
        <span class="alt-label">Out</span><code>{{ shown.output }}</code>
      </div>
      <p v-if="active && notes?.[active]" class="alt-note">{{ notes[active] }}</p>
      <p v-if="shown.kind === 'ours' && shown.issue" class="alt-note">
        A gap on our side, tracked in
        <a :href="`https://github.com/enumeratio/notatio/issues/${shown.issue}`">#{{ shown.issue }}</a
        >.
      </p>
    </div>
  </div>
</template>

<style scoped>
/* The tabs float right on the Out row; an opened panel wraps below it, full width. */
.alt {
  display: contents;
}
/* The names wrap to a second line on a narrow screen rather than widening the page. */
.alt-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.7rem;
  margin-left: auto;
  min-width: 0;
}
/* The other systems' answers: quiet names in a row, underlined when open. */
.alt-tab {
  padding: 0;
  border-bottom: 1px solid transparent;
  color: var(--ink-3);
  font-family: var(--font-ui);
  font-size: var(--text-xs);
  line-height: 1.5;
  cursor: pointer;
  transition:
    color 0.15s,
    border-color 0.15s;
}
.alt-tab:hover,
.alt-tab.is-active {
  border-bottom-color: var(--rubric);
  color: var(--ink);
}
.alt-mark {
  margin-left: 0.15rem;
}
.alt-tab.is-disagree .alt-mark,
.alt-tab.is-inconclusive .alt-mark,
.alt-tab.is-error .alt-mark {
  color: var(--ochre);
}
.alt-panel {
  flex-basis: 100%;
  margin-top: 0.3rem;
  padding: 0.35rem 0.6rem;
  border-left: 2px solid var(--rule-strong);
  font-family: var(--font-ui);
  font-size: var(--text-sm);
}
.alt-row {
  display: flex;
  gap: 0.6rem;
  align-items: baseline;
}
.alt-label {
  min-width: 1.6rem;
  color: var(--vp-c-text-3);
  font-size: 0.72rem;
}
.alt-note {
  margin: 0.25rem 0 0;
  color: var(--vp-c-text-2);
}
</style>
