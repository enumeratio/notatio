# notatio

Two projects in one repository: enumeratio, a catalogue of mathematical objects, and notatio, how expressions are
written and shown, both built on compute-engine. This file holds the rules a change must follow; the
[wiki](https://github.com/enumeratio/notatio/wiki) holds the reasoning.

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

Design docs, the roadmap and contributor notes live on the [wiki](https://github.com/enumeratio/notatio/wiki), and
new design writing goes there (`design/` is gone from the repo). This file keeps each rule a change must follow short,
with a link where the wiki explains it. [Contributing](https://github.com/enumeratio/notatio/wiki/Contributing) is the
long form of this file; [CI-and-Deployment](https://github.com/enumeratio/notatio/wiki/CI-and-Deployment) covers the
workflows, [Lanes](https://github.com/enumeratio/notatio/wiki/Lanes) parallel work across sessions,
[Names](https://github.com/enumeratio/notatio/wiki/Names) the names, and
[Sites](https://github.com/enumeratio/notatio/wiki/Sites) what each site serves. When a rule here changes, change it
there too; when the wiki grows a rule an agent must follow, add its one line here.

User-facing docs ship with their package, as its `README.md` (the landing page) and `docs/**/*.md` (further pages,
`order` in front matter); the site serves them under `/docs/<package>/`, never copied into `web/`. Link another
package's docs by relative file path and the site absolutely (`https://notatio.app/…`).

## Names

- compute-engine computes: the engine and the mathematics. Epsil is its language and the only text syntax we read or
  write. Neither is ours.
- **enumeratio** is the catalogue: a permanent address and a record for every mathematical object, and the checking
  that keeps the records true (record format, manifest, oracle lanes, Plausible, census). It is also the GitHub account
  and the enumeratio.dev domain. A set of definitions compute-engine does not hold is an enumeratio library
  (`packages/symbols/`), written in Epsil and a candidate to move upstream.
- **notatio** is how an expression is written and shown: the presentation heads (boxes, graphics, controls, the `*Form`
  heads), the vdom and its markup, and the notebook, worksheet, CLI and REPL. It is also this repository's name and the
  npm scope of every package in it (`@notatio/*`). Never describe notatio as a syntax, a subset of Epsil, or the
  project; never describe enumeratio as "the mathematics" or "the symbol definitions".
- The verb says whose it is: "defined as" and "evaluates to" belong to compute-engine or a library; "recorded",
  "catalogued" and "checked against" to enumeratio; "written as", "typed" and "prints as" to notatio. An attribute or
  cell holds an expression: MathJSON, written in Epsil.
- In the reference data an example's retypeable text form is keyed `epsil`; `notatio` keys its component
  serialization, the vdom as markup. There are no Vue or React wrappers.
- On the web every box primitive is its own kebab-case tag (`RowBox` -> `row-box`); `packages/frontend/src/box-tags.ts`
  is the one map, and `notatio-` stays for the notebook and app shell.
- Options are `Rule` (`Over -> R`); `KeyValuePair` stays the dictionary entry.

Long form: the wiki's [Names](https://github.com/enumeratio/notatio/wiki/Names) and
[Syntax-and-Formats](https://github.com/enumeratio/notatio/wiki/Syntax-and-Formats).

## Upstream candidates

- A head or fix compute-engine would plausibly take (Wolfram or mpmath has it, or it fixes or widens a native head) is
  written in `packages/ce-patches/` as a patch, not in a symbol package, even before anything is proposed. Its
  reference entries stay in `packages/reference/entries/` and never go upstream
  ([README](packages/ce-patches/README.md)).
- Asks go to compute-engine as `enumeratio`, an issue with its PR posted together, **each draft signed off before
  posting**. Checklist and writing a PR:
  [Contributing](https://github.com/enumeratio/notatio/wiki/Contributing#upstreaming-to-compute-engine).
- The compute-engine checkout beside this repo (`../compute-engine`) holds only commits for PRs we've sent that
  aren't merged yet.

## Reference entries

A head's record is a folder, `reference/<Head>/`, in the package that declares it. Format:
[Examples-as-Data](https://github.com/enumeratio/notatio/wiki/Examples-as-Data) and
[Contributing](https://github.com/enumeratio/notatio/wiki/Contributing#where-a-change-goes).

- Read and write records through `@notatio/entry/node`, never by hand-parsing; `node packages/reference/scripts/format-records.ts`
  tidies hand edits.
- A head's `options:` list is the whole list, not a sample; add an option when the lowering starts to read it.
- An example with `known` is held to it: never "fix" a failing known check by rewriting `expected`.
- After adding or changing an example (or a printer or transpiler), run
  `UPDATE_FORMS=1 node packages/frontend/scripts/collect-forms.ts`. Kernel answers come from `oracle-scan.ts --accept`.
- Everything reads records through `@notatio/reference/node`. Add a head by adding its folder.
- **Data derived from our own sources is built, never committed**: the package's `build` writes it (gitignored, listed
  in its `package.json` `"generated"`) and a test checks the built file against the records. After pulling or editing
  records, rerun `pnpm -r --filter '!web' run build` (or that package's `build`). Only output that needs a kernel, the
  network or hand curation is committed, by its own `collect-*`/`fetch-*` script.
- **A library's `build` calls manifest's bins** (`enumeratio-collect-notation`, `enumeratio-collect-declares`) and
  declares `@notatio/manifest` as a dependency: `tools/ci` reads declared edges, and a library that leaves the
  repository has only those.
- A library may be in the tree or installed; a name in the tree wins, and installed records are read-only.

## Git hygiene

- **Worktree-only.** Several sessions write here at once, so every task runs in its own worktree on its own branch; never edit the main checkout.
- **A large mechanical change lands as a codemod** (`tools/codemods/`); a branch that predates one ports by running it
  (`node tools/codemods/pending.ts` lists what to run). Never hand-resolve a codemod's conflicts
  ([Codemods](https://github.com/enumeratio/notatio/wiki/Contributing#codemods)).
- **Never commit conflict markers.** Before committing a merge, `git grep -nE '^(<{7}|>{7})' $(git rev-parse --show-toplevel)`
  must be empty.
- **No attribution in commits, PR descriptions or comments**: no `Co-Authored-By`, `Claude-Session` or other trailers,
  no "Generated with" line, no session link, no `---` footer. This overrides any default a tool or harness asks for;
  pass it on in any prompt for a subagent or spawned session.
- **Land through a PR; never push to `main` and never force it** (a direct push skips the required checks).
  GitHub's squash merge appends `Co-authored-by`, so merge with an explicit clean `--body`.
- **Fewer, bigger PRs.** CI is slow: fold follow-ups into the next PR.
- **Nothing public names the maintainer or their machines.** Before the first push of a branch, grep the staged files
  and `git log -p`; rewrite unpushed history if needed.
- **No npm publishing** until the maintainer says the package set is ready; consume packages locally.

## Testing

- **Examples are the snapshots.** A head's expected values are its reference examples; a test of what a head
  evaluates to asserts against them, not against a golden file. A case too many to show is a `role: test` example.
- **Golden JSON only for output that isn't a head's value** (CLI demos, rendered forms, visuals), regenerated behind an
  `UPDATE_*` flag. Never `toMatchSnapshot` in `packages/` (a guard test forbids it).
- **Cross-check the routes.** Where a fix can differ by route, the same inputs go through `evaluate()`, `.N()`, the
  parse route and the compiled code, and agree.
- **Patches in `packages/ce-patches/` test the way their upstream does**, snapshots included.
- **Combinatorics' interpreter cross-checks are a committed snapshot** (`verdicts.tsv`). After a change to a
  definition, a map, a family or a checker, run `pnpm --filter @notatio/combinatorics run collect-verdicts` and commit
  the file; the standard test fails on a stale row.
- **Long sweeps run nightly; the standard run stays fast.** A sampling or enumerating test takes a small budget by
  default and its full one under `DEEP_TESTS=1` (set by `nightly.yml`'s `deep-tests-*` jobs). Keep the important
  cases in the standard run as fixed examples. Don't just raise a timeout.
- **Never rewrite `expected`/`known` just to pass**; keep, correct or retire a pin deliberately.
- **Browser tests assert correct behavior** after a real look at the page. Never pin broken behavior; mark it
  `test.fail` with an issue ID.
- **compute-engine PR builders run targeted tests only**, with explicit file paths (never `--testPathPatterns`); one
  full suite per batch before posting.
- **Before saying "no Wolfram counterpart"**, check the Function Repository (`ResourceFunction`) and built-in analogs.
- **FindStat data is facts**: credit FindStat as the source.

## Code

- **Import down the hierarchy.** A package imports only what it extends (`enumeratio.extends` in its `package.json`)
  plus infra; manifest's `tests/hierarchy.test.ts` holds that.
- **Every route in the same change.** A fix to what a head evaluates to also fixes `.N()`, simplification and each
  compile target (JavaScript, GLSL). A fact that must hold on several routes lives in one helper they all call.
- **Numerics: decline rather than answer wrong.** A kernel that can't vouch for its digits leaves the expression
  unevaluated: not `NaN`, not a sentinel like `0`. Before sending one, check:
  - convergence needs several consecutive small, decreasing terms and a tail bound, not one small term;
  - every loop has a cap, and past it the kernel declines;
  - error targets are relative to the result, and a result is returned only with the digits asked for;
  - guard radii and accuracy claims are measured on a grid against an oracle (mpmath), and stated as measured;
  - a float operand gives a float result;
  - the type handler never claims `real` on a branch cut or at a pole;
  - past the double range a value is carried scaled or stays symbolic.

  This governs the heads we declare or re-declare. A head that is compute-engine's, with nothing of ours in the
  route, answers as compute-engine does, and its gaps go upstream.

- **A family's Epsil definition is its meaning; a hand-written TS kernel is only its optional `fast` path**, same
  order, answering while the fiber has at most `FAST_LIMIT` members (`tests/fast-kernels.test.ts`).
- **LaTeX we write uses Unicode where every consumer reads it** (`ω`, `≤`), from `UNICODE_TEX` in
  `packages/boxes/src/render/unicode-tex.ts`. Add a symbol only when KaTeX (strict), compute-engine and MathLive read
  it as the command.
- **Comments** state the current rule in the present tense, short and next to the code: cite the formula, or give the
  case that breaks without the code. A guard threshold is a named constant. No history, no bare references to a
  design section.

## CI and deployment

- **Gate** (`ci.yml`, every push and PR): `vp check`, the affected packages' tests and the site build. Required checks:
  `check + site build` and `tests`. `node tools/ci/dist-cache.ts build` is the build everywhere, CI and local.
- **Production** ships from Cloudflare Pages on merge to `main`. Every build also goes up as a preview; the PR's
  sticky `<!-- cf-preview -->` comment carries the URL, and review links go below its first two lines, which each
  push rewrites.
- **Advisory sweeps** (Plausible, oracle rescans, the nightly tarball check, contact sheets, `ce-main`) are never
  required checks; failures file rolling issues, and the `nightly-fixup` routine opens fix PRs and never merges.

Mechanics (cache, affected selection, nightly, workflows):
[CI-and-Deployment](https://github.com/enumeratio/notatio/wiki/CI-and-Deployment).

## Working here

- Lanes run on one workstation; build machines only build. Process:
  [Lanes](https://github.com/enumeratio/notatio/wiki/Lanes). Lane PRs land by squash auto-merge, armed by the lane
  coordinator once CI is green.
- `preview_start` runs in the project root, not the worktree: start vitepress from the worktree yourself, then kill it
  when done.
- Probe and sweep lanes commit their driver under `scripts/`. Before removing a probe worktree, copy any untracked
  scratch out.
- Visualizations go in the docs site, not in claude.ai artifacts.
- After landing user-visible work, add a REVIEW backlog item with a precise anchor link.
