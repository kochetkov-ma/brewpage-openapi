---
last_updated: "2026-12-13"
update_every: 10d
---

# BrewPage MCP

- Use the [package manifest](package.json) for the current build and test commands, and the [MCP README](README.md) for installation and client setup. Pinned legacy examples are not the current tool contract.
- For generated guides, follow the [repository import flow](../README.md#api-reference). Fix the upstream text and regenerate; do not patch generated copies.
- In this directory, run `npm ci` then `npm test` (build and protocol tests). The [Verify workflow](../.github/workflows/verify.yml) also checks package identity and the API contract. Do not publish packages or use live credentials to verify instructions.
