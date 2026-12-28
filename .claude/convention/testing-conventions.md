---
doc_type: llm
version: "8.6.0"
content_version: "8.6.0"
generated_by: "brewcode:convention-setup"
last_updated: "2026-12-22"
code_read: "2026-12-22"
update_every: 7d
---
# Testing conventions

## Bases and helpers

| Need | Copy from | Trap |
|---|---|---|
| Form of every test in `mcp-server/test/` | `mcp-server/test/compact-settings-data.test.ts` | plain sentence as title, `// GIVEN`, `// WHEN`, `// THEN` comments in the body: 10 of 11 files; `mcp-server/test/compact-secret.test.ts` has them in the title |
| Form of every test in `packages/data/` | `packages/data/test/dev.test.mjs` | title `GIVEN ... WHEN ... THEN ...`: 58 of 58; variants are a row array and a `for` loop around `test` |
| New test file | `mcp-server/package.json` | the `test` script lists files by name, also in `packages/data/package.json`: a file not added there never runs, CI stays green |
| Run one test file | `mcp-server/test/protocol.test.ts` | 7 of 11 MCP files and all of `packages/data/test/` use `dist/`: run `npm run build` first, else the old code is tested |
| Compact tool in process, REST | `mcp-server/test/compact-settings-data.test.ts::fixture` | an unplanned request gets 500 `UNEXPECTED_REQUEST`; compare the whole `calls` list; helpers are per file, nothing is shared |
| Compact tool in process, signed account | `mcp-server/test/compact-lambda.test.ts::account` | the bridge stub records `[operation, args]` |
| Built stdio server | `mcp-server/test/smoke.test.ts::fixture` | starts the `legacy` catalog; compact needs `BREWPAGE_MCP_CATALOG`; pass `{ timeout }` to `test` |
| Built HTTP server | `mcp-server/test/http.test.ts::fixture` | wait with `until`, which wakes on backend and log events; no sleeps; pass `{ timeout }` |
| Answers for Claude, Meta and others | `mcp-server/test/link-only.test.ts::hosted` | add a new answer to `CALLS`, a new API message to `mcp-server/test/fixtures/backend-messages.txt` |
| Text changed for all clients | `mcp-server/test/link-only.test.ts::others` | a SHA-256 pins the answers of other clients: move it only for an intended change and name the change in the comment above |
| Tool added or annotated | `mcp-server/test/protocol.test.ts::COMPACT_TOOL_ANNOTATIONS` | compact names, order and hints are typed out here, not imported; the 2.x tools have theirs in `mcp-server/test/smoke.test.ts` |
| Description of settings or Page data writes | `mcp-server/test/compact-settings-data.test.ts` | the wording passed a model evaluation and is pinned word for word: do not polish it |
| Local Brew Lambda run | `packages/data/test/dev.test.mjs::open` | closes through `t.after`; `failure` turns a rejection into `{ code, message }` for one comparison |
| Endless loop that must end as `cpu` | `packages/data/test/dev.test.mjs::OUTCOME_ROWS` | raise `wallMs` in the row, else a loaded host ends it as `wall` |
| Dev server answers | `packages/data/test/server.test.mjs::norm` | replaces times and ids, so the whole answer is compared |
| CLI run | `packages/data/test/cli.test.mjs::stub` | local API only; set `BREWPAGE_URL` and `BREWPAGE_STATE_DIR`, else it reaches production and the user's receipts |

## Do not copy

| Seen in | Why | Instead |
|---|---|---|
| `packages/data/lambda/runner/core/test/` | synced from the app: the next sync deletes a test added here | `packages/data/test/` |
