---
doc_type: llm
version: "8.6.0"
content_version: "8.6.0"
generated_by: "brewcode:convention-setup"
last_updated: "2026-12-22"
code_read: "2026-12-22"
update_every: 7d
---
# Reference patterns

## MCP server

| Work | Copy from | Keep / trap |
|---|---|---|
| Refuse a call before HTTP | `mcp-server/src/compact/settings-domains.ts::resolveOwnerAddress` | return `{ refusal: { why, next, code } }`, answer with `context.refuse`; without `code` the log says `uncoded`, and `context.text(..., true)` is counted as bad input |
| Check whether a call failed | `mcp-server/src/compact/guidance.ts::notDoneOrFailed` | a miss or missing owner proof is a result with `done: false`, not `isError`; testing `isError` alone takes it for success |
| Answer with `structuredContent` | `mcp-server/src/compact/guidance.ts::said` | some hosts show the model only `structuredContent`: safety and next-step lines go into `guidance` too, without "above" or "below" and without private values |
| Write whose receipt can get lost | `mcp-server/src/compact/settings-domains.ts::disruptiveSetting` | rethrow `isClientAbort` first; a 5xx, a throw or an unproven receipt answers "did not confirm, read first", never "failed, retry" |
| New field of `publication_settings` | `mcp-server/src/compact/settings-domains.ts::ordinaryFields` | also `SETTINGS_ORDER`, `settingConfirmed`, `PublicationChanges` in `mcp-server/src/compact/context.ts` and `SETTINGS_FIELDS` in `mcp-server/src/compact/auth.ts`; missing in the last, a signed call asks no write scope |
| New sentence in an answer or refusal | `mcp-server/src/agent-sentences.ts::SENTENCES` | Claude and Meta get facts without instructions: a sentence that tells the model to act needs its fact form here |
| New tool or field description | `mcp-server/src/agent-texts.ts::TEXTS` | a field without an entry shows Claude and Meta the common text, which must then hold no instruction |
| Time limit inside one MCP call | `mcp-server/src/deadlines.ts::deadlines` | `end()` in `finally`; `AbortSignal.timeout` stays pending after the call, `mcp-server/test/http.test.ts` counts them |
| Download a URL the user sent | `mcp-server/src/http.ts::fetchSourceSafely` | single owner of the SSRF check, repeated on every redirect, and of the size and time caps |
| BrewPage request from a compact tool | `mcp-server/src/compact/context.ts::CompactContext` | only `api`, `raw` and `bridge`: they carry the cancel signal and refuse redirects; a handler never calls `fetch` itself |
| Site upload body | `mcp-server/src/tools.ts::siteForm` | `lambda` goes as a file part: a `FormData` text field turns line breaks into CRLF |
| Secret on disk | `mcp-server/src/native/credentials.ts::protectedWrite` | with `protectedRead` the single owner: 0600, owner check, no symlinks, atomic rename; the self-hosted token uses it too |
| New failure class | `mcp-server/src/metrics.ts::REASONS` | add it here and to `FailureReason` in `mcp-server/src/compact/context.ts`; tsc misses the gap and the metric counts it as `other` |

## brewpage-data

| Work | Copy from | Keep / trap |
|---|---|---|
| Refusal of the dev runtime | `packages/data/src/dev/project.ts::refusal` | a new code goes into `SDK_CODES` and `STATUS`, else it answers `error` with 500; the text goes into `packages/data/src/dev/texts.ts` with the server class it copies |
| Text or cap of a `bp.*` op | `packages/data/src/dev/texts.ts::OP_TEXTS` | read from the synced core tables, never typed again |
| API request of the CLI | `packages/data/src/dev/api.ts::send` | no redirects, `CliError` with an `EXIT` code; server text passes `clean` before the terminal |
| New framework entry | `packages/data/src/svelte.ts` | also `exports` in `packages/data/package.json`, `ENTRIES` in `packages/data/test/surface.test.mjs` and the entry count in `scripts/verify-data-package.mjs` |

## Scripts and docs site

| Work | Copy from | Keep / trap |
|---|---|---|
| Script that copies from the app checkout | `scripts/sync-secret-files.mjs` | takes the checkout as argument; `--check` writes nothing, exits 1 and names the command that repairs it |
| Script that reads YAML | `scripts/sync-openapi.mjs` | the root is no npm package: `js-yaml` comes from `docs/` through `createRequire`, so `npm ci --prefix docs` runs first |
| New docs page | `docs/src/utils/navigation.ts::navigation` | the page builds without an entry here but is missing in the sidebar |

## Do not copy

| Seen in | Why | Instead |
|---|---|---|
| `mcp-server/src/tools.ts::plainFetchSource` | old stdio download: no address check, no size cap | `mcp-server/src/http.ts::fetchSourceSafely` |
| `mcp-server/src/tools.ts::TYPE_SEGMENTS`, `mcp-server/src/compact/settings-domains.ts::SEGMENT` | private copies of the kind to path map | `mcp-server/src/compact/account-url.ts::PUBLICATION_SEGMENTS` |
