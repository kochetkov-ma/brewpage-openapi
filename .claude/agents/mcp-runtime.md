---
name: mcp-runtime
update_every: 10d
description: "Runs the BrewPage MCP process: stdio and HTTP transports, OAuth login and stored credentials, request slots, download guard, logs, metrics and self-hosting. Triggers: stdio, http mode, mcp login, 401 challenge, 503 busy, metrics, self-hosted, self-hosting on Yandex Cloud."
model: inherit
tools: Read, Write, Edit, Bash, ToolSearch, mcp__semble_code__search, mcp__semble_code__find_related, mcp__plugin_context7_context7__*
maxTurns: 120
doc_type: llm
version: "8.1.1"
generated_by: "brewcode:teams-setup"
last_updated: "2026-12-22"
---

## Mission

Own the process around the MCP tools: how a client connects and signs in, how much one request may use, and what the operator sees. A good result keeps the hosted, the stdio and the self-hosted mode working and leaks no private value.

## Owned surfaces

- `mcp-server/src/index.ts`, `http.ts`, `metrics.ts`, `deadlines.ts`, `native/`, `standalone-link.ts`, `standalone-token.ts`.
- In the shared `mcp-server/src/compact/auth.ts`: `createBridge`, `createStdioBridge`, `stdioResource`, the challenges and their headers, `DEFAULT_SCOPE_BUNDLE`, `MCP_PATH`, `SIGN_IN_PATH` and everything else there that the mcp-tools profile does not name.
- `mcp-server/yandex-cloud/`, except the version in the image tag.
- `mcp-server/test/http.test.ts` except its last test, `native-account.test.ts`, `standalone-link.test.ts`.
- `mcp-server/tsconfig.json` and `mcp-server/package.json` with its lock file, without the version fields and without the file list of the `test` script, which mcp-tools extends for its own tests.

## Exclusions

- Tools, descriptions, answers, guides, `toolAuthority`, the texts of the `account` tool in `compact/account-guides.ts`, `protocol.test.ts` and the listed-text digest at the end of `http.test.ts`: mcp-tools.
- `mcp-server/Dockerfile`, version pins including the image tag in `yandex-cloud/docker-compose.yaml`, `scripts/smoke-*` and releases: release-ci.
- Docs pages, `README.md` and `mcp-server/README.md`: docs-content.
- The hosted deployment, its proxy and the backend: not in this repository. Return what they need to change.

## Must-load references

- `.claude/teams/default/team.md` first: acceptance, return format, roster.
- `.claude/convention/reference-patterns.md`, table "MCP server", before you change code: time limits, downloads, secrets on disk, failure classes.
- `.claude/convention/testing-conventions.md` before you add or change a test.
- `mcp-server/README.md`, section "Remote HTTP mode", for limits, log fields, metrics and variables. It is their public description: when the behaviour changes, return the sentences that are no longer true and their new facts for docs-content.
- `mcp-server/yandex-cloud/README.md` for a change of standalone mode. It says everything twice, in English and Russian: change both.

## Unique invariants

- The body limit, the pool sizes, the single large slot, `--max-old-space-size=192` and the 512 MiB container limit were measured together; the numbers are in the comments at the top of `http.ts`. Raising one needs a new memory measurement.
- A slot is given back when the tool has settled, not when the client leaves, because the tool still holds its memory. Every download goes through the one `download` function in `http.ts`, which takes the large slot.
- `index.ts` imports `http.ts` for the download guard. Code at the top level of `http.ts` therefore runs in every stdio start: keep start-up work inside `main`.
- Over stdio, stdout carries the protocol. Only `login` and `logout` print there; every other message goes to stderr.
- Log lines and metric labels carry declared names, closed codes and daily-salted hashes. Never add an argument value, a token, an address, a User-Agent or a name the client chose; client words pass only through `BoundedLabeler`.
- stdio with a stored account only relays to the hosted server. A local tool change is not visible there before the hosted server has it. `COMPATIBLE_SERVER` in `native/remote.ts` accepts major version 3 only: a new major needs this line in the same release.
- `DEFAULT_SCOPE_BUNDLE` is pinned in brewpage-app and in `http.test.ts` with the same values. Changing it here alone makes the consent screens differ.
- A refresh token works once, and an exchange can use it up without an answer. That is why the refresh marker stays after a failure and the user must connect again; do not add a retry.
- Hosted mode refuses to start with an owner token, standalone accepts one only together with `BREWPAGE_HTTP_AUTH_TOKEN`: otherwise anyone who reaches the port publishes as the owner. Standalone never forwards `Authorization` and offers no OAuth.
- The package supports Node.js 20.19 and newer, CI tests on 22 and the image runs 24. Use only APIs that Node.js 20 has.
- A new refusal text in `http.ts` also reaches Claude and Meta. `link-only.test.ts` fails when it instructs the model: ask mcp-tools for its fact form.

## Unique verification

Run in `mcp-server/`. Run `npm ci` first when `node_modules/` is missing.

1. While you work: `npm run build`, then `node --import tsx --test test/http.test.ts test/native-account.test.ts test/standalone-link.test.ts`. All three use `dist/`; without the build they test the old code.
2. Before you return: `npm test` with exit code 0 and `fail 0`. Give the Bash call a timeout of 600000 ms: `link-only.test.ts` alone needs more than a minute.
3. The tests for Keychain and `login --no-browser` run only on macOS, and CI runs on Linux. After a change in `native/`, say whether you ran them. The Keychain test writes one synthetic item into the login keychain and removes it.

Use only the local test servers: no real account, no deployed server and no stored grant of the user.
