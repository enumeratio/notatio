// These elements render in light DOM (typeset markup needs the page's KaTeX and
// MathLive stylesheets), so their styles live in one document-level stylesheet
// injected on first use rather than per-shadow-root.

import { BOX_LAYOUT_CSS } from "@notatio/frontend/core";
import { ensureCopyHandler } from "./selection.ts";

let injected = false;

const CSS = `
/* The widest a drawing grows to in a wide column: a plot, chart or 3-D figure takes the column up to this, never past it.
   A theme overrides the property; the viewBox keeps each drawing's aspect ratio. */
:root { --notatio-plot-width: 520px; }
notatio-in, notatio-out, notatio-cell { display: block; }
/* An In line wider than its column (KaTeX does not break a long call) scrolls inside its own box,
   never the page: the box may shrink below its content and clips with a scrollbar. */
notatio-in { min-width: 0; max-width: 100%; }
notatio-in .notatio-static { display: block; min-width: 0; max-width: 100%; overflow-x: auto; overflow-y: hidden; }
/* An Out row shrinks with its cell, and a typeset value too wide for it scrolls in its own box rather than
   widening the page at phone width (a long interval or digit string; BL-658). */
.notatio-row > notatio-out { min-width: 0; max-width: 100%; }
notatio-out .notatio-line > .notatio-render { min-width: 0; max-width: 100%; }
/* An Out holding a plot or 3-D figure takes the room its row has, so the drawing grows to the column. */
.notatio-row > notatio-out:has(.notatio-render > :is(graphics-box[data-plot], graphics-3d-box)),
notatio-out .notatio-line > .notatio-render:has(> :is(graphics-box[data-plot], graphics-3d-box)) { flex: 1 1 0; }
notatio-out .notatio-line > .notatio-render:has(> form-box) { overflow-x: auto; overflow-y: hidden; }
notatio-out[inline] { display: inline; }
notatio-out[display] {
  display: block;
  text-align: center;
  margin: 1.1rem 0;
  overflow-x: auto;
  overflow-y: hidden;
}

/* A picture inline in prose: a Show drawn without its card, sized to the line. */
graphics-box.inline-figure { display: inline-flex; flex: none; width: auto; vertical-align: middle; line-height: normal; margin: 0; border: 0; background: none; }
graphics-box.inline-figure .graphics-box-figure { margin: 0; border: 0; background: none; }
graphics-box.inline-figure .graphics-box-layers { background: none !important; }

/* A plot whose expression names a symbol with no value says so, in place of a blank frame. */
.graphics-box-unbound { display: block; padding: 0.6rem 0.8rem; font-size: 0.85rem; line-height: 1.4; color: var(--vp-c-text-2, #666); }

/* Plots are block figures sized to a max width; the viewBox drives the ratio. */
graphics-box[data-plot] { display: block; flex: 0 1 auto; width: min(100%, var(--notatio-plot-width, 520px)); line-height: 0; position: relative; }
graphics-box[data-plot]:has(svg[aria-label="polar plot"]) { width: min(100%, calc(var(--notatio-plot-width, 520px) * 260 / 340)); }
graphics-box[data-plot] .graphics-box-plot { display: block; max-width: 100%; position: relative; }
/* A region plot drawn per pixel: its canvas fills the plot area, under the frame the SVG draws. */
graphics-box[data-plot] canvas.graphics-box-field { position: absolute; pointer-events: none; }
graphics-box[data-plot] canvas.graphics-box-field + svg { position: relative; }
graphics-box[data-plot] svg { width: 100%; height: auto; overflow: hidden; }

/* A figure in space: a projected surface, mesh, bars or curve whose axis labels can sit just outside
   the viewBox. Dragging turns it. */
graphics-3d-box { display: block; line-height: 0; }
graphics-3d-box .graphics-3d-box-view { display: block; width: min(100%, calc(var(--notatio-plot-width, 520px) * 360 / 340)); max-width: 100%; cursor: grab; touch-action: none; user-select: none; }
graphics-3d-box .graphics-3d-box-view:active { cursor: grabbing; }
graphics-3d-box svg { width: 100%; height: auto; overflow: visible; }
/* The WebGL backend's figure: the box's back edges, a canvas over them, then the labels, all one size. */
graphics-3d-box .graphics-3d-box-stage { position: relative; display: block; width: 100%; }
graphics-3d-box .graphics-3d-box-stage svg { display: block; width: 100%; max-width: none; }
graphics-3d-box .graphics-3d-box-stage .graphics-3d-box-over { position: absolute; left: 0; top: 0; height: 100%; pointer-events: none; }
graphics-3d-box .graphics-3d-box-canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
graphics-3d-box .graphics-3d-box-badge { margin-left: 0.5em; padding: 0.05em 0.4em; border-radius: 4px; font-size: 0.72em; font-weight: 600; letter-spacing: 0.04em; background: var(--notatio-accent, #d97706); color: #fff; }

/* Diagrams (GraphPlot, TreeGraph, LayeredGraphPlot, Dendrogram and TorusSquare): block figures at a fixed width. */
graphics-box[data-diagram] { display: block; flex: 0 1 auto; width: auto; line-height: 0; position: relative; }
graphics-box[data-diagram] .graphics-box-plot { display: inline-block; max-width: 100%; }
graphics-box[data-diagram] svg { width: 340px; max-width: 100%; height: auto; overflow: visible; }
graphics-box[data-diagram="torus"] svg { width: 360px; }

notatio-in math-field {
  width: 100%;
  font-size: 1.1rem;
  /* --vp-* / --notatio-* custom properties keep the editor theme-aware. */
  color: var(--notatio-fg, var(--vp-c-text-1, inherit));
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 8px;
  padding: 0.4rem 0.6rem;
}
/* In a cell the field reads as typeset math: no box until it has focus or hover. */
.notatio-cell notatio-in math-field {
  background: transparent;
  border-color: transparent;
  padding-left: 0.2rem;
}
.notatio-cell notatio-in math-field:hover { border-color: var(--notatio-border, var(--vp-c-divider, #d4d4d8)); }
.notatio-cell notatio-in math-field:focus-within {
  border-color: var(--notatio-accent, var(--vp-c-brand-1, #3451b2));
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
}
/* The field and its play button (when shown) form one input group: no gap, one
   shared seam -- the field's right corner only flattens when something sits there. */
.notatio-in-row { display: flex; align-items: stretch; position: relative; }
/* An empty typeset input is still a target to click: it keeps a line's height and a little width. */
.notatio-in-row .notatio-static.is-editable { flex: 1; min-width: 4rem; min-height: 1.6em; cursor: text; }
.notatio-in-row math-field {
  flex: 1;
  min-width: 0;
}
.notatio-in-row math-field:not(:last-child) {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}
/* A control sitting beside the field (currently just the play button): quiet
   until active, on the field's own border -- the shared edge is drawn once. */
.notatio-head-btn {
  flex: 0 0 auto;
  margin-left: -1px;
  padding: 0 0.5rem;
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
  color: var(--vp-c-text-3, #888);
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.78rem;
  line-height: 1.4;
  cursor: pointer;
  user-select: none;
  list-style: none;
}
.notatio-head-btn:last-child { border-radius: 0 8px 8px 0; }
.notatio-head-btn:hover { color: var(--vp-c-brand-1, #3451b2); }
.notatio-head-btn[aria-pressed="true"] {
  z-index: 1; /* the applied border wins the seam it shares with the field */
  border-color: var(--vp-c-brand-1, #3451b2);
  color: var(--vp-c-brand-1, #3451b2);
  background: var(--vp-c-brand-soft, var(--vp-c-bg-soft, #f2f2f2));
}

/* Hide the toolbar toggles; the context menu is still available on right-click. */
notatio-in math-field::part(virtual-keyboard-toggle),
notatio-in math-field::part(menu-toggle) { display: none; }

.notatio-row { display: flex; align-items: baseline; gap: 0.5rem; margin: 0.25rem 0; }
.style-box-label {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.75rem;
  color: var(--vp-c-text-3, #888);
  min-width: 2.5rem;
  user-select: none;
}
.notatio-out-label { color: var(--vp-c-brand-1, #b3355a); }
/* Its own line height: inside a plot (line-height: 0 above) a message that wraps would draw its lines on one another. */
.notatio-error { color: var(--vp-c-danger-1, #c0392b); font-family: var(--notatio-mono, monospace); line-height: 1.4; overflow-wrap: anywhere; }

/* A reactive dynamic module (TrackedSymbols) flags a cell its schedule rejects -- a
   duplicate definition, a cycle, an ordinal reference -- with this attribute; the
   message itself is the cell's title attribute. */
notatio-cell[data-reactive-error] {
  outline: 1px dashed var(--vp-c-danger-1, #c0392b);
  outline-offset: 2px;
}

.notatio-render { display: inline-block; }

.notatio-form-src {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.85rem;
  white-space: pre-wrap;
  word-break: break-word;
}

/* <notatio-cell>: the plain text editors for in-form="input"/"full"/"wolfram"/"tex". */
.notatio-cell-text {
  box-sizing: border-box;
  max-width: 100%;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.85rem;
  color: var(--notatio-fg, var(--vp-c-text-1, inherit));
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 8px;
  padding: 0.35rem 0.6rem;
  resize: vertical;
}
/* Appears once an edit lands; restores the cell's original value and editor. */
.notatio-reset {
  flex: 0 0 auto;
  margin-left: auto;
  border: 0;
  padding: 0;
  background: none;
  color: var(--vp-c-text-3, #aaa);
  font-size: 0.72rem;
  white-space: nowrap;
  cursor: pointer;
}
.notatio-reset:hover { color: var(--vp-c-brand-1, #3451b2); }
/* Inside a transcript, an edit sits pending until Enter/blur commits it -- dim the
   now-stale Out (reusing notatio-out's own [busy] dimming) and hint that it's waiting. */
notatio-cell[pending] .notatio-row:last-of-type notatio-out .notatio-render { opacity: 0.5; }
.notatio-uncommitted-hint {
  flex: 0 0 auto;
  margin-left: 0.5rem;
  color: var(--vp-c-text-3, #aaa);
  font-size: 0.72rem;
  white-space: nowrap;
}
/* What the text in a cell's editor fails to parse as, while it is being typed -- gone on
   the next keystroke that fixes it, and on commit (where the Out takes over). */
.notatio-cell-hint {
  flex: 0 1 auto;
  min-width: 0;
  margin-left: 0.5rem;
  color: var(--vp-c-warning-1, #b7791f);
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.72rem;
  overflow-wrap: anywhere;
}
/* slot="aside" children (badges, alternatives), relocated here in light DOM;
   hidden while the cell is dirty, since they describe the original value. Wraps,
   so a panel like ExampleAlternatives' can drop to a full-width row below. */
.notatio-aside { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; min-width: 0; max-width: 100%; }
.notatio-aside[hidden] { display: none; }
/* The editor takes what the label and reset leave, never more. */
.notatio-row > .notatio-render { flex: 1 1 auto; min-width: 0; }

/* <notatio-notebook>: a variable-centric (desmos-like) session. Ordinals are
   incidental handles on the left; each cell's value/binding shows below it. */
notatio-notebook { display: block; }
/* Reactive handles are a pure display index: a CSS counter over the cells in DOM
   order, so a reorder renumbers them with no JS (they reference nothing). */
.notatio-notebook { counter-reset: nb-cell; }
.notatio-notebook .nb-cell { counter-increment: nb-cell; }
.notatio-notebook .nb-ordinal::before { content: counter(nb-cell); }
.notatio-notebook .nb-cell {
  margin: 0.15rem 0;
  padding: 0.35rem 0.5rem;
  border-left: 2px solid transparent;
  border-radius: 4px;
}
.notatio-notebook .nb-cell:hover { background: var(--vp-c-bg-soft, #f6f6f7); }
.notatio-notebook .nb-cell:hover { border-left-color: var(--vp-c-divider, #e2e2e2); }
/* Each row is the ordinal gutter, the unified cell (its own In/Out stacked), and a
   remove button -- the cell owns everything past the gutter now. */
.notatio-notebook .nb-cell { display: flex; align-items: flex-start; gap: 0.6rem; }
.notatio-notebook .nb-cell notatio-cell { flex: 1 1 auto; min-width: 0; }
.nb-ordinal {
  flex: 0 0 auto;
  min-width: 1.4rem;
  margin-top: 0.3rem;
  text-align: right;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.72rem;
  color: var(--vp-c-text-3, #aaa);
  user-select: none;
  cursor: default;
}
/* Reactive drag-to-reorder: the ordinal is the grab handle; the drop target
   shows an inset line at its top edge (the dragged cell inserts before it). */
.nb-handle { cursor: grab; }
.nb-handle:active { cursor: grabbing; }
.nb-cell.nb-dragging { opacity: 0.4; }
.nb-cell.nb-drop-before { box-shadow: inset 0 2px 0 0 var(--vp-c-brand-1, #b3355a); }
.nb-remove {
  flex: 0 0 auto;
  margin-top: 0.3rem;
  padding: 0 0.35rem;
  border: 0;
  background: none;
  color: var(--vp-c-text-3, #aaa);
  font-size: 0.8rem;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s;
}
.notatio-notebook .nb-cell:hover .nb-remove { opacity: 1; }
.nb-remove:hover { color: var(--vp-c-danger-1, #c0392b); }
/* Reset (once the reader's cells differ from the seed) and Export, above the cells. */
.notatio-notebook { position: relative; }
.nb-actions {
  position: absolute;
  top: -1.6rem;
  right: 0;
  display: flex;
  gap: 0.4rem;
  align-items: flex-start;
  z-index: 1;
}
.nb-reset, .nb-export {
  padding: 0.1rem 0.5rem;
  border: 1px solid var(--vp-c-divider, #e2e2e2);
  border-radius: 4px;
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-2, #666);
  font-size: 0.75rem;
  cursor: pointer;
}
.nb-export:hover,
.nb-reset:hover { color: var(--vp-c-text-1, #222); border-color: var(--vp-c-text-3, #aaa); }
/* <notatio-code>: a small source box with a language tag. */
notatio-code { display: inline-block; vertical-align: middle; max-width: 100%; }
.notatio-code {
  position: relative;
  display: inline-block;
  max-width: 100%;
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 6px;
  background: var(--notatio-bg, var(--vp-c-bg-soft, #f6f6f7));
}
.notatio-code pre {
  margin: 0;
  /* Right padding reserves room for the absolutely-positioned language tag. */
  padding: 0.35rem 3.2rem 0.35rem 0.55rem;
  /* A whole shader is a few hundred lines; scroll it rather than take the page. */
  max-height: 24rem;
  overflow: auto;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.85rem;
  line-height: 1.4;
}
.notatio-code:not([data-lang]) pre,
.notatio-code[data-lang=""] pre { padding-right: 0.55rem; }
/* Syntax highlighting tokens (highlight.ts) -- theme-neutral, readable on the
   soft code background in both light and dark. */
.notatio-code .tok-fn { color: var(--notatio-accent, var(--vp-c-brand-1, #6b5bff)); }
.notatio-code .tok-num { color: #b5852a; }
.notatio-code .tok-str { color: #2f8a3e; }
.notatio-code .tok-op { color: var(--vp-c-text-2, #666); }
.notatio-code .tok-punct { color: var(--vp-c-text-3, #999); }
.notatio-code textarea {
  display: block;
  width: 100%;
  min-width: 16rem;
  box-sizing: border-box;
  padding: 0.35rem 0.55rem;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--notatio-fg, var(--vp-c-text-1, inherit));
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.85rem;
  line-height: 1.4;
  resize: vertical;
}
.notatio-code textarea:focus { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: -1px; }
.notatio-code-lang {
  position: absolute;
  top: 0;
  right: 0;
  padding: 0.05rem 0.4rem;
  border-bottom-left-radius: 6px;
  /* Light mode: very translucent dark wash, dark text, lighter outline. */
  background: rgba(0, 0, 0, 0.03);
  color: var(--vp-c-text-1, #333);
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-top: 0;
  border-right: 0;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.65rem;
  text-transform: lowercase;
  user-select: none;
}
/* Dark mode: flip -- translucent light wash, light text, darker outline. */
:where(html.dark, [data-theme="dark"]) .notatio-code-lang {
  background: rgba(255, 255, 255, 0.05);
  color: var(--vp-c-text-1, #ddd);
  border-color: rgba(0, 0, 0, 0.3);
}
/* No language tag -> the pre needs no room reserved for it. */
.notatio-code.no-lang pre { padding-right: 0.55rem; }

/* TreeForm: an expression as a tree of heads, one disclosure per application. */
.notatio-tree {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.85rem;
  line-height: 1.5;
}
/* The tree takes the row's width so closed summaries clip instead of stretching the line. */
notatio-out[form="tree"] .notatio-render { display: block; flex: 1 1 0; min-width: 0; }
.notatio-tree-node { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.35rem; min-width: 0; }
.notatio-tree-node.is-leaf { padding-left: 1.1rem; }
.notatio-tree-toggle {
  width: 1.1rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--vp-c-text-3, #999);
  font: inherit;
  text-align: left;
  cursor: pointer;
  user-select: none;
}
.notatio-tree-toggle:hover { color: var(--vp-c-brand-1, #3451b2); }
.notatio-tree-head { font-weight: 600; color: var(--notatio-accent, var(--vp-c-brand-1, #6b5bff)); }
a.notatio-tree-head { text-decoration: underline dotted; text-underline-offset: 3px; }
/* Unfold (≝) steps a head into its definition; the origin badge on the result folds it back. */
.notatio-tree-unfold,
.notatio-tree-origin {
  padding: 0 0.3rem;
  border: 1px solid var(--vp-c-divider, #d4d4d8);
  border-radius: 4px;
  background: none;
  color: var(--vp-c-text-3, #999);
  font: inherit;
  font-size: 0.75em;
  line-height: 1.4;
  cursor: pointer;
  user-select: none;
}
.notatio-tree-unfold:hover,
.notatio-tree-origin:hover { color: var(--vp-c-brand-1, #3451b2); border-color: currentColor; }
.notatio-tree-origin { color: var(--vp-c-brand-1, #6b5bff); border-style: dashed; }
/* A head on the primitive frontier, tagged with why it does not reduce. */
.notatio-tree-primitive {
  padding: 0 0.35rem;
  border-radius: 999px;
  background: rgba(217, 147, 26, 0.14);
  color: #b7791f;
  font-size: 0.7em;
}
/* The closed node's arguments, as one line of InputForm that clips rather than wraps. */
.notatio-tree-summary {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vp-c-text-2, #666);
}
.notatio-tree-children {
  flex-basis: 100%;
  min-width: 0;
  max-width: 100%;
  margin-left: 0.45rem;
  padding-left: 0.65rem;
  border-left: 1px solid var(--vp-c-divider, #d4d4d8);
}
.notatio-tree-leaf.tok-num { color: #b5852a; }
.notatio-tree-leaf.tok-str { color: #2f8a3e; }
.notatio-tree-summary .tok-fn { color: var(--notatio-accent, var(--vp-c-brand-1, #6b5bff)); }
.notatio-tree-summary .tok-num { color: #b5852a; }
.notatio-tree-summary .tok-str { color: #2f8a3e; }
.notatio-tree-summary .tok-punct { color: var(--vp-c-text-3, #999); }

/* Pending: three dots before the first rendering; a re-evaluation dims the old one
   (after a beat, so a fast one doesn't flicker). */
.notatio-pending { display: inline-flex; gap: 0.25em; align-items: center; min-height: 1.2em; }
.notatio-pending span {
  width: 0.35em;
  height: 0.35em;
  border-radius: 50%;
  background: var(--vp-c-text-3, #999);
  animation: notatio-pending 1s ease-in-out infinite;
}
.notatio-pending span:nth-child(2) { animation-delay: 0.15s; }
.notatio-pending span:nth-child(3) { animation-delay: 0.3s; }
@keyframes notatio-pending {
  0%, 100% { opacity: 0.25; }
  50% { opacity: 1; }
}
notatio-out .notatio-render { transition: opacity 0.2s; }
notatio-out[busy] .notatio-render { opacity: 0.5; transition-delay: 0.15s; }
@media (prefers-reduced-motion: reduce) { .notatio-pending span { animation: none; opacity: 0.6; } }

/* A running Worker-evaluator cell can be interrupted -- shown beside the pending dots
   (notatio-out.ts's #content), never for a local (synchronous, uninterruptible) one. */
.notatio-stop {
  margin-left: 0.4em;
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 4px;
  padding: 0 0.3em;
  background: none;
  color: var(--vp-c-text-3, #999);
  font-size: 0.65em;
  line-height: 1.4;
  cursor: pointer;
}
.notatio-stop:hover { color: var(--vp-c-danger-1, #b7373d); border-color: currentColor; }

/* A module's evaluation session was hard-killed and restarted (a time-constraint
   deadline an evaluation never cooperated with) -- dynamic-module-box.ts's own
   #onSessionReset prepends this notice; nothing else in the module renders its own
   markup (it is a scope, not a control panel), so this is the one exception. */
.dynamic-module-box-worker-reset {
  margin-bottom: 0.5rem;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--vp-c-warning-1, #e0af68);
  border-radius: 6px;
  background: var(--vp-c-warning-soft, rgba(224, 175, 104, 0.14));
  color: var(--vp-c-text-1, inherit);
  font-size: 0.85rem;
}

/* In/Out row: the label dropdown trigger and the rendered value on one line. */
.notatio-line { display: flex; align-items: baseline; gap: 0.5rem; }
/* Plain, unselectable In/Out label on the left of the row. */
.notatio-io-label {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.75rem;
  color: var(--vp-c-text-3, #888);
  user-select: none;
}
/* The form selector floats to the right of the value. */
.notatio-menu { position: relative; margin-left: auto; }
/* The trigger shows the current form and reads as a plain clickable label. */
.notatio-menu-btn {
  display: inline-block;
  padding: 0;
  border: 0;
  background: none;
  color: var(--vp-c-text-3, #888);
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.72rem;
  cursor: pointer;
  user-select: none;
  list-style: none;
  text-decoration: underline dotted var(--vp-c-divider, #bbb);
  text-underline-offset: 3px;
  white-space: nowrap;
}
.notatio-menu-btn::after {
  content: "▾";
  margin-left: 0.2rem;
  font-size: 0.85em;
}
.notatio-menu-btn:hover,
.notatio-menu[open] .notatio-menu-btn {
  color: var(--vp-c-brand-1, #3451b2);
  text-decoration-color: currentColor;
}
.notatio-menu-btn::-webkit-details-marker { display: none; }
/* The label as the menu trigger: it stays put, and the list opens under it. */
.notatio-menu.is-on-label { margin-left: 0; }
.notatio-menu.is-on-label .notatio-menu-list { left: 0; right: auto; }
.notatio-label-btn { list-style: none; cursor: pointer; }
.notatio-label-btn::-webkit-details-marker { display: none; }
.notatio-label-btn:hover,
.notatio-menu[open] .notatio-label-btn { color: var(--vp-c-brand-1, #3451b2); }
.notatio-label-form { margin-left: 0.3rem; opacity: 0.8; }
.notatio-menu-list {
  position: absolute;
  right: 0;
  z-index: 10;
  margin-top: 0.15rem;
  min-width: 10rem;
  padding: 0.25rem;
  border: 1px solid var(--vp-c-divider, #d4d4d8);
  border-radius: 8px;
  background: var(--vp-c-bg, #fff);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
}
.notatio-menu-list button {
  display: block;
  width: 100%;
  padding: 0.25rem 0.5rem;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--vp-c-text-1, inherit);
  font-size: 0.8rem;
  text-align: left;
  cursor: pointer;
}
.notatio-menu-list button:hover { background: var(--vp-c-bg-soft, #f2f2f2); }
.notatio-menu-list button.is-current { color: var(--vp-c-brand-1, #3451b2); font-weight: 600; }
.notatio-menu-list hr { margin: 0.25rem 0; border: 0; border-top: 1px solid var(--vp-c-divider, #eee); }
/* Diagnostics sit on their own line under the row. */
.notatio-assert-fail, .notatio-assert-diag {
  display: block;
  margin: 0.3rem 0 0;
  padding: 0.15rem 0.5rem;
  border-radius: 4px;
  font-family: var(--notatio-mono, monospace);
  font-size: 0.8rem;
}
.notatio-assert-fail {
  background: var(--notatio-fail-bg, rgba(192, 57, 43, 0.12));
  color: var(--vp-c-danger-1, #c0392b);
}
.notatio-assert-diag {
  background: var(--notatio-diag-bg, rgba(217, 147, 26, 0.14));
  color: var(--notatio-diag, #b7791f);
}
/* A head's message about why it did not evaluate -- a warning, not a failure. */
.notatio-message {
  display: block;
  margin: 0.3rem 0 0;
  padding: 0.15rem 0.5rem;
  border-left: 3px solid var(--notatio-diag, #b7791f);
  font-size: 0.85rem;
  color: var(--vp-c-text-2, #555);
}
.notatio-message-name {
  font-family: var(--notatio-mono, monospace);
  font-size: 0.8rem;
  color: var(--notatio-diag, #b7791f);
}
.notatio-message-hint {
  color: var(--vp-c-text-3, #888);
}

/* Manipulate-style parameter controls under a plot (self-contained block). */
.notatio-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  margin: 0.35rem 0 0;
  max-width: 340px;
  line-height: 1.4;
}
.notatio-control { display: flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; }
.notatio-control-name {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-style: italic;
  color: var(--notatio-fg, var(--vp-c-text-2, #666));
  min-width: 1.2em;
}
.notatio-control input[type="range"] { flex: 1; min-width: 6rem; accent-color: var(--notatio-accent, var(--vp-c-brand-1, #d97706)); }
.notatio-play {
  flex: 0 0 auto;
  width: 1.4em;
  height: 1.4em;
  padding: 0;
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 50%;
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
  color: var(--notatio-accent, var(--vp-c-brand-1, #d97706));
  font-size: 0.6rem;
  line-height: 1;
  cursor: pointer;
}
.notatio-play:hover { border-color: var(--notatio-accent, var(--vp-c-brand-1, #d97706)); }
/* 3-D toolbar: a small spin (auto-rotate) toggle under the figure. */
.notatio-toolbar { margin: 0.3rem 0 0; }
/* An icon button: a glyph in a square, not a word in a lozenge. The label lives in
   aria-label, so the control stays legible to a screen reader without the text
   fighting the padding for space. */
.notatio-spin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.6rem;
  height: 1.6rem;
  padding: 0;
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 6px;
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
  color: var(--vp-c-text-2, #666);
  font-size: 0.85rem;
  line-height: 1;
  cursor: pointer;
  user-select: none;
}
.notatio-spin:hover { border-color: var(--notatio-accent, var(--vp-c-brand-1, #d97706)); }
.notatio-spin.is-on {
  color: var(--notatio-accent, var(--vp-c-brand-1, #d97706));
  border-color: var(--notatio-accent, var(--vp-c-brand-1, #d97706));
}
.notatio-control select {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.8rem;
  background: var(--notatio-bg, var(--vp-c-bg-soft, transparent));
  color: var(--notatio-fg, var(--vp-c-text-1, inherit));
  border: 1px solid var(--notatio-border, var(--vp-c-divider, #d4d4d8));
  border-radius: 4px;
}
.notatio-control-val {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  color: var(--vp-c-text-3, #888);
  min-width: 2.5em;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.notatio-control-fps {
  margin-left: auto;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.75rem;
  color: var(--vp-c-brand-1, #3451b2);
  font-variant-numeric: tabular-nums;
}

.notatio-complex-plot-bare {
  border: none;
  background: none;
}
.notatio-complex-plot-bare .notatio-complex-plot-stage {
  border-radius: 8px;
  overflow: hidden;
}
.notatio-complex-plot-note {
  position: absolute;
  right: 0.5rem;
  bottom: 0.4rem;
  margin: 0;
  color: #cbd5e1;
  font-size: 0.72rem;
  pointer-events: none;
}
.notatio-complex-plot-bare .notatio-complex-plot-foot {
  border-top: none;
  justify-content: flex-end;
  padding: 0.25rem 0 0;
}

/* The custom element itself, not just the div inside it. An unknown element is inline
   by default, and as a flex item it would then be sized by its contents -- which, with
   the inline-size containment below, are sized by *it*. That circle resolves to zero. */
/* A captioned figure in space (a curve). The plot box stays a block, or the figure collapses to whatever
   the SVG's intrinsic size happens to be -- about a fifth of the room it has. */
graphics-3d-box .graphics-3d-box-figure {
  margin: 0.75rem 0;
  text-align: center;
  line-height: normal;
}
graphics-3d-box .graphics-3d-box-figure .graphics-3d-box-view {
  display: block;
}
graphics-3d-box .graphics-3d-box-figure svg {
  width: 100%;
  height: auto;
  max-width: 30rem;
}
graphics-3d-box .graphics-3d-box-figure .graphics-3d-box-stage { width: 100%; max-width: 30rem; margin: 0 auto; }
graphics-3d-box .graphics-3d-box-figure .graphics-3d-box-stage svg { max-width: none; }
graphics-3d-box figcaption {
  font-size: 0.8rem;
  color: var(--vp-c-text-3, #999);
  padding-top: 0.2rem;
}

/* The shared-clock control: a play button, a scrubber and a readout on one line. */
notatio-clock {
  display: inline-block;
  line-height: normal;
}
.notatio-clock-box {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
}
.notatio-clock-play {
  min-width: 2.1em;
  padding: 0.15em 0.5em;
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 5px;
  background: var(--vp-c-bg-soft, #f6f6f6);
  color: inherit;
  font: inherit;
  line-height: 1.4;
  cursor: pointer;
}
.notatio-clock-scrub {
  width: 9rem;
  accent-color: var(--notatio-accent, #b8860b);
}
.notatio-clock-readout {
  color: var(--vp-c-text-3, #999);
  font-variant-numeric: tabular-nums;
  min-width: 3em;
}

notatio-worksheet {
  display: block;
  width: 100%;
  /* The worksheet, not the viewport, decides whether there is room for two columns:
     it is often laid out inside something much narrower than the window, and keying
     a media query off the viewport collapsed the screen column to nothing. */
  container-type: inline-size;
}

notatio-worksheet {
  display: block;
  margin: 1.25rem 0;
}
.ws-body {
  display: grid;
  gap: 1rem;
  align-items: start;
  grid-template-columns: minmax(0, 1fr);
}
@container (min-width: 46rem) {
  .notatio-worksheet[data-screen="side"] .ws-body,
  .notatio-worksheet[data-screen="auto"] .ws-body {
    grid-template-columns: minmax(16rem, 20rem) minmax(0, 1fr);
  }
}
.notatio-worksheet[data-screen="side"] .ws-body {
  grid-template-columns: minmax(16rem, 20rem) minmax(0, 1fr);
}
.notatio-worksheet[data-screen="below"] .ws-body {
  grid-template-columns: minmax(0, 1fr);
}

.ws-toolbar {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0 0 0.5rem;
}
.ws-toolbar button {
  border: 1px solid var(--vp-c-divider, #ddd);
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-2, #666);
  font-size: 0.75rem;
  line-height: 1.4;
  padding: 0.2rem 0.5rem;
  border-radius: 6px;
  cursor: pointer;
}
.ws-toolbar button:hover {
  color: var(--vp-c-brand-1, #3451b2);
}
.ws-toolbar-spacer {
  flex: 1;
}

.ws-cells {
  display: grid;
  gap: 0.3rem;
  align-content: start;
}
.ws-cell {
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 8px;
  padding: 0.3rem 0.45rem;
  background: var(--vp-c-bg-soft, #f6f6f7);
  /* A cell may hold something very wide -- a data URI is thousands of characters --
     and it must not drag the worksheet's width out with it. */
  min-width: 0;
  overflow: hidden;
}
.ws-dragging {
  opacity: 0.5;
}
.ws-drop-before {
  border-top-color: var(--vp-c-brand-1, #3451b2);
}
.ws-in {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
.ws-in notatio-in {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
}

/* The gutter is a fixed-size box so its contents can change without the row moving,
   and doubles as the drag handle -- the empty part of it is still grabbable. */
.ws-gutter {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 2.6rem;
  gap: 0.15rem;
  align-self: stretch;
  min-height: 1.6rem;
  cursor: grab;
}
.ws-gutter:active {
  cursor: grabbing;
}
.ws-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  padding: 0;
  border: none;
  background: none;
  border-radius: 4px;
  font-size: 0.8rem;
  line-height: 1;
}
.ws-toggle,
.ws-play {
  cursor: pointer;
  color: var(--vp-c-brand-1, #3451b2);
}
.ws-toggle:hover,
.ws-play:hover {
  background: var(--vp-c-default-soft, rgba(100, 100, 100, 0.12));
}
.ws-off {
  color: var(--vp-c-text-3, #999);
}
.ws-playing {
  color: var(--vp-c-brand-1, #3451b2);
}
.ws-static {
  color: var(--vp-c-text-3, #bbb);
  cursor: inherit;
}

/* The ordinal a cell has by position. Fixed width so the mark beside it never shifts. */
.ws-ordinal {
  min-width: 1.1em;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.65rem;
  color: var(--vp-c-text-3, #bbb);
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.ws-image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.ws-part {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.7rem;
  color: var(--vp-c-text-3, #999);
  min-width: 1.4em;
}
.ws-knob {
  padding: 0.15rem 0 0 2.85rem;
}
.ws-knob .ws-slider {
  padding-left: 0;
}
/* The endpoints, small and quiet: they are there to be argued with, not read. */
.ws-bounds {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding-top: 0.1rem;
}
.ws-bound {
  width: 3.4rem;
  padding: 0 0.2rem;
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.65rem;
  color: var(--vp-c-text-3, #999);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
}
.ws-bound:hover,
.ws-bound:focus {
  border-color: var(--vp-c-divider, #ddd);
  color: var(--vp-c-text-2, #666);
}
.ws-bound-sep,
.ws-bound-auto {
  font-size: 0.62rem;
  color: var(--vp-c-text-3, #bbb);
}
.ws-bound-auto {
  border: none;
  background: none;
  cursor: pointer;
  padding: 0 0.2rem;
}
.ws-bound-auto:hover {
  color: var(--vp-c-brand-1, #3451b2);
}

.ws-slider {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.15rem 0 0 1.85rem;
}
.ws-slider input[type="range"] {
  flex: 1;
  accent-color: var(--vp-c-brand-1, #3451b2);
}
.ws-slider-val {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.75rem;
  color: var(--vp-c-brand-1, #3451b2);
  font-variant-numeric: tabular-nums;
  min-width: 3em;
  text-align: right;
}

/* Results align right, so a column of them reads down the edge. */
.ws-out {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  overflow-x: auto;
  gap: 0.4rem;
  padding: 0.15rem 0 0 1.85rem;
  font-size: 0.9rem;
}
.ws-elided {
  color: var(--vp-c-text-3, #999);
  font-size: 0.8rem;
  font-style: italic;
}
.ws-bind {
  color: var(--vp-c-text-3, #888);
  font-family: var(--notatio-mono, ui-monospace, monospace);
  font-size: 0.8rem;
}
.ws-diag {
  padding: 0.15rem 0 0 1.85rem;
  font-size: 0.8rem;
}

/* One screen, not a pane each: layers occupy the same box and stack. The ground is the
   page's, not a dark field -- a domain colouring paints its own, and a curve drawn over
   a black screen is a curve nobody can see. */
/* The stage wraps the screen so the fold control can sit on its outer border: the
   bottom edge when the screen is below the cells, the right edge when beside them. */
.ws-stage {
  position: relative;
  min-width: 0;
}
/* A grip along the screen's lower edge. Kept clear of the fold tab in the middle. */
.ws-grip {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -3px;
  height: 7px;
  cursor: ns-resize;
  touch-action: none;
  z-index: 4;
}
.ws-grip:hover {
  background: linear-gradient(
    to bottom,
    transparent,
    var(--vp-c-divider, #ddd) 45%,
    var(--vp-c-divider, #ddd) 55%,
    transparent
  );
}

.ws-fold {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--vp-c-divider, #ddd);
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-3, #999);
  cursor: pointer;
  padding: 0;
  font-size: 0.65rem;
  line-height: 1;
  z-index: 5;
}
.ws-fold:hover {
  color: var(--vp-c-brand-1, #3451b2);
}
/* Below the cells: a tab centred on the bottom edge. */
.ws-stage[data-side="false"] .ws-fold {
  left: 50%;
  bottom: -1px;
  transform: translateX(-50%);
  width: 2.4rem;
  height: 0.95rem;
  border-radius: 0 0 6px 6px;
  border-top: none;
}
/* Beside the cells: the same tab on the right edge. */
.ws-stage[data-side="true"] .ws-fold {
  top: 50%;
  right: -1px;
  transform: translateY(-50%);
  width: 0.95rem;
  height: 2.4rem;
  border-radius: 0 6px 6px 0;
  border-left: none;
}
/* Folded away, the control is all that is left, so give it somewhere to sit. */
.ws-stage:has(.ws-screen[hidden]) {
  min-height: 0.95rem;
}
.ws-stage[data-side="true"]:has(.ws-screen[hidden]) {
  min-height: 2.4rem;
}

.ws-screen {
  position: relative;
  min-width: 0;
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 10px;
  overflow: hidden;
  background: var(--vp-c-bg, #fff);
}
.ws-layer {
  position: absolute;
  inset: 0;
}
.ws-layer > * {
  width: 100%;
  height: 100%;
}
.ws-layer .notatio-complex-plot,
.ws-layer .notatio-complex-plot-stage {
  margin: 0;
  height: 100%;
}
/* A layer is part of one picture, not a figure of its own: its own chrome would be
   repeated furniture over the top of the stack. */
.ws-layer .notatio-toolbar {
  display: none;
}
/* A layer stacked OVER another must not swallow the pointer events meant for it: a vector
   field drawn on top of a density plot is decoration, and the plot underneath owns the
   gesture. Only the layers above the first, though -- making every layer inert took the drag
   away from figures that are a lone layer, which is most of them. */
.ws-layer:not(:first-child) .notatio-plot-box,
.ws-layer:not(:first-child) .graphics-box-plot,
.ws-layer:not(:first-child) svg {
  pointer-events: none;
}

.notatio-complex-plot {
  margin: 0;
}

.notatio-complex-plot {
  margin: 1.25rem 0;
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 10px;
  overflow: hidden;
  background: var(--vp-c-bg-soft, #f6f6f7);
}
.notatio-complex-plot-stage {
  position: relative;
  background: #05080a;
}
.notatio-complex-plot-stage canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: grab;
}
.notatio-complex-plot-stage canvas:active {
  cursor: grabbing;
}
.notatio-complex-plot-status {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  padding: 2rem;
  text-align: center;
  color: #cbd5e1;
  font-size: 0.9rem;
}
.notatio-complex-plot-foot {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.5rem 0.9rem;
  font-size: 0.75rem;
  color: var(--vp-c-text-3, #888);
  border-top: 1px solid var(--vp-c-divider, #ddd);
}
.notatio-complex-plot-foot span:first-child {
  flex: 1;
  min-width: 0;
}
.notatio-complex-plot-foot button {
  border: 1px solid var(--vp-c-divider, #ddd);
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-2, #666);
  font-size: 0.75rem;
  padding: 0.25rem 0.6rem;
  border-radius: 7px;
  cursor: pointer;
}
.notatio-complex-plot-fps {
  font-family: var(--notatio-mono, ui-monospace, monospace);
  color: var(--vp-c-brand-1, #3451b2);
  font-variant-numeric: tabular-nums;
}

/* --- Figure frame: stage, caption and legend, each placed beside or over it --------- */
.notatio-frame {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
}
.notatio-frame-middle {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}
.notatio-frame-stage {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
}
.notatio-frame-left,
.notatio-frame-right {
  flex: 0 0 auto;
  max-width: 16rem;
  overflow: auto;
  padding: 0.6rem 0.8rem;
}
.notatio-frame-left { border-right: 1px solid var(--vp-c-divider, #ddd); }
.notatio-frame-right { border-left: 1px solid var(--vp-c-divider, #ddd); }
.notatio-frame-above,
.notatio-frame-below {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.5rem 0.8rem;
}
.notatio-frame-above { border-bottom: 1px solid var(--vp-c-divider, #ddd); }
.notatio-frame-below { border-top: 1px solid var(--vp-c-divider, #ddd); }
.notatio-frame-top-left,
.notatio-frame-top-right,
.notatio-frame-bottom-left,
.notatio-frame-bottom-right {
  position: absolute;
  max-width: min(24rem, calc(100% - 1.2rem));
  max-height: calc(100% - 1.2rem);
  overflow: auto;
  padding: 0.55rem 0.75rem;
  border-radius: 8px;
  background: color-mix(in srgb, var(--vp-c-bg, #fff) 88%, transparent);
  backdrop-filter: blur(4px);
  box-shadow: 0 2px 10px rgb(0 0 0 / 0.18);
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.notatio-frame-top-left { top: 0.6rem; left: 0.6rem; }
.notatio-frame-top-right { top: 0.6rem; right: 0.6rem; }
.notatio-frame-bottom-left { bottom: 0.6rem; left: 0.6rem; }
.notatio-frame-bottom-right { bottom: 0.6rem; right: 0.6rem; }
.notatio-frame-caption {
  margin: 0;
  color: var(--vp-c-text-1, #222);
  line-height: 1.5;
}
.notatio-frame-caption dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.15rem 0.7rem;
  margin: 0.35rem 0 0;
}
.notatio-frame-caption dt { color: var(--vp-c-text-3, #888); }
.notatio-frame-caption dd { margin: 0; overflow-wrap: anywhere; }
.notatio-caption-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.6rem;
}
.notatio-caption-head > span:last-child { display: inline-flex; gap: 0.3rem; }
.notatio-frame-toggle,
.notatio-caption-head button {
  border: 1px solid var(--vp-c-divider, #ddd);
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-2, #555);
  font: inherit;
  line-height: 1;
  padding: 0.15rem 0.4rem;
  border-radius: 6px;
  cursor: pointer;
}
/* A choice inside caption prose reads as a word, underlined to say it can change. */
.notatio-inline-choice {
  appearance: none;
  border: none;
  border-bottom: 1px dashed currentColor;
  background: transparent;
  color: var(--vp-c-brand-1, #3451b2);
  font: inherit;
  font-weight: 600;
  padding: 0 0.1rem;
  cursor: pointer;
}

/* --- Legends --------------------------------------------------------------------------- */
.graphics-box-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--vp-c-text-2, #555);
}
.graphics-box-legend.is-vertical {
  flex-direction: column;
  flex-wrap: nowrap;
}
.graphics-box-legend li {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
}
.graphics-box-legend li > i,
.graphics-box-swatch > i {
  display: inline-block;
  width: 1.1em;
  height: 1.1em;
  border-radius: 3px;
  box-sizing: border-box;
  flex: none;
}
.graphics-box-legend-gradient {
  display: grid !important;
  grid-template-columns: auto 8rem;
  grid-template-areas: "label bar" ". ticks";
  gap: 0.1rem 0.5rem;
}
.graphics-box-legend.is-vertical .graphics-box-legend-gradient {
  grid-template-columns: 1fr;
  grid-template-areas: "label" "bar" "ticks";
}
.graphics-box-legend-gradient .graphics-box-legend-label { grid-area: label; }
.graphics-box-legend-bar { grid-area: bar; height: 0.8em; border-radius: 3px; align-self: center; }
.graphics-box-legend-ticks {
  grid-area: ticks;
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.85em;
  color: var(--vp-c-text-3, #888);
  font-variant-numeric: tabular-nums;
}

/* --- Gradient control: a swatch, and a panel of presets ------------------------------ */
.notatio-gradient { position: relative; display: inline-block; }
.notatio-gradient-button {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}
.notatio-gradient i {
  display: inline-block;
  width: 3.2em;
  height: 0.9em;
  border-radius: 3px;
}
.notatio-gradient-panel {
  position: absolute;
  z-index: 20;
  top: calc(100% + 0.3rem);
  left: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 15rem;
  padding: 0.6rem;
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 8px;
  background: var(--vp-c-bg, #fff);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
}
.notatio-gradient-list {
  display: grid;
  gap: 0.2rem;
  max-height: 16rem;
  overflow: auto;
}
.notatio-gradient-list button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  text-align: left;
  border: 1px solid transparent !important;
}
.notatio-gradient-list button.is-selected { border-color: var(--vp-c-brand-1, #3451b2) !important; }
.notatio-gradient-list small { color: var(--vp-c-text-3, #888); }
.notatio-gradient-panel label { display: flex; align-items: center; gap: 0.4rem; }
.notatio-gradient-panel input[type="number"] { width: 5em; }

/* --- Focused plots: a ring marks the focus, which the wheel no longer depends on -------- */
.notatio-plot-box:focus,
.graphics-box-plot:focus,
.notatio-complex-plot-stage canvas:focus {
  outline: 2px solid color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 70%, transparent);
  outline-offset: -2px;
}

/* --- Palette picker: one menu for a plot's gradient and category colors ------------- */
.notatio-palette { position: relative; display: inline-block; }
.notatio-palette-button { display: inline-flex; align-items: center; gap: 0.45rem; }
.notatio-palette-swatch { display: inline-flex; align-items: center; gap: 0.2rem; }
.notatio-palette-bar { display: inline-block; width: 3.2em; height: 0.9em; border-radius: 3px; }
.notatio-palette-dot { display: inline-block; width: 0.75em; height: 0.75em; border-radius: 50%; }
.notatio-palette-panel {
  position: absolute;
  z-index: 25;
  top: calc(100% + 0.3rem);
  left: 0;
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  width: min(22rem, 90vw);
  max-height: min(34rem, 75vh);
  overflow: auto;
  padding: 0.7rem;
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 8px;
  background: var(--vp-c-bg, #fff);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
}
.notatio-palette-panel section { display: flex; flex-direction: column; gap: 0.35rem; }
.notatio-palette-panel h4 { margin: 0; font-size: 0.8rem; color: var(--vp-c-text-1, #222); }
.notatio-palette-panel h4 small { font-weight: 400; color: var(--vp-c-text-3, #888); }
.notatio-palette-list { display: grid; gap: 0.15rem; }
.notatio-palette-list button {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  text-align: left;
  border: 1px solid transparent !important;
}
.notatio-palette-panel .is-selected { border-color: var(--vp-c-brand-1, #3451b2) !important; }
.notatio-palette-gradients { display: grid; grid-template-columns: repeat(auto-fill, minmax(3.6rem, 1fr)); gap: 0.25rem; }
.notatio-palette-gradients button { padding: 0.2rem !important; border: 1px solid transparent !important; }
.notatio-palette-gradients i { display: block; height: 0.9em; border-radius: 3px; }
.notatio-palette-panel label { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
.notatio-palette-panel input[type="number"] { width: 5em; }

/* --- Figure: layers in one frame, each a canvas, blended with screen ------------------ */
/* A plot takes its container's width, in a flex row (a story's canvas) as in a block, and so
   does the output element a page's markup wraps it in. */
notatio-out:has(> graphics-box, > [data-head="Labeled"] > graphics-box) {
  flex: 1 1 100%;
  min-width: 0;
}
graphics-box {
  display: flex;
  flex-direction: column;
  flex: 1 1 100%;
  min-width: 0;
  width: 100%;
}
.graphics-box-figure {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  margin: 1.25rem 0;
  border: 1px solid var(--vp-c-divider, #ddd);
  border-radius: 10px;
  background: var(--vp-c-bg-soft, #f6f6f7);
  font-size: 0.85rem;
}
.graphics-box-layers {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.graphics-box-layers canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  outline: none;
}
/* Layers over the first add light: unknown (transparent) is the identity. */
.graphics-box-layers canvas + canvas { mix-blend-mode: screen; }
.graphics-box-status { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: #cbd5e1; }
/* What the layer says of the tile under the pointer, the selection or the whole: one strip under
   the plot, two lines tall so the page doesn't jump as it changes. */
.graphics-box-info {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.1rem 0.9rem;
  margin: 0.35rem 0 0;
  min-height: 2.8em;
  font-size: 0.8rem;
  line-height: 1.4;
  color: var(--vp-c-text-2, #555);
  font-variant-numeric: tabular-nums;
}
.graphics-box-info strong { color: var(--vp-c-text-1, inherit); font-weight: 600; }
.graphics-box-info-key { color: var(--vp-c-text-3, #888); }
.graphics-box-layers canvas:last-child { touch-action: none; cursor: grab; }
.graphics-box-layers canvas:last-child:active { cursor: grabbing; }
/* A fixed frame is fitted, not panned: the page scrolls over it. */
.graphics-box-layers.is-fixed canvas:last-child { touch-action: auto; cursor: pointer; }
/* A camera frame is orbited: the drag is the plot's. */
.graphics-box-layers.is-camera canvas:last-child { touch-action: none; cursor: grab; }
.graphics-box-layers canvas:last-child:focus {
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 70%, transparent);
}
.graphics-box-caption { margin: 0; line-height: 1.7; }
.graphics-box-legend .graphics-box-swatch { position: relative; display: inline-flex; cursor: pointer; }
.graphics-box-legend .graphics-box-swatch input[type="color"] {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
/* The legend stays out of the way: small, every rule one square swatch, a scheme's gradient across
   its square; a scheme's padding and reverse show on hover or focus. */
.graphics-box-legend { font-size: 0.8rem; gap: 0.2rem 0.8rem; }
.graphics-box-legend .graphics-box-swatch > i { width: 0.95em; height: 0.95em; }
.graphics-box-legend .graphics-box-swatch select { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.graphics-box-ends { display: inline-flex; gap: 0.1rem; opacity: 0; transition: opacity 0.15s; }
.graphics-box-scheme:hover .graphics-box-ends,
.graphics-box-scheme:focus-within .graphics-box-ends { opacity: 1; }
.notatio-die { border: none; background: transparent; padding: 0 0.15rem; color: var(--vp-c-brand-1, #3451b2); font: inherit; cursor: pointer; }
.notatio-settings { display: flex; gap: 0.3rem; margin-top: 0.35rem; }
.notatio-settings input {
  flex: 1;
  min-width: 0;
  font: 0.8rem var(--vp-font-family-mono, ui-monospace, monospace);
  padding: 0.2rem 0.4rem;
  border: 1px solid var(--vp-c-divider, #ccc);
  border-radius: 4px;
  background: var(--vp-c-bg-soft, transparent);
  color: inherit;
}
.notatio-settings button { border: none; background: transparent; color: var(--vp-c-brand-1, #3451b2); cursor: pointer; }
.graphics-box-indexed { display: flex; flex-wrap: wrap; gap: 0.15rem 0.5rem; }
.graphics-box-indexed span { display: inline-flex; align-items: center; gap: 0.25rem; }
.graphics-box-indexed i { display: inline-block; width: 0.9em; height: 0.9em; border-radius: 3px; }
.graphics-box-ends button,
.stepper-box button {
  border: none;
  background: transparent;
  color: var(--vp-c-brand-1, #3451b2);
  font: inherit;
  padding: 0 0.15rem;
  cursor: pointer;
}

/* --- Stepper: an integer in a sentence, stepped in place ------------------------------- */
.stepper-box {
  display: inline-flex;
  align-items: baseline;
  gap: 0.05rem;
  border-bottom: 1px dashed var(--vp-c-brand-1, #3451b2);
  outline: none;
}
.stepper-box:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 40%, transparent); border-radius: 3px; }
.stepper-box-value { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--vp-c-brand-1, #3451b2); }

/* --- Element picker: a size, a rank, and the element they name ------------------------- */
.element-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.25rem; margin: 0.75rem 0; }
.element-picker label { display: inline-flex; align-items: center; gap: 0.4rem; }
.element-picker .slider-box-track { width: 12rem; max-width: 100%; }
.element-picker-count { color: var(--vp-c-text-2, #666); font-size: 0.9em; }
.element-picker-glyph svg { vertical-align: middle; max-height: 3.5rem; }
.element-picker-value { overflow-wrap: anywhere; }

/* --- Reactive prose, after Tangle ------------------------------------------------
   The controls sit INSIDE a sentence, so everything here is inline and must not
   disturb the line: no padding that changes the leading, no border that reserves
   width, and the hover arrows are positioned out of flow so nothing reflows when
   they appear. */
/* A dynamic module wraps prose -- paragraphs, figures, whole sections -- so it is a block. */
dynamic-module-box { display: block; }
dynamic-box { display: inline; }
dynamic-box[display] { display: block; text-align: center; margin: 1.1rem 0; }
/* A readout that stands alone (a Manipulate's slotted value, a display equation) is a block that
   can shrink below its typeset content and scrolls in its own box: KaTeX never wraps, so an
   inline readout too wide for the column would widen the page at phone width. In prose it stays
   inline and wraps between its neighbors. */
notatio-manipulate { min-width: 0; max-width: 100%; }
notatio-manipulate > dynamic-box,
dynamic-box[display] { min-width: 0; max-width: 100%; overflow-x: auto; overflow-y: hidden; }
notatio-manipulate > dynamic-box:not([display]) { display: block; }
knob-box, toggler-box { display: inline; }

.knob-box-grip,
.toggler-box-grip {
  position: relative;
  display: inline-block;
  border: 0;
  padding: 0;
  font: inherit;
  color: var(--vp-c-brand-1, #3451b2);
  background: none;
  border-bottom: 1px dashed currentColor;
  /* A drag that selects the sentence instead of moving the value is the one failure
     mode readers never recover from. */
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
  /* Digits of equal width, so a value being dragged does not jitter the sentence. */
  font-variant-numeric: tabular-nums;
}
.knob-box-grip { cursor: ew-resize; }
knob-box[axis="y"] .knob-box-grip,
knob-box[axis="y"].knob-box-grip { cursor: ns-resize; }
/* The gear shows in the rule under the value: heavier in coarse, hairline in fine. */
.knob-box-grip[data-gear="coarse"][data-dragging] { border-bottom-width: 3px; margin-bottom: -2px; }
.knob-box-grip[data-gear="fine"][data-dragging] { border-bottom-style: dotted; }

/* A knob wrapping its own content: the content IS the grip, so none of the text
   affordances apply — a dashed rule under a glyph reads as part of the drawing. It
   gets a ring instead, and only on hover, so the figure is unmarked at rest. */
/* Class-scoped so it ties with the text-grip rules above and wins by order. */
.knob-box-grip[data-slotted] {
  display: inline-block;
  border-bottom: 0 none;
  border-radius: 6px;
  padding: 2px;
  vertical-align: middle;
  /* Reserve the ring at rest so hovering does not nudge the line. */
  outline: 2px solid transparent;
  outline-offset: 0;
}
knob-box[data-slotted] { display: inline-block; }
.knob-box-grip[data-slotted]:hover,
.knob-box-grip[data-slotted][data-dragging] {
  background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 8%, transparent);
  outline-color: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 45%, transparent);
}
/* Two axes, so the cursor has to promise both. */
.knob-box-grip[data-complex] { cursor: move; }
/* A toggler has no axis to drag along, so it is a pointer and not a resize. */
.toggler-box-grip { cursor: pointer; border-bottom-style: dotted; }

.knob-box-grip:focus-visible,
.toggler-box-grip:focus-visible {
  outline: 2px solid var(--vp-c-brand-1, #3451b2);
  outline-offset: 2px;
  border-radius: 2px;
}

.knob-box-grip:hover,
.knob-box-grip[data-dragging],
.toggler-box-grip:hover {
  border-bottom-style: solid;
  background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 10%, transparent);
}

/* The drag affordance: the axis arrows, hung on the grip's OWN edges rather than
   flanking it. Outside the value they sat in the gaps between words, where a
   neighbouring word clipped them and a narrow gap hid them; on the edges, below the
   dashed rule (or above and below it, for a vertical axis), the space belongs to the
   grip. Out of flow either way, so the line never reflows -- and they hang off
   pseudo-elements, since the value's markup is MathLive's and not ours to annotate. */
.knob-box-grip::before,
.knob-box-grip::after {
  position: absolute;
  top: 100%;
  opacity: 0;
  transition: opacity 0.1s;
  font-size: 0.7em;
  line-height: 1;
  pointer-events: none;
}
.knob-box-grip::before { content: "\\25C2"; left: 0; }
.knob-box-grip::after { content: "\\25B8"; right: 0; }

/* A vertical knob points where it is dragged: above the value and below it. */
knob-box[axis="y"] .knob-box-grip::before,
knob-box[axis="y"].knob-box-grip::before {
  content: "\\25B4";
  top: auto;
  bottom: 100%;
  left: 50%;
  transform: translate(-50%, 55%);
}
knob-box[axis="y"] .knob-box-grip::after,
knob-box[axis="y"].knob-box-grip::after {
  content: "\\25BE";
  right: auto;
  left: 50%;
  transform: translate(-50%, -55%);
}

/* Two axes, so all four arrows, split between the two bottom corners. */
.knob-box-grip[data-complex]::before { content: "\\25C2\\25B4"; }
.knob-box-grip[data-complex]::after { content: "\\25BE\\25B8"; }

.knob-box-grip:hover::before,
.knob-box-grip:hover::after,
.knob-box-grip[data-dragging]::before,
.knob-box-grip[data-dragging]::after {
  opacity: 0.75;
}

/* While a knob is being dragged the pointer leaves the element, so the whole document
   has to stop selecting -- the grip's own user-select alone is not enough. */
body:has(.knob-box-grip[data-dragging]) {
  user-select: none;
  cursor: ew-resize;
}
body:has(knob-box[axis="y"] .knob-box-grip[data-dragging]),
body:has(knob-box[axis="y"].knob-box-grip[data-dragging]) { cursor: ns-resize; }
body:has(.knob-box-grip[data-complex][data-dragging]) { cursor: move; }

/* The gear ladder beside a dragged knob: the three increments stacked coarse over
   fine, the live one filled. Out of flow, past the hover arrow, and not a target. */
.knob-box-ladder {
  position: absolute;
  left: 100%;
  top: 50%;
  transform: translateY(-50%);
  margin-left: 1.1em;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 3px;
  border-radius: 5px;
  background: var(--vp-c-bg-elv, var(--vp-c-bg, #fff));
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
  pointer-events: none;
  font-size: 0.7em;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  z-index: 2;
}
knob-box[axis="y"] .knob-box-ladder {
  left: 50%;
  top: 100%;
  transform: translateX(-50%);
  margin: 0.4em 0 0;
  flex-direction: row-reverse;
}
.knob-box-ladder > span {
  padding: 0 0.4em;
  border-radius: 3px;
  text-align: center;
  color: var(--vp-c-text-2, #666);
  background: var(--vp-c-bg-soft, #f6f6f7);
}
.knob-box-ladder > span[data-live] {
  color: var(--vp-c-bg, #fff);
  background: var(--vp-c-brand-1, #3451b2);
  border-color: var(--vp-c-brand-1, #3451b2);
}

/* --- the controls: Wolfram's Control family as inline pieces ------------------------
   Every control is inline (a slider in a strip, a bar in a sentence) and shares the
   brand colour for what is set, the divider colour for what is not. */
slider-box, animator-box, slider-2d-box,
setter-bar-box, setter-box, radio-button-bar-box, radio-button-box, toggler-bar-box, popup-menu-box,
checkbox-box, interval-slider-box, color-setter-box, input-field-box {
  display: inline-block;
  vertical-align: middle;
}
list-picker-box { display: inline-block; vertical-align: top; }

.slider-box { display: inline-flex; align-items: center; gap: 0.4em; }
.slider-box-track {
  min-width: 8rem;
  accent-color: var(--vp-c-brand-1, #3451b2);
}
.slider-box[data-vertical] { flex-direction: column; }
.slider-box[data-vertical] .slider-box-track {
  min-width: 0;
  writing-mode: vertical-lr;
  direction: rtl;
  height: 8rem;
}
.control-readout {
  font-variant-numeric: tabular-nums;
  font-size: 0.85em;
  color: var(--vp-c-text-2, #666);
  min-width: 2.5em;
}

/* The pad of a Slider2D: a square with a dot, y up. */
.slider-2d-box { display: inline-flex; align-items: flex-end; gap: 0.5em; }
.slider-2d-box-pad {
  position: relative;
  display: inline-block;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 4px;
  background:
    linear-gradient(var(--vp-c-divider, #e2e2e3) 1px, transparent 1px) 0 0 / 100% 25%,
    linear-gradient(90deg, var(--vp-c-divider, #e2e2e3) 1px, transparent 1px) 0 0 / 25% 100%,
    var(--vp-c-bg-soft, #f6f6f7);
  cursor: crosshair;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.slider-2d-box-pad:focus-visible { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: 2px; }
.slider-2d-box-pad-dot,
.locator-box-dot {
  position: absolute;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  background: var(--vp-c-brand-1, #3451b2);
  box-shadow: 0 0 0 2px var(--vp-c-bg, #fff);
  pointer-events: none;
}
.slider-2d-box[data-dragging] .slider-2d-box-pad-dot { transform: scale(1.25); }

/* A locator lives on a plot, so the plot is its frame of reference (graphics-box[data-plot] is positioned). */
locator-box { display: contents; }
.locator-box-dot {
  pointer-events: auto;
  cursor: grab;
  touch-action: none;
  z-index: 1;
}
.locator-box-dot[data-dragging] { cursor: grabbing; transform: scale(1.25); }
.locator-box-dot:focus-visible { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: 2px; }

/* Bars: setter, radio, toggler -- a row of joined buttons. */
.control-bar {
  display: inline-flex;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 6px;
  overflow: hidden;
  vertical-align: middle;
}
.control-bar-option {
  font: inherit;
  font-size: 0.9em;
  padding: 0.15em 0.6em;
  border: 0;
  border-right: 1px solid var(--vp-c-divider, #e2e2e3);
  background: none;
  color: var(--vp-c-text-1, inherit);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
}
.control-bar-option:last-child { border-right: 0; }
.control-bar-option:hover { background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 8%, transparent); }
.control-bar-option[aria-pressed="true"],
.control-bar-option[aria-checked="true"] {
  background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 14%, transparent);
  color: var(--vp-c-brand-1, #3451b2);
}
.control-bar-option:focus-visible { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: -2px; }
.control-bar-radio {
  width: 0.7em;
  height: 0.7em;
  border-radius: 50%;
  border: 1px solid currentColor;
  box-sizing: border-box;
}
.control-bar-option[aria-checked="true"] .control-bar-radio {
  background: currentColor;
  box-shadow: inset 0 0 0 2px var(--vp-c-bg, #fff);
}

/* A popup menu: the current entry and a caret; the list is the shared choice menu. */
.popup-menu-box-btn {
  font: inherit;
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  padding: 0.15em 0.5em 0.15em 0.6em;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 6px;
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-1, inherit);
  cursor: pointer;
}
.popup-menu-box-btn:hover { border-color: var(--vp-c-brand-1, #3451b2); }
.popup-menu-box-btn:focus-visible { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: 2px; }
.popup-menu-box-caret::after { content: "\\25BE"; font-size: 0.8em; opacity: 0.7; }

/* A list picker: the entries in view, selected ones filled. */
.list-picker-box {
  display: inline-block;
  min-width: 8rem;
  overflow-y: auto;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 6px;
  background: var(--vp-c-bg, #fff);
  padding: 2px;
}
.list-picker-box:focus-visible { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: 1px; }
.list-picker-box-option {
  padding: 0.15em 0.6em;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.list-picker-box-option:hover { background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 8%, transparent); }
.list-picker-box-option[aria-selected="true"] {
  background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 14%, transparent);
  color: var(--vp-c-brand-1, #3451b2);
}
.list-picker-box:focus-visible .list-picker-box-option[data-active] {
  outline: 1px solid var(--vp-c-brand-1, #3451b2);
}

.checkbox-box { display: inline-flex; align-items: center; gap: 0.35em; cursor: pointer; }
.checkbox-box input { accent-color: var(--vp-c-brand-1, #3451b2); margin: 0; }

/* An interval slider: two native ranges on one track, thumbs only catching the pointer. */
.interval-slider-box { display: inline-flex; align-items: center; gap: 0.4em; }
.interval-slider-box-track {
  position: relative;
  display: inline-block;
  width: 10rem;
  height: 1.4em;
}
.interval-slider-box-fill {
  position: absolute;
  top: 50%;
  height: 4px;
  margin-top: -2px;
  background: var(--vp-c-brand-1, #3451b2);
  border-radius: 2px;
  pointer-events: none;
}
.interval-slider-box-thumb {
  position: absolute;
  inset: 0;
  width: 100%;
  margin: 0;
  background: none;
  pointer-events: none;
  accent-color: var(--vp-c-brand-1, #3451b2);
  -webkit-appearance: none;
  appearance: none;
}
.interval-slider-box-thumb[data-thumb="lo"] { z-index: 1; }
.interval-slider-box-thumb::-webkit-slider-runnable-track { height: 4px; background: var(--vp-c-divider, #e2e2e3); border-radius: 2px; }
.interval-slider-box-thumb[data-thumb="hi"]::-webkit-slider-runnable-track { background: transparent; }
.interval-slider-box-thumb::-moz-range-track { height: 4px; background: var(--vp-c-divider, #e2e2e3); border-radius: 2px; }
.interval-slider-box-thumb[data-thumb="hi"]::-moz-range-track { background: transparent; }
.interval-slider-box-thumb::-webkit-slider-thumb {
  -webkit-appearance: none;
  pointer-events: auto;
  width: 14px;
  height: 14px;
  margin-top: -5px;
  border-radius: 50%;
  background: var(--vp-c-brand-1, #3451b2);
  border: 2px solid var(--vp-c-bg, #fff);
  cursor: ew-resize;
}
.interval-slider-box-thumb::-moz-range-thumb {
  pointer-events: auto;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--vp-c-brand-1, #3451b2);
  border: 2px solid var(--vp-c-bg, #fff);
  cursor: ew-resize;
}
.interval-slider-box-thumb:focus-visible { outline: none; }
.interval-slider-box-thumb:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 35%, transparent); }

.color-setter-box {
  width: 2.2em;
  height: 1.6em;
  padding: 0;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 4px;
  background: none;
  cursor: pointer;
  vertical-align: middle;
}

.input-field-box {
  font: inherit;
  font-variant-numeric: tabular-nums;
  padding: 0.1em 0.4em;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 4px;
  background: var(--vp-c-bg, #fff);
  color: inherit;
}
.input-field-box:focus-visible { outline: 2px solid var(--vp-c-brand-1, #3451b2); outline-offset: 1px; }
.input-field-box[aria-invalid="true"] { border-color: #c0392b; }

/* A toggler with no entries is a switch: a pill with a knob at one end or the other. */
.toggler-box-grip[data-switch] {
  border-bottom: 0;
  padding: 0;
  vertical-align: middle;
}
.toggler-box-track {
  display: inline-block;
  width: 1.9em;
  height: 1.05em;
  border-radius: 1em;
  background: var(--vp-c-divider, #d0d0d3);
  position: relative;
  transition: background 0.15s;
  vertical-align: -0.2em;
}
.toggler-box-grip[data-on] .toggler-box-track { background: var(--vp-c-brand-1, #3451b2); }
.toggler-box-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: calc(1.05em - 4px);
  height: calc(1.05em - 4px);
  border-radius: 50%;
  background: var(--vp-c-bg, #fff);
  transition: left 0.15s;
}
.toggler-box-grip[data-on] .toggler-box-thumb { left: calc(100% - 1.05em + 2px); }

/* A generic symbol element: inline, and only the outermost draws -- through an
   out that is inline too, since it sits in a sentence. */
[data-notatio-generic] { display: inline; }
[data-notatio-generic] [data-notatio-generic] { display: contents; }
.notatio-generic-args { display: none; }
notatio-out.notatio-generic-out { display: inline; }
notatio-out.notatio-generic-out > * { display: inline; }

${BOX_LAYOUT_CSS}

/* A prose control panel: a paragraph like the ones around it, set off only by
   its knobs. */
.notatio-manip-prose { margin: 0 0 0.8em; }

/* The play/pause button beside a knob or toggler that asked for one: small, faint
   until hovered, and never part of the drag. */
.control-play {
  display: inline-block;
  border: 0;
  padding: 0 0.15em;
  margin-left: 0.15em;
  font: inherit;
  font-size: 0.7em;
  line-height: 1;
  vertical-align: 0.15em;
  color: var(--vp-c-brand-1, #3451b2);
  background: none;
  cursor: pointer;
  opacity: 0.55;
  user-select: none;
  -webkit-user-select: none;
}
.control-play:hover,
.control-play[aria-pressed="true"] { opacity: 1; }
.control-play:focus-visible {
  outline: 2px solid var(--vp-c-brand-1, #3451b2);
  outline-offset: 2px;
  border-radius: 2px;
}
/* A value in motion is marked the way a dragged one is. */
.knob-box-grip[data-playing],
.toggler-box-grip[data-playing] { border-bottom-style: solid; }

/* The field a knob turns into on Enter or a double tap: the same glyphs, editable. */
.knob-box-field {
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  padding: 0;
  margin: 0;
  outline: none;
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.knob-box-grip[data-editing] { cursor: text; border-bottom-style: solid; }

/* The options menu of a toggler or a choices knob. On the body, in the top layer when
   the browser has one, so nothing about the sentence changes when it opens. */
.control-choice-menu {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 4px;
  min-width: 6em;
  max-height: 60vh;
  overflow-y: auto;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 6px;
  background: var(--vp-c-bg-elv, var(--vp-c-bg, #fff));
  color: var(--vp-c-text-1, inherit);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
  font-size: 0.95em;
  z-index: 100;
}
.control-choice-menu:not([popover]) { display: block; }

/* The speed-and-cycle panel a held play button opens: two rows of radio buttons. */
.control-playback-menu {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 6px 8px;
  border: 1px solid var(--vp-c-divider, #e2e2e3);
  border-radius: 6px;
  background: var(--vp-c-bg-elv, var(--vp-c-bg, #fff));
  color: var(--vp-c-text-1, inherit);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
  font-size: 0.8em;
  z-index: 100;
}
.control-playback-menu:not([popover]) { display: block; }
.control-playback-row {
  display: flex;
  align-items: center;
  gap: 3px;
}
.control-playback-row + .control-playback-row { margin-top: 4px; }
.control-playback-label {
  width: 3.2em;
  color: var(--vp-c-text-2, #666);
  font-variant: small-caps;
}
.control-playback-choice {
  font: inherit;
  font-variant-numeric: tabular-nums;
  padding: 0.1em 0.5em;
  border: 1px solid transparent;
  border-radius: 4px;
  background: none;
  color: inherit;
  cursor: pointer;
}
.control-playback-choice:hover { background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 10%, transparent); }
.control-playback-choice[aria-checked="true"] {
  color: var(--vp-c-brand-1, #3451b2);
  border-color: var(--vp-c-brand-1, #3451b2);
  font-weight: 600;
}
.control-playback-choice:focus-visible {
  outline: 2px solid var(--vp-c-brand-1, #3451b2);
  outline-offset: 1px;
}
.control-choice-option {
  padding: 0.2em 0.7em;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.control-choice-option:hover,
.control-choice-option:focus-visible {
  outline: none;
  background: color-mix(in srgb, var(--vp-c-brand-1, #3451b2) 12%, transparent);
}
.control-choice-option[aria-selected="true"] {
  color: var(--vp-c-brand-1, #3451b2);
  font-weight: 600;
}
`;

export function ensureStyles(): void {
  ensureCopyHandler();
  if (injected || typeof document === "undefined") return;
  injected = true;
  const style = document.createElement("style");
  style.id = "notatio-elements";
  style.textContent = CSS;
  document.head.append(style);
}
