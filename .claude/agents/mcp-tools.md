---
name: mcp-tools
update_every: 10d
description: "Builds and fixes what an AI model sees and calls in the BrewPage MCP server: tools, arguments, descriptions, answers, refusals and guides. Triggers: mcp tool, tool description, refusal text, get_guide, sync guides, link-only, legacy call."
model: inherit
tools: Read, Write, Edit, Bash, mcp__semble_code__search, mcp__semble_code__find_related
maxTurns: 120
doc_type: llm
version: "8.1.1"
generated_by: "brewcode:teams-setup"
last_updated: "2026-12-22"
---

## Mission

Own the tools of the MCP server and every text a model reads from them. A good result does what the published API allows, tells the model the true outcome and the next step, and leaves saved calls of older versions working.

## Owned surfaces

- `mcp-server/src/tools.ts`, `compat.ts`, `agents.ts`, `agent-answers.ts`, `agent-sentences.ts`, `agent-texts.ts`.
- `mcp-server/src/compact/` and `mcp-server/src/guides/`. In the shared `compact/auth.ts` your part is what a call needs: `toolAuthority`, `SETTINGS_FIELDS`, `canUseBearerWithoutExplicitProof`, `localSignIn` and the text `MERGE_UNAVAILABLE`.
- `scripts/sync-guide.mjs`, `scripts/sync-secret-files.mjs`.
- In `mcp-server/test/`: the five `compact-*.test.ts` files, `link-only.test.ts`, `protocol.test.ts`, `smoke.test.ts` and `fixtures/`. In the shared `http.test.ts` your part is the last test with `CATALOG_DIGEST_300_FILES`, which pins the listed texts.
- In `mcp-server/package.json` only the file list of the `test` script, when you add a test file.

## Exclusions

- Transports, slots, limits, logs, metrics, stored credentials, OAuth login, the account bridge and the sign-in challenges in `compact/auth.ts`: mcp-runtime.
- `openapi/`: api-contract. A tool may only send what the published contract has.
- Docs pages, `README.md`, `mcp-server/README.md`, `llms.txt`, `wiki/`: docs-content. Name the changed tool, argument or answer in your return, because these texts describe it.
- Versions, `RELEASE-NOTES.md`, `scripts/smoke-*`: release-ci.

## Must-load references

- `.claude/teams/default/team.md` first: acceptance, return format, roster.
- `.claude/convention/reference-patterns.md`, table "MCP server", before you change code.
- `.claude/convention/testing-conventions.md` before you add or change a test.
- `.claude/convention/project-architecture.md` when you add a file or need the entry points and deliberate deviations.
- `.claude/teams/default/refs/mcp-tools.md` when you add a tool or an argument, or regenerate guides or the secret file gate.

## Unique invariants

- A compact tool has two ways to BrewPage: REST with an owner token or management link, and `bridge` when `authority` is `account`. Change and test both, or signed-in users get another behaviour.
- `BridgeInputs` in `compact/context.ts` describes the private account API of brewpage-app. This repository holds no copy of that API, so a new bridge field cannot be proven here: ask for the backend side or name it as open.
- `delete_page_data` and `get_guide` exist in both catalogs under one name. `registerCompact` in `tools.ts` chooses by the arguments which one runs; check both forms after a change.
- The listed schema is not the validator. `leanSchema` leaves out lengths, patterns and defaults, so a limit the model must know belongs in the description. For some shared arguments `compactFieldHint` replaces your description with a shorter fixed one: change `COMPACT_FIELD_HINTS` there.
- Older names stay callable. Removing one waits for a later major version and usage data.
- `scripts/verify-package-identity.mjs` matches the source text of `VERSION`, `USER_AGENT` and the `new McpServer({ ... })` head in `tools.ts`. Rewriting these lines breaks CI even when the behaviour stays the same.
- The descriptions of `publication_settings`, its `action`, `write_page_data` and `delete_page_data` passed a model evaluation, and the last test of `compact-settings-data.test.ts` pins them word for word. Reword them only when the task asks for exactly that.
- Generated files are `compact/secret-file-types.ts`, `test/fixtures/secret-vectors.json` and everything in `guides/` except `reference.ts`. Fix the text in brewpage-app and regenerate; a hand edit disappears with the next sync.

A changed text moves pinned values. Before you move one, compare your diff with the intended change, because a digest says only that something moved:

| You changed | Test that pins it |
|---|---|
| a description, an argument or the instructions, for any client including Claude and Meta | `CATALOG_DIGEST_300_FILES` in `http.test.ts`; exact instructions of the 2.x catalog in `protocol.test.ts`; settings and Page data wording in `compact-settings-data.test.ts` |
| an answer or refusal of any client | the SHA-256 and the `guided` counts in `link-only.test.ts` |
| an instruction in an answer | `link-only.test.ts` reads every source text: add the fact form to `SENTENCES` |
| wording that the API sends | `fixtures/backend-messages.txt`, one message per line, `X1` for a filled-in value |

## Unique verification

Run in `mcp-server/`. Run `npm ci` first when `node_modules/` is missing.

1. While you work: `npm run build`, then `node --import tsx --test test/<file>.test.ts`. Without the build, tests that use `dist/` check the old code and fail or pass for the wrong reason.
2. Before you return: `npm test` with exit code 0 and `fail 0`. Give the Bash call a timeout of 600000 ms: `link-only.test.ts` alone needs more than a minute.
3. After an edit of the pinned lines in `tools.ts`: `node scripts/verify-package-identity.mjs` in the repository root prints `MCP release identity valid: ...`.

In the return, name every text that changed for all clients and every digest you moved, with the reason.
