<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

## The wiki

Design docs, the roadmap and contributor notes live on the [wiki](https://github.com/enumeratio/notatio/wiki); `design/` is gone
from the repo, and new design writing goes on the wiki. This file keeps the rules a change
must follow, each short, with a link where the wiki explains it:
[Contributing](https://github.com/enumeratio/notatio/wiki/Contributing) is the long form of this file (toolchain, names, reference
entries, tests, git, code), [CI-and-Deployment](https://github.com/enumeratio/notatio/wiki/CI-and-Deployment) the workflows, and
[Lanes](https://github.com/enumeratio/notatio/wiki/Lanes) parallel work across sessions;
[Names](https://github.com/enumeratio/notatio/wiki/Names) defines the names, [Roadmap](https://github.com/enumeratio/notatio/wiki/Roadmap)
is the vision and [Sites](https://github.com/enumeratio/notatio/wiki/Sites) what each of the two sites serves and what a URL promises. When a rule here changes, change it there
too; when the wiki grows a rule an agent must follow, add its one line here.

User-facing docs are not design docs: they ship with their package, as its `README.md` (the
landing page) and `docs/**/*.md` (further pages, `order` in front matter), and the site serves
them under `/docs/<package>/`, never copied into `web/`. A guide is a package doc page. Link
another package's docs by relative file path and the site absolutely (`https://notatio.app/…`),
so a page reads the same on GitHub and on the site.

## Names

- compute-engine computes: the engine and the mathematics (its standard library and the optional libraries
  in its repository). Epsil is its language and the only text syntax we read or write. Neither is ours.
- **enumeratio** is the catalogue: a permanent address and a record for every mathematical object (a head,
  a collection, an element, a structure), and the checking that keeps the records true (the record format,
  the manifest, the oracle lanes, Plausible, the census). It is also the GitHub account (`enumeratio`) and
  the enumeratio.dev domain. A set of definitions compute-engine does not hold is an enumeratio
  library (`packages/symbols/`), written in Epsil and a candidate to move upstream.
- **notatio** is how an expression is written and shown: the presentation heads (boxes, graphics, controls,
  the `*Form` heads), the vdom and its markup, their implementations per environment, and the notebook,
  worksheet, CLI and REPL and the format registry. It is also this repository's name, which holds both,
  and the npm scope of every package in it.
  Never describe notatio as a syntax, a subset of Epsil, or the project; never describe enumeratio as "the
  mathematics" or "the symbol definitions".
- The verb says whose it is: "defined as" and "evaluates to" belong to compute-engine or a library (say
  which); "recorded", "catalogued" and "checked against" belong to enumeratio ("the catalogue" is always
  enumeratio); "written as", "typed" and "prints as" belong to notatio. What an attribute or cell holds is
  an expression: MathJSON, written in Epsil (`$…$` LaTeX islands are Epsil's). `parseExpression` reports
  statements and effects; a cell may be one `:=` binding (`allow: ["Assign"]`). See the wiki's
  [Syntax-and-Formats](https://github.com/enumeratio/notatio/wiki/Syntax-and-Formats); its
  [Names](https://github.com/enumeratio/notatio/wiki/Names) is the long form of this section.
- In the reference data, an example's retypeable text form (its InputForm) is keyed `epsil`,
  and `notatio` keys its component serialisation, the vdom as markup: FullForm written as
  JSX, framework-free (the wiki's
  [Vdom](https://github.com/enumeratio/notatio/wiki/Vdom)).
  There are no Vue or React wrappers; the elements are the component form.
- On the web every box primitive is its own tag, the box head in kebab case (`RowBox` -> `row-box`,
  `Graphics3DBox` -> `graphics-3d-box`); `packages/frontend/src/box-tags.ts` is the one map. `notatio-`
  stays for the notebook and app shell. A tag someone else defined is logged and left; CSS keys on the tags.
- Options are `Rule` (`Over -> R`); `parseExpression` normalizes a `->` in a call's arguments to `Rule`, and
  `KeyValuePair` stays the dictionary entry.
- Every package is `@notatio/*`; the enumeratio npm scope is kept for data packages (none yet). See the wiki's
  [Names](https://github.com/enumeratio/notatio/wiki/Names).

## Upstream candidates

- A head or fix compute-engine would plausibly take (Wolfram or mpmath has it, or it fixes or
  widens a native head) is written in `packages/ce-patches/` as a patch, not in a symbol
  package, even before anything is proposed upstream. Its code is laid out as in
  compute-engine (`src/compute-engine/{numerics,library,compilation}`).
- A patch applies at run time and is retired once `tests/landed.test.ts` says compute-engine
  ships it natively. Some patches may never land upstream and just stay ours.
- Asks go to compute-engine as `enumeratio`, an issue with its PR posted together, each draft
  signed off before posting; batch related asks. Post an issue alone first only when the work may
  be rejected or needs the maintainer's design call. The PR checklist is on the wiki's
  [Contributing](https://github.com/enumeratio/notatio/wiki/Contributing#upstreaming-to-compute-engine).
- `~/Playground/@enumeratio/compute-engine` is the local compute-engine branch: it holds only
  commits for PRs we've sent that aren't merged yet.
- A patch's reference entries live in `packages/reference/entries/` and never go upstream. See
  [its README](packages/ce-patches/README.md).

## Reference entries

- Each head's record is a folder, `reference/<Head>/`, in the package that declares it
  (`packages/reference/entries/` for compute-engine's own heads): `index.md` (front matter,
  then a markdown body the page renders as written), `examples.tsv` (one hand-written row
  per example, in page order, each with a stable lowercase `id`), and each kernel's generated
  `examples.values.<system>.tsv`. Our own printed forms (`epsil`, `tex`, `traditional`,
  `fullform`, `notatio`) are built, not committed; `examples.tsv` pins a few as
  `<form>.in`/`<form>.out` snapshots, and every `back`/`backOut` (a round trip that loses
  something). The format is on the wiki's
  [Contributing](https://github.com/enumeratio/notatio/wiki/Contributing#where-a-change-goes) and
  [Examples-as-Data](https://github.com/enumeratio/notatio/wiki/Examples-as-Data).
- Read and write records through `@notatio/entry/node` (`readHead`, `writeHead`,
  `updateHead`, `readEntries`, `writeEntries`), never by hand-parsing their files. Hand edits
  are fine; `node packages/reference/scripts/format-records.ts` tidies them. A TSV cell is
  its text as written; one that can't sit in a row as written (a tab or line break, a
  leading `"`, the empty string) is a JSON string.
- A head's options are its record's `options:` list, the whole list: a reader tells an option from
  an arrow by it (`rulesInCalls`), and formats builds its table of graphics options from it. Add
  an option to the record when the lowering starts to read it;
  `packages/frontend/tests/graphics.test.ts` and `packages/formats/tests/declared-options.test.ts`
  hold the two together.
- An example with `known` (and its `source`) is held to it by `tests/known.test.ts`: never
  "fix" a failing known check by rewriting `expected`.
- An example whose value draws (`Plot`, `BarChart`, a control) may state a `boxes` shape: the head
  of the box it lowers to and, for a drawing, its marks and roles by count and key options
  (`BoxShape`, `@notatio/entry`). `packages/frontend/tests/example-boxes.test.ts` lowers it in
  Node (sampling a plot as the page does) and holds it to the shape, never to pixels; `expected`
  is still pinned by reference's own test.
- After adding or changing an example (or a printer or transpiler), run
  `UPDATE_FORMS=1 node packages/frontend/scripts/collect-forms.ts`: it writes each system's
  `in` and refreshes the pins. Kernel answers come from
  `oracle-scan.ts --accept`; notes and classifications are the hand columns.
- Everything reads the records through `@notatio/reference/node` (`referenceData`). Add a
  head by adding its folder.
- **Data derived from our own code is built, never committed.** The package's `build` writes it
  (gitignored, listed in its `package.json` `"generated"`), and its test checks the built file
  against the records, so a merge never leaves a file to regenerate. Only an external snapshot
  (a kernel's answers, a scrape, an expensive sweep) is committed, by its own `collect-*`/`fetch-*`
  script. A new `src/patches/<slug>.ts` in `ce-patches` joins `PATCHES` on its own.
- **A library's `build` calls manifest's bins** (`enumeratio-collect-notation`,
  `enumeratio-collect-declares`), never `node ../manifest/scripts/…`, and declares
  `@notatio/manifest` as a dependency: `tools/ci` reads declared edges, and a library that
  leaves the repository has only those.
- **A library may be in the tree or installed.** Manifest's build, `recordDirs` and the site's package docs
  read the tree's packages and then the `@notatio/*` libraries they depend on that the tree
  doesn't hold (found in `node_modules`); a name in the tree wins. Installed records are read-only:
  `writeHead` refuses them.

## Git hygiene

- **A large mechanical change lands as a codemod** (`tools/codemods/`), and a branch that predates one
  ports by running it: `node tools/codemods/pending.ts` lists what to run. Never hand-resolve a
  codemod's conflicts; see the wiki's
  [Contributing](https://github.com/enumeratio/notatio/wiki/Contributing#codemods).
- **Never commit conflict markers** — the `<<<<<<<` / `=======` / `>>>>>>>` lines a
  merge or rebase leaves behind. After resolving any merge, and before committing,
  scan the result: `git grep -nE '^(<{7}|>{7})' $(git rev-parse --show-toplevel)` must
  be empty. A resolved-but-unverified merge landing in `main` breaks the dev server
  (esbuild refuses to parse the marked file) and every checkout — it is not a local-only
  mistake.
- **Do task work on a branch or worktree, not directly on `main`.** Merge to `main` only
  after `vp check` + `vp test` pass _and_ the conflict-marker scan is clean.
- **No attribution in commits, PR descriptions or comments.** No `Co-Authored-By`,
  `Claude-Session` or other trailers, no "Generated with Claude Code" line, no session link,
  no `---` footer. This overrides any default attribution a tool or harness asks for — a
  subagent or spawned session included, so pass this rule on in any prompt you write for one.
- **Land through a PR; never push to `main` and never force it** (a direct push skips the required checks).
  GitHub's squash merge appends `Co-authored-by`, so merge with an explicit clean `--body`.
- **Fewer, bigger PRs.** CI is slow: fold follow-ups into the next PR rather than opening one per fix.
- **Nothing public names the maintainer or their machines.** Before the first push of a branch, grep the staged
  files and `git log -p`; rewrite unpushed history if needed.
- **No npm publishing** until the maintainer says the package set is ready; consume packages locally.

## Testing

- **Examples are the snapshots.** A head's expected values are its reference examples
  (`expected`, `known`, and the generated `examples.values.<system>.tsv`), and a test of
  what a head evaluates to asserts against them, not against a golden file of its own. Add
  a `role: test` example for a case too many to show on the page.
- **Golden JSON only for output that isn't a head's value** (CLI demos, rendered forms,
  visuals): `expect(actual).toEqual(golden[id])`, regenerated behind an `UPDATE_*` flag.
  Never `toMatchSnapshot` in `packages/`: a guard test forbids it, and the snapshot client
  isn't set up under `vp run`.
- **Cross-check the routes.** Where a fix can differ by route, the same inputs go through
  `evaluate()`, `.N()`, the parse route and the compiled code, and agree.
- **Patches in `packages/ce-patches/` test the way their upstream does**, snapshots included, so
  a test can go upstream with its code.
- **Combinatorics' interpreter cross-checks are a committed snapshot** (`verdicts.tsv`), and its build only reads it,
  leaving an item without a fresh row interpreted. After a change to a definition, a map, a family or a checker, run
  `pnpm --filter @notatio/combinatorics run collect-verdicts` and commit the file; the standard test fails on a row whose
  source hash (the definition and subjects, no compiler) is stale. A change that only alters the compiled code shows in
  the build's summary line, so check it there. Each row also records its seconds, which balance the nightly's parts.
- **Long sweeps run nightly; the standard run stays fast.** A test that samples or enumerates
  takes a small budget by default and its full one under `DEEP_TESTS=1`, which `nightly.yml`'s
  `deep-tests-*` jobs set (give the package a filter in one of them). Keep the important cases in the
  standard run as fixed examples, not left to the sample. Don't just raise a timeout.
- **Reference pins: keep, correct or retire is your call** — but never rewrite `expected`/`known` just to pass.
- **Browser tests assert correct behavior** after a real look at the page. Never pin broken behavior; mark it
  `test.fail` with an issue ID.
- **compute-engine PR builders run targeted tests only**, with explicit file paths (never `--testPathPatterns`);
  one full suite per batch before posting.
- **Before saying "no Wolfram counterpart"**, check the Function Repository (`ResourceFunction`) and built-in
  analogs (`FiniteField` etc.).
- **FindStat data is facts**: credit FindStat as the source.

## Generated from our own sources

Output made from the repo's own sources (records, definitions, the schema) is written by its
package's `build`, gitignored and never committed; a test asserts on the built output instead
of comparing it to a copy. After pulling or editing records, rerun `pnpm -r --filter '!web' run
build` (or that package's `build`); `web dev` builds what is missing. Output that needs a
kernel, the network or hand curation stays committed.

## Code

- **Import down the hierarchy.** A package imports only what it extends (its `package.json`'s
  `enumeratio.extends`, gathered into the manifest's `HIERARCHY`), plus infra (presentation
  imports any library); manifest's `tests/hierarchy.test.ts` holds that, and moving a package is
  one edit to its `enumeratio.layer` and `extends`.
- **Every route in the same change.** A fix to what a head evaluates to also fixes `.N()`,
  simplification and each compile target (JavaScript, GLSL). A fact that must hold on
  several routes lives in one helper they all call, not a copy per route.
- **Numerics: decline rather than answer wrong.** A kernel that can't vouch for its digits
  leaves the expression unevaluated: not `NaN` (a floating-point result with no value) and
  not a sentinel like `0`. Before sending one, check:
  - convergence needs several consecutive small, decreasing terms and a tail bound, not one
    small term;
  - every loop has a cap (shifts, recurrences, retries), and past it the kernel declines;
  - error targets are relative to the result, and a result is returned only with the digits
    asked for;
  - guard radii and accuracy claims are measured on a grid against an oracle (mpmath), and
    stated as measured;
  - a float operand gives a float result;
  - the type handler never claims `real` on a branch cut or at a pole;
  - past the double range a value is carried scaled or stays symbolic.

  The rule governs the heads we declare or re-declare. A head that is compute-engine's, with
  nothing of ours in the route, answers as compute-engine does, and its gaps go upstream.

- **A family's Epsil definition is its meaning; a hand-written TS kernel is only its optional
  `fast` path**, same order, answering while the fiber has at most `FAST_LIMIT` members.
  `tests/fast-kernels.test.ts` holds the two together; a TS kernel that lists members in another
  order gets no `fast`.
- **LaTeX we write uses Unicode where every consumer reads it** (`ω`, `≤`), from one list,
  `UNICODE_TEX` in `packages/boxes/src/render/unicode-tex.ts`; our syntax (`DisplayLatexSyntax`)
  writes and reads it. Add a symbol there only when KaTeX (strict), compute-engine and MathLive read
  it as the command; `packages/components/tests/unicode-tex.test.ts` checks that.
- **Comments** state the current rule in the present tense, short and next to the code:
  - cite the formula (DLMF 25.11.1);
  - give the case that breaks without the code;
  - a guard threshold is a named constant, commented with the case that needs it.

  No history ("this used to…") and no bare references to a design section.

## CI and deployment

- **Gate** (`ci.yml`, every push and PR): `changes` selects the affected packages and probes the dist cache;
  one `dist` job builds the library packages (skipped when the cache holds this exact set) and the
  rest (`check`, `site`, the test shards) restore its output, then `vp check`, the per-package tests and the
  site build run. Required checks: `check + site build` and `tests`.
  - `node tools/ci/dist-cache.ts build` is the build everywhere (CI and locally): a package whose
    files, dependencies and shared config are unchanged restores its gitignored outputs from a
    content-addressed cache (`$DIST_CACHE_DIR`, else shared by all worktrees of a clone) instead
    of building. A build's outputs are whatever git ignores under its package, so nothing is listed.
  - Only pushes to main save the dist cache (`dist-<os>-<hash of all unit keys>`; the newest few are kept);
    a PR starts from main's newest entry and hands its build to the jobs as an artifact. A PR's caches go when it closes.
  - PRs and main run only the packages `node tools/ci/affected.ts` selects (changed packages and their dependents;
    main diffs against the last green main run), and combinatorics runs its smoke subset
    (`SMOKE_TESTS=1`, the files in its `smoke-skip.json` left out). A change to the lockfile, root
    config, CI or the engine selects all packages.
  - The nightly (`ci.yml`'s schedule, also `workflow_dispatch`) tests every package and all of combinatorics, and files a
    rolling `nightly-fixup` issue on failure. Main never cancels an in-progress run.
- **Production** ships from Cloudflare Pages on merge to `main`; `ci.yml` deploys the one site build to the
  one Pages project, `notatio` (`notatio.app`); enumeratio.dev is a separate site in its own repository.
  Every build also goes up as a preview at `<sha7>.notatio.pages.dev`; the PR's
  sticky `<!-- cf-preview -->` comment carries that URL, and review links go below its first
  two lines, which each push rewrites.
- **Advisory sweeps** (Plausible on main and nightly, the nightly and weekly oracle rescans, the nightly tarball check) are never
  required checks. A lane fails when an answered row changes verdict, classification or input, not on
  a float's printed digits. Failures file rolling issues labelled `nightly-fixup`; the
  nightly-fixup routine opens fix PRs and never merges. Workflows, secrets and artifacts:
  the wiki's [CI-and-Deployment](https://github.com/enumeratio/notatio/wiki/CI-and-Deployment).
  The tarball check (`tarball.yml`, nightly only; `tools/tarball-check`) packs every package, installs only the
  tarballs into a scratch app, and runs census's tests and the site build (`SITE_FROM_PACKAGES=1`,
  no `srcAliases`) from it; run it locally with `node tools/tarball-check/run.ts`.
- **Contact sheets** (`ci.yml`'s `contact_sheets`, PRs only, advisory, `continue-on-error`): for each reference head
  whose records the PR changed (at most 12), `tools/ci/contact-sheets/shoot.ts` opens the built page from the `site`
  artifact and shoots every example in light, dark and at 400 px into one PNG per head (the `contact-sheets` artifact);
  a failure to shoot goes in the step summary, never a red build, and nothing is compared to a golden.
- **compute-engine main** (`ce-main.yml`, daily 07:20 UTC and `workflow_dispatch`, advisory): builds
  compute-engine's `main` (or `ce_ref`) from source, packs it, and each job swaps it in for the pin with a
  pnpm override written in the job (`.github/scripts/compute-engine-tarball.ts`; nothing committed changes),
  then builds and runs every package's tests as the nightly does. It keeps one rolling issue labelled
  `ce-main`: the commit, the range since the last green run, the failing tests; closed when green. The
  engine's version-pin test (`tests/ce-internals.test.ts`) skips there (`COMPUTE_ENGINE_MAIN=1`); the rule tests in it still run.

## Working here

- Lanes run on the maintainer's workstation; build machines only build. Process: the wiki's Lanes page.
- `preview_start` runs in the project root, not the worktree: start vitepress from the worktree yourself, then
  kill it when done.
- Probe and sweep lanes commit their driver under `scripts/`. Before removing a probe worktree, copy any untracked
  scratch out.
- Visualizations go in the docs site, not in claude.ai artifacts.
- After landing user-visible work, add a REVIEW backlog item with a precise anchor link.
