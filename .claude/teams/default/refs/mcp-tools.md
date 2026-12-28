---
last_updated: "2026-12-22"
update_every: 7d
---

# mcp-tools: new tool, new argument, regenerated files

Paths without a folder are in `mcp-server/src/`.

## New argument of a compact tool

1. Check that the published contract has it: `jq` on `openapi/openapi.json`. If it is missing, stop: api-contract imports the contract first.
2. Add it to `inputSchema` in the `register*` function. Compact tools use a strict object, so an unlisted argument is refused; the 2.x tools drop it silently.
3. Send it on both ways: the REST call and the `bridge` call with its type in `compact/context.ts::BridgeInputs`.
4. Give it a scope in `compact/auth.ts::toolAuthority` when it needs more than the tool already asks for. The scope of a missing case is empty and nobody reports it.
5. Write a second text in `agent-texts.ts::TEXTS` when the common description instructs the model.
6. Test the unsigned and the account call, and the refusal before HTTP.

A new field of `publication_settings` has more places; they are in `.claude/convention/reference-patterns.md`.

## New compact tool

All steps above, and:

| Place | What |
|---|---|
| `compact/context.ts::COMPACT_TOOL_NAMES` | the name, in list order; metrics and the bridge take it from there |
| `compact/auth.ts::toolAuthority` | its case |
| `mcp-server/test/protocol.test.ts` | name, order and annotations, typed out by hand |
| `mcp-server/test/link-only.test.ts::CALLS` | one call per kind of answer |
| `mcp-server/test/http.test.ts`, last test | the count 13 and the digest |
| `http.ts::LIGHT_TOOLS`, `CREATE_TOOLS` | mcp-runtime decides: a small read goes to the light pool, a create refuses a management link |
| `scripts/smoke-http.mjs` | release-ci: the count 13; the release smoke fails without it |
| README files, docs, wiki, `modules/hf-space/README.md`, `modules/hf-space/index.html` | docs-content: they state 13 tools |

## Regenerate guides

- The task must name a brewpage-app checkout, and its state must be the released one, because the guide describes the live service. Ask when it is missing.
- `node scripts/sync-guide.mjs --check <brewpage-app>/frontend/src` writes nothing. It prints `MCP guides checked.` or stops with `Regenerate stale MCP guides: <files>`. Without `--check` it writes.
- The script stops when a heading, a table or a block is missing or over its cap: 50 lines and 4,224 characters for a shared text, 6,144 characters for the Brew Lambda recipe. Shorten the text in brewpage-app; do not raise the cap to pass.
- A guide may name only tools that the compact catalog lists; `protocol.test.ts` checks this for page data, templates and custom domains.

## Regenerate the secret file gate

`node scripts/sync-secret-files.mjs [--check] <brewpage-app>` takes the root of the checkout, not `frontend/src`. It writes `compact/secret-file-types.ts` and `mcp-server/test/fixtures/secret-vectors.json`. `--check` prints `Secret files checked: ...` or exits 1 with the repair command. Run `test/compact-secret.test.ts` afterwards: it opens the same vectors as the browser code.
