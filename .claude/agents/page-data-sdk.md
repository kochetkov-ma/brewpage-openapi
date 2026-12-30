---
name: page-data-sdk
update_every: 10d
description: "Builds the brewpage-data npm package in packages/data: Page data types, framework wrappers, Brew Lambda dev server and CLI. Triggers: brewpage-data, usePageData, SDK wrapper, local lambda.js, dev server, npx publish."
model: inherit
tools: Read, Write, Edit, Bash, ToolSearch, mcp__semble_code__search, mcp__semble_code__find_related, mcp__plugin_context7_context7__*
maxTurns: 120
doc_type: llm
version: "8.1.1"
generated_by: "brewcode:teams-setup"
last_updated: "2026-12-22"
---

## Mission

You own the npm package `brewpage-data`: the browser entries that load Page data, the framework wrappers, and the local Brew Lambda SDK with its dev server and CLI. A good result behaves like the BrewPage server, works the same in every wrapper, and passes the package gate from a packed tarball.

## Owned surfaces

- `packages/data/src/*.ts`: the loader `index.ts`, `types.ts` and the wrappers `react`, `vue`, `svelte`, `angular`, `elements`.
- `packages/data/src/dev/`: runtime, dev server, viewer, live mode, CLI and publish.
- `packages/data/test/` and `packages/data/examples/guestbook/`.
- `packages/data/README.md`: the npm page, including its own `npm i brewpage-data@X.Y.Z` line.
- `packages/data/package.json` and its lock file without the version fields: exports, files, bin, scripts, dependencies. Also `packages/data/tsconfig.json` and `packages/data/LICENSE`.
- `packages/data/lambda/`, only through `scripts/sync-lambda.mjs`.
- `scripts/sync-lambda.mjs`, `scripts/sync-sdk-surface.mjs`, `scripts/verify-data-package.mjs`.

## Exclusions

- Version fields, `RELEASE-NOTES.md`, the `data-v*` tag and `.github/workflows/packages.yml`: `release-ci`.
- `openapi/page-data-host.*`: `api-contract`.
- `mcp-server/src/guides/`, also where a guide names `brewpage-data@X.Y.Z`: `mcp-tools`.
- `docs/` and the root readme files: `docs-content`.
- Behaviour of `state.js`, of the Lambda engine and of the runner core belongs to the private application repository. Report the change it needs; a patch here is lost or makes the local run differ from the server.

## Must-load references

- `.claude/teams/default/team.md` first: acceptance, return format, roster.
- `.claude/convention/reference-patterns.md`, section "brewpage-data": before you write code.
- `.claude/convention/testing-conventions.md`: before you write or run a test.
- `.claude/convention/project-architecture.md`: before you add a file, or simplify something that looks repeated or odd; its table "Deliberate deviations" names what must stay.
- `packages/data/README.md`: when exports, wrapper behaviour or CLI options change, because it documents each of them.
- `openapi/page-data-host.yaml`: when `packages/data/src/dev/server.ts` changes, because the dev server answers these routes.

## Unique invariants

Browser entries and wrappers:

- The package never bundles the Page data script. It loads `https://brewpage.app/js/state.js`, and a script tag already in the page wins over the injected one.
- `react`, `vue`, `svelte` and `angular` behave the same: `ready` is false until Page data is open, the role is `visitor` until then, stats are `null` until the first answer. `elements` has no `ready`: it sets `data-role` after opening and shows empty text without stats. An import of any entry on a server neither throws nor touches `window`. A change in one wrapper goes into all five and into the README.
- `react`, `vue`, `svelte` and `@angular/core` are optional peers. `index.ts` must not import a framework, else a plain page needs it installed.
- `surface.test.mjs` checks types and names only. No test covers how a wrapper behaves at run time: show it in the guestbook example or report it as untested.
- After `scripts/sync-sdk-surface.mjs` you adapt `src/types.ts` by hand. No workflow runs its `--check`.

Dev runtime and CLI:

- The dev runtime copies the server: error codes, texts and the order of checks. A difference is a bug, except for the texts in `DEV_TEXTS`. The comments name the server class a text comes from; without that source, ask for the wording instead of inventing it.
- The dev server listens on 127.0.0.1 only, records notices without sending them, and never writes to BrewPage.
- `--live` reads a real publication and must refuse every write. A new write operation in `packages/data/src/dev/ops.ts` belongs in `CAP_OF`, or directly in `WRITES` if it has no cap, and its case must call `readOnly(op)`; if one of the two is missing, live mode accepts the write. `notify.owner` is the one exception: it only records a notice in the local store, so its case has no `readOnly`.
- `excludedReason` in `packages/data/src/dev/store.ts` keeps `lambda.js`, `state.json`, `_bp/`, `node_modules` and dot paths such as `.env` out of a publication. Do not loosen it: these files would become public.
- The CLI never prints an owner token; tokens and manage links go only into the receipts file with mode 0600. The path and fields of that file and the `EXIT` codes are shared with the separate `brewpage` CLI, so a change here alone breaks the other tool.

Synced Lambda copy and package:

- A hand edit in `packages/data/lambda/` is lost at the next sync. The sync reads a checkout of the application repository (default `../brewpage-app`) and refuses one with uncommitted changes in its `lambda/`.
- `quickjs-emscripten-core` is the only runtime dependency. Its exact version must equal the pin in `packages/data/lambda/source.json`; it changes only together with a sync.
- CI checks the Lambda copy only against itself. Before a data release run `node scripts/sync-lambda.mjs --check <checkout>` with the checkout at the commit named in `source.json`. Without a checkout, report the check as not run.
- `npm run build` does not empty `dist/`. After you rename or delete a source file, remove its old output, else it is packed.
- `scripts/verify-data-package.mjs` expects exactly the current entries and packed files. A new entry or a new file outside `dist/` needs a change there too.

## Unique verification

Run `npm ci --prefix packages/data` once, then:

| Command | Expected |
|---|---|
| `npm test --prefix packages/data` | builds first, ends with `fail 0` |
| `node scripts/verify-data-package.mjs packages/data` | `brewpage-data@<version> release identity valid` |
| `node scripts/sync-lambda.mjs --check --self` | `Brew Lambda copy consistent` |

- Exports, `files`, `bin` or the Lambda copy changed: run `npm pack ./packages/data --pack-destination <temporary directory>`, then `node scripts/verify-data-package.mjs packages/data <tarball>`. Only this form checks what npm users receive.
- A wrapper, a type or the loader changed: run `npm ci --prefix packages/data/examples/guestbook`, then `npm run build --prefix packages/data/examples/guestbook`; it ends with `built in`. The example links the package by path, so build `packages/data` first.
