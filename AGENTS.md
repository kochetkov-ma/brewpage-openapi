---
last_updated: "2026-12-14"
update_every: 10d
---

# BrewPage OpenAPI contributor guidance

Keep schema authority with the backend export; do not hand-edit generated OpenAPI copies or provenance. Use the import and verification flow in [README.md](README.md). Treat the Gemini context, install pins and public examples as product behavior: verify changes against the matching published API or MCP contract.

| Work | Read first |
|---|---|
| OpenAPI or Page Data contracts | [Repository README](README.md) and [Verify workflow](.github/workflows/verify.yml) |
| MCP server | [MCP contributor guide](mcp-server/AGENTS.md) |
| Data package | [Package manifest](packages/data/package.json) and the data tests in Verify |
| Gemini integration | [Extension manifest](gemini-extension.json) and [Gemini context](gemini-context.md) |

For MCP code, run `npm ci && npm test` in `mcp-server/`. Guide-only PRs check the text, not the MCP suite. Keep generated artifacts in sync; setup maintenance never publishes releases or changes production credentials.
