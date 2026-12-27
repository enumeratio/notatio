# Review mode

A sidebar on the docs dev server for working through the review backlog: what landed, where to
look, and a place to leave feedback that coordinator sessions pick up.

## The backlog

`<git common dir>/lanes/REVIEW.md` — in the main checkout that's `.git/lanes/REVIEW.md`. It lives
inside `.git` on purpose: untracked, and one file shared by every worktree. That also hides it
from editors and file trees; open it directly (`code .git/lanes/REVIEW.md`) or through the panel.
`REVIEW_FILE=<path>` points the dev server at another file.

Each item:

```text
### [ ] Title {#anchor}
- link: https://notatio.app/<page>#<target>
- pr: #123 · area · …
- check: what to look at, and what it should show
- note: optional

#### Feedback

Your notes go here.
```

`[ ]` open, `[x]` reviewed, `[!]` needs work. Coordinators add items at the top; the panel and
hand edits both patch items in place, so either is fine.

## Machine-checked claims

An item may carry `- expect: <Epsil> => <Epsil>` bullets: `node packages/reference/scripts/review-check.ts` evaluates both
sides in the reference engine and compares them (numbers to 1e-9 relative, `~>` for two ulps (4e-16), lists
elementwise, `=> unevaluated` for a decline). `--item <id>` runs one; `--suggest` mines candidates from
`check:` prose; `--tick` ticks items marked `- auto: true` whose expects all pass (values-only items, nothing
visual). `node packages/reference/scripts/review-add.ts <expects.tsv>` inserts bullets in bulk. `--export` writes every claim to the checked-in `packages/reference/review-claims.tsv`, which the
nightly workflow's `review claims` job runs with `--claims`; re-export after adding claims. A row's optional third column, `pending: <why>`, marks a claim the engine
does not meet yet (a known upstream gap): it still runs, a miss is reported but not failed, and a pass says to drop the mark. A claim a
reference example already holds belongs there, not here.

## Reviewing

1. `vp run review` (from any worktree) starts the docs dev server and opens `/review`. The panel opens on the
   last item you had selected, or the first open one. On any other page, the **☰ Review** button
   bottom-right opens it; it starts collapsed on every page load.
2. Pick an item (click, or `j` / `k`): the site navigates to its `link`, anchor included, and
   outlines the target. Links on `notatio.app` or a `<sha7>.notatio.pages.dev` preview
   open locally, so what you see is this checkout — an item whose PR hasn't merged 404s here;
   use its preview instead. Other hosts get an "Open in new tab" link.
3. Type in **Feedback**; it autosaves into the item's `#### Feedback` section.
4. Tick the checkbox for reviewed, or ⚑ for needs work (`1` open, `2` reviewed, `3` needs work
   when not typing). Filters and search narrow the list.
5. Something without an item: Alt+Cmd-click (Alt+Ctrl elsewhere) any element with an id — an
   example, a heading, a section — to open or create an ad-hoc item for it.

Edits go to localStorage first and flush to the file when the dev server answers, so a stopped
server doesn't lose them. Off localhost (a `VITE_REVIEW=1` build) there's no file: **Copy
feedback** puts every item with feedback on the clipboard in the same markdown shape.
Review mode is off until the URL has `?review`; then the sidebar is open (no toggle button) and stays
on for the tab across navigation. `×` or `?review=off` leaves it. Production and the Cloudflare previews are built without review mode, so `?review` does
nothing there; only `vitepress dev` or a `VITE_REVIEW=1` build has it.

## How feedback gets acted on

Coordinator sessions read the `#### Feedback` sections and `[!]` items, and fix or follow up in
PRs. There's no notification: to get something handled now, point a session at the item's
`#anchor`.
