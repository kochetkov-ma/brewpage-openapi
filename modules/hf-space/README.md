---
title: BrewPage MCP
emoji: 🍺
colorFrom: blue
colorTo: indigo
sdk: static
pinned: true
license: apache-2.0
short_description: Free HTML/Markdown/file hosting for AI artifacts
---

# BrewPage MCP

## What is BrewPage

[BrewPage](https://brewpage.app) hosts HTML pages, multi-file static sites, KV entries, JSON documents, and binary files. The MCP tools read and publish without an account. Sign-in is optional (Google, GitHub, Telegram or email) and recommended: publications then land in your BrewPage account. Share the returned HTTPS reader link. Save a newly issued anonymous owner token privately and reuse existing proof on later edits. See [`/llms.txt`](https://brewpage.app/llms.txt), [`/llms-full.txt`](https://brewpage.app/llms-full.txt), and the [OpenAPI spec](https://brewpage.app/api/openapi.yaml) for the REST API.

## Tools

The `brewpage-mcp` 3.12.2 server advertises 13 tools. Cached names from earlier versions remain callable. See the [package README](https://www.npmjs.com/package/brewpage-mcp) for the complete catalog.

| Tool | Purpose | Key parameters |
|------|---------|----------------|
| `publish` | Publish inline content, a complete site bundle, a public file URL, JSON or KV, or create a one-time secret link. | `kind` and its content fields |
| `update_publication` | Replace existing content. Supply all retained site files and the intended entry. Send `lambda` alone to change only a page's server code. | `kind`, `namespace`, `id`, replacement content and owner proof |
| `read_publication` | Read published content or an authorized owner view, including server code and its runs (`view: "lambda"`). | `kind`, `namespace`, `id`, optional `view` |
| `delete_publication` | Delete an owned publication or one KV key. | `kind`, `namespace`, `id`, optional `key` and owner proof |
| `read_page_data` | Read visitor data settings, entries, totals or uploads as an owner. | Publication target, optional `collection` and owner proof |
| `get_guide` | Read a workflow for publishing, Page data, server code, templates or accounts. | `topic` |

## Install

### Remote (no install)

One remote MCP server for every client: `https://brewpage.app/mcp` (Streamable HTTP; works without sign-in, sign-in recommended). Add it by URL in Claude (a custom connector), ChatGPT (a custom MCP server) or any Streamable HTTP client.

Claude Code: `claude mcp add --transport http brewpage --scope user https://brewpage.app/mcp` (leave out `--scope user` to add it to the current project only).

> **Remote MCP: sign-in recommended.** BrewPage works without signing in, so most AI clients never ask you to. Start sign-in once in your client, and the pages you publish there land in your BrewPage account: open them on any device and from every signed-in client. Without sign-in, each page is kept by an owner token that only that client holds.
>
> - Claude Code: `/mcp` → **brewpage** → **Authenticate**, or `claude mcp login brewpage` in a terminal.
> - Codex: `codex mcp add brewpage --url https://brewpage.app/mcp`, then `codex mcp login brewpage`.
> - Claude apps: under Authentication choose **Sign in when needed**, then ask "Publish this to my BrewPage account" and click **Connect**.
> - ChatGPT: choose **OAuth or no authentication** for the custom MCP server, then ask "Publish this to my BrewPage account" and sign in when ChatGPT asks.
> - Cursor: ask "Publish this to my BrewPage account" and sign in when Cursor opens BrewPage.
> - Gemini CLI: `gemini mcp add --transport http --scope user brewpage https://brewpage.app/mcp`, then `/mcp auth brewpage`.
> - Notion Custom Agents: add BrewPage as a custom MCP server and click **Connect**; sign in when Notion opens BrewPage.
> - Other clients: start sign-in next to BrewPage in the MCP server list (often **Authenticate**).
>
> Pages published before you sign in stay where they are; to add one to your account, open https://account.brewpage.app/claim and paste its management link. All steps: https://brewpage.app/integrations#mcp-sign-in

### Claude.ai and Claude Desktop

Claude calls a remote MCP server a custom connector. Add it once in Claude on the web; Claude Desktop picks it up too. Nothing to install.

1. Open **Customize** > **Connectors**.
2. Click **+ Add**, then **Add custom connector**.
3. Name it **BrewPage**, paste `https://brewpage.app/mcp` and click **Continue**.
4. Under Authentication, choose **Sign in when needed** (recommended) and click **Add**. To sign in, ask Claude "Publish this to my BrewPage account" and click **Connect** on the card.

The free plan includes one custom connector.

### Local package (stdio)

For clients that only start local servers (needs Node.js; the same tools). All snippets use `npx` to fetch and run the pinned version on demand.

Claude Desktop local fallback: add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "brewpage": {
      "command": "npx",
      "args": ["-y", "brewpage-mcp@3.12.1"]
    }
  }
}
```

#### Codex CLI

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.brewpage]
command = "npx"
args = ["-y", "brewpage-mcp@3.12.1"]
```

#### Cursor

Open **Settings > MCP** and add:

```json
{
  "mcpServers": {
    "brewpage": {
      "command": "npx",
      "args": ["-y", "brewpage-mcp@3.12.1"]
    }
  }
}
```

#### Cline (VS Code extension)

Open the Cline MCP settings panel and add:

```json
{
  "brewpage": {
    "command": "npx",
    "args": ["-y", "brewpage-mcp@3.12.1"]
  }
}
```

## Links

| Resource | URL |
|----------|-----|
| BrewPage platform | https://brewpage.app/ |
| Remote MCP server | https://brewpage.app/mcp |
| Setup for every AI tool | https://brewpage.app/integrations |
| LLM context file | https://brewpage.app/llms.txt |
| OpenAPI spec (YAML) | https://brewpage.app/api/openapi.yaml |
| npm package | https://www.npmjs.com/package/brewpage-mcp |
| GitHub repository | https://github.com/kochetkov-ma/brewpage-openapi |

## License

Apache License 2.0 -- see [LICENSE](LICENSE).
