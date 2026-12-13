# BrewPage OpenAPI contributor guidance

Keep schema authority with the backend export; do not hand-edit generated OpenAPI copies or provenance. Use the import and verification flow in [README.md](README.md). Treat the Gemini context, install pins and public examples as product behavior: verify changes against the matching published API or MCP contract.

| Work | Read first |
|---|---|
| OpenAPI or Page Data contracts | [Repository README](README.md) and [Verify workflow](.github/workflows/verify.yml) |
| MCP or data package | [MCP package](mcp-server/package.json) or [data package](packages/data/package.json), then the corresponding Verify job |
| Gemini integration | [Extension manifest](gemini-extension.json) and [Gemini context](gemini-context.md) |

Use the scoped checks in Verify, keep generated artifacts in sync, and never publish a release or change production credentials as part of setup maintenance.
