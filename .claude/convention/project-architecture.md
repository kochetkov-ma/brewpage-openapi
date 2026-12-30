---
doc_type: llm
version: "8.6.0"
content_version: "8.6.0"
generated_by: "brewcode:convention-setup"
last_updated: "2026-12-22"
code_read: "2026-12-22"
update_every: 7d
---
# Project architecture

## Where things live

| Surface | Path | Note |
|---|---|---|
| 13 listed tools | `mcp-server/src/compact/context.ts::COMPACT_TOOL_NAMES` | registered in the `register*` functions of `mcp-server/src/compact/`; a name without registration makes every `createServer` throw |
| 25 tools of 2.x | `mcp-server/src/tools.ts::createServer` | still callable, listed only with the `legacy` catalog, `publish_html` also with the selection of that name; new work goes to the compact tools |
| Names of 1.x | `mcp-server/src/compat.ts::RETIRED_TOOLS` | never listed, rewritten to the current call before the SDK sees it |
| Entries | `mcp-server/src/index.ts`, `mcp-server/src/http.ts` | anonymous stdio and hosted HTTP build the server with `createServer`, HTTP one per request; stdio with a stored account only relays to the hosted server through `mcp-server/src/native/remote.ts` |
| Account scopes of a call | `mcp-server/src/compact/auth.ts::toolAuthority` | a tool without a case gets no scope and no error |
| Rules for Claude and Meta | `mcp-server/src/agents.ts::linkOnlyPlan` | without an account their pages stay link-only; the one place that rewrites the call |
| Browser entries and Node code | `packages/data/src/dev/` | only this folder may use Node; the files beside it run in the page |
| Page data types | `packages/data/src/types.ts` | hand-written, compared with `packages/data/test/fixtures/sdk-surface.json` |
| Partner contract | `openapi/partner-engagement.yaml` | the one hand-written file in `openapi/`; must not appear in `openapi/openapi.json` or the docs site |

## Build, generated code, migrations

| What | Path | Trap |
|---|---|---|
| MCP guides | `scripts/sync-guide.mjs` | CI never runs its `--check`; `mcp-server/src/guides/reference.ts` is the one hand-written file of that folder |
| Secret file gate and vectors | `scripts/sync-secret-files.mjs` | writes `mcp-server/src/compact/secret-file-types.ts` and a test fixture; not checked in CI |
| SDK surface | `scripts/sync-sdk-surface.mjs` | writes only the fixture; `packages/data/src/types.ts` follows by hand |
| Brew Lambda core and engine | `scripts/sync-lambda.mjs` | owns `packages/data/lambda/`; CI checks the engine hashes and the version pin, so an edit in `runner/core` passes and the next sync drops it |
| MCP version | `scripts/verify-package-identity.mjs` | checks the manifests and the compose file, `.github/workflows/docs.yml` the pins in `docs/src/`; pins in `README.md`, `readme.ru.md`, `llms.txt`, `mcp.json`, `mcp-server/README.md`, `wiki/` and `modules/hf-space/` have no check |
| MCP release | `.github/workflows/release.yml` | tag `v*`; stops without a `## MCP <version>` section in `RELEASE-NOTES.md` |
| brewpage-data release | `.github/workflows/packages.yml` | tag `data-v*`, separate from the MCP version |

## Naming

| Kind | Example | Rule |
|---|---|---|
| Page data | `mcp-server/src/compact/context.ts::StateConfig` | `state` in code and API, "Page data" in every text people read |
| Publication kind | `mcp-server/src/compact/account-url.ts::PUBLICATION_SEGMENTS` | `site` and `file` as values, `sites` and `files` in paths; the argument is `kind` in compact tools, `type` in the 2.x ones |
| API viewer block | `docs/src/components/docs/ScalarApiReference.astro` | holds links to Redocly and Swagger UI, no Scalar |

## Deliberate deviations

| Path | Why it stays |
|---|---|
| `packages/data/src/react.ts::open` | repeated in every wrapper instead of `openPageData`: each built entry must hold the literal `brewpage.state` or `brewpage.storage`, `packages/data/test/surface.test.mjs` checks it |
| `mcp-server/src/tools.ts::requestAbort` | one `AsyncLocalStorage` per process: one per server would slow every later call |
| `mcp-server/src/compact/auth.ts::createStdioBridge` | refuses a Page data merge without a same-origin HTTPS MCP resource, by default present only on brewpage.app: GET then PATCH could drop a concurrent change |
| `mcp-server/src/compact/settings-domains.ts` | import cycle with `mcp-server/src/compact/secret.ts`: functions only, a value used at load time breaks the start |
| `packages/data/src/dev/runner.ts::childRunner` | a child process with `TZ=UTC`: a worker's own TZ does not change the engine's clock |
| `packages/data/tsconfig.json` | `types: []` keeps Node types out of the browser entries; a file in `packages/data/src/dev/` asks for them with a `reference types` line |
| `packages/data/lambda/.gitignore` | takes `engine/dist/` back in: the root ignores every `dist/`, this one is committed |
