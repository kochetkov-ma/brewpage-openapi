---
last_updated: "2026-12-22"
update_every: 7d
---

# docs-content: where a value repeats

Read this before you change a version, a limit, a tool count, a sign-in text or the note for a new API contract. Except for the pins in `docs/src`, no check finds a place you forgot. The lists show where to look; confirm them with the search in each section, because texts move.

## MCP version

`release-ci` decides the version, you write it into the texts.

| Form | Places |
|---|---|
| `brewpage-mcp@X.Y.Z` | `docs/src/content/docs/mcp-server.mdx`, `docs/src/content/docs/getting-started.mdx`, `README.md`, `readme.ru.md`, `llms.txt`, `mcp.json`, `mcp-server/README.md`, `wiki/MCP-Server.md`, `wiki/Quick-Start.md`, `modules/hf-space/README.md`, `modules/hf-space/index.html` |
| the bare number in a sentence | `docs/src/content/docs/mcp-server.mdx` (first paragraph), `llms.txt` ("Release version"), `mcp-server/README.md`, `wiki/MCP-Server.md`, `modules/hf-space/README.md`, `modules/hf-space/index.html` |

Search for the old bare number, because a search for `brewpage-mcp@` misses the second row:
`rg -n -F "<old version>" -g '!RELEASE-NOTES.md' -g '!changelog.mdx' -g '!package-lock.json'`.
Hits in `mcp-server/package.json`, `server.json`, `mcp-server/server.json`, `gemini-extension.json` and `mcp-server/yandex-cloud/docker-compose.yaml` belong to `release-ci`; comments in tests stay.

Order in a release:

1. The version commit carries the new pin in `docs/src` and in `mcp-server/README.md`. The Docs workflow compares the first with the package version, and the second is packed from the tagged commit.
2. The other install commands on `main` must not name a version npm does not serve yet, because readers copy them. Move them only when `npm view brewpage-mcp version` prints the new version. If they already moved with the version commit, set them back until then.

## brewpage-data version

| Place | Owner |
|---|---|
| `docs/src/content/docs/mcp-server.mdx` | you |
| `packages/data/README.md` | `page-data-sdk` |
| `mcp-server/src/guides/` and `mcp-server/test/compact-lambda.test.ts` | `mcp-tools` |

## Number of MCP tools

The compact catalog has 13 tools, the 2.x catalog 25.

- `README.md`, `readme.ru.md`, `mcp-server/README.md`, `wiki/MCP-Server.md`
- `docs/src/content/docs/getting-started.mdx`, `docs/src/content/docs/mcp-server.mdx`, `docs/src/content/docs/mcp-tools-2x.mdx`
- `modules/hf-space/README.md`, `modules/hf-space/index.html`

## Publishing limits

File count of a site and the size caps for text, files and video. Take the value from `https://brewpage.app/api/limits`.

- `README.md`, `readme.ru.md`, `llms.txt`, `mcp-server/README.md`, `wiki/API-Cheatsheet.md`
- `docs/src/content/docs/api-reference.mdx`, `getting-started.mdx`, `mcp-server.mdx`, `mcp-tools-2x.mdx`, `partners.mdx`

Limits also stand in `mcp-server/src/` (code, tool texts, guides): tell `mcp-tools` when a limit changed.

## Sign-in text

- Full block: `README.md`, `readme.ru.md`, `mcp-server/README.md`, `docs/src/content/docs/mcp-server.mdx`, `wiki/MCP-Server.md`, `modules/hf-space/README.md`
- Short form: `llms.txt`, `gemini-context.md`, `docs/src/content/docs/getting-started.mdx`, `wiki/Quick-Start.md`, `modules/hf-space/index.html`

## New API contract version

After `api-contract` imported it:

1. Add an entry on top of `docs/src/content/docs/changelog.mdx`: `## API contract X.Y.Z — <what changed>`.
2. Add a line on top of "Recent contract changes" in `llms.txt`: version, backend version, the first 8 characters of the source commit, what a caller notices, and the numbers of paths and operations. `node scripts/verify-openapi.mjs` prints the numbers.
3. Update the pages the change touches: `api-reference.mdx`, `page-data-host-api.mdx`, `partners.mdx` and the endpoint table in `README.md`.
4. `release-ci` writes the section in `RELEASE-NOTES.md`.

An import that changes nothing for a caller gets no entry.
