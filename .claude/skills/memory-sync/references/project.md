---
claude_line: "CLAUDE.md"
doc_type: llm
generated_by: "brewdoc:memory-sync-setup"
last_updated: "2026-12-22"
files_cksum: "writer.md:2068134966 checker.md:3712371119 docs-guide.md:2333789094 memory-guide.md:140935594 agent-audit.md:2171476681 prompting-guide.md:1497128404 hard-sync.md:1296415813 verify.sh:2827807113 SKILL.md:2379782963"
---
# What /memory-sync knows about this project

Documentation: context only
Language: English; other languages only as trigger words in descriptions
Emphasis: none

## Files

The first row that matches a file counts; a file without a row is edited by `general-purpose`.

| Files | Treatment | Owner | Why |
|---|---|---|---|
| `gemini-context.md` | check | docs-content | product text that every Gemini CLI session loads; an edit is a product change |
| `ECOSYSTEM-PLAN.md`, `modules/**` | people | docs-content | plan and module texts for readers |
| `mcp-server/README.md`, `wiki/**`, `docs/src/content/docs/**`, `README.md`, `readme.ru.md`, `SECURITY.md` | people | docs-content | public texts |
| `mcp-server/yandex-cloud/**` | people | mcp-runtime | self-hosting guide in English and Russian |
| `packages/data/README.md` | people | page-data-sdk | npm page of the package |
| `.claude/teams/**` | edit | - | shared contract, roster and refs of the project agents |

## Facts

| Claim | How to verify |
|---|---|
| compact MCP tools, names and number | `rg -n -A4 'COMPACT_TOOL_NAMES = ' mcp-server/src/compact/context.ts` |
| tool counts of the image smoke, compact and legacy | `rg -n 'const counts' scripts/smoke-http.mjs` |
| slot pools and body limit of the MCP server | `rg -n -e 'const MAX_.*IN_FLIGHT' -e 'const MAX_BODY_BYTES' mcp-server/src/http.ts` |
| container memory of the self-hosted server | `rg -n 'mem_limit' mcp-server/yandex-cloud/docker-compose.yaml` |
| accepted major version of the hosted server | `rg -n 'const COMPATIBLE_SERVER' mcp-server/src/native/remote.ts` |
| scopes of a first sign-in | `rg -n -A1 'DEFAULT_SCOPE_BUNDLE:' mcp-server/src/compact/auth.ts` |
| guide caps in lines and characters | `rg -n -e 'const MAX_LINES' -e 'MAX_CHARS =' scripts/sync-guide.mjs` |
| test files that run in CI, MCP server | `jq -r .scripts.test mcp-server/package.json` |
| test files that run in CI, brewpage-data | `jq -r .scripts.test packages/data/package.json` |
| supported Node.js versions of the packages | `rg -n '"node"' mcp-server/package.json packages/data/package.json` |
| Node.js version in CI | `rg -n 'node-version:' .github/workflows` |
| Node.js image of the MCP server, same digest twice | `rg -n '^FROM' mcp-server/Dockerfile` |
| runtime dependencies of brewpage-data | `jq .dependencies packages/data/package.json` |
| engine pin of the synced Lambda copy | `rg -n 'quickjs' packages/data/lambda/source.json` |
| operations that live mode refuses | `rg -n -A12 'const CAP_OF' packages/data/src/dev/ops.ts` |
| release tags | `rg -n 'tags:' .github/workflows/release.yml .github/workflows/packages.yml` |
| Verify triggers | `rg -n -A3 '^on:' .github/workflows/verify.yml` |
| guide files whose edit skips the test suites | `rg -n 'bash -s --' .github/workflows/verify.yml` |
| paths that start the Docs workflow | `rg -n 'paths:' .github/workflows/docs.yml` |
| base path of the docs site | `rg -n 'base:' docs/astro.config.mjs` |
| pages in the sidebar of the docs site | `rg -n 'slug: ' docs/src/utils/navigation.ts` |
| scripts named in the instructions exist | `ls scripts` |

## House rules

| What | Rule |
|---|---|
| Public repository | no home path, e-mail address, server address or private detail in any instruction file; paths are relative |
| Generated copies | `openapi/openapi.*`, `openapi/page-data-host.*`, `docs/public/*.json`, `mcp-server/src/guides/` except `reference.ts`, and `packages/data/lambda/` are never edited to match a text |
| Partner contract | the text `partner-engagement` must not enter `docs/src/`, `docs/public/` or the docs and release workflows |
| Agents | after an edit in `.claude/agents/` run `claude plugin validate .claude/agents` |
| Conventions | cite code as `path::symbol`; a row names one real path |
| Roster | a path that moves between agents changes in both profiles and in `.claude/teams/default/team.md` |
