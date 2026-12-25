# brewpage-mcp

[![npm version](https://img.shields.io/npm/v/brewpage-mcp.svg)](https://www.npmjs.com/package/brewpage-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Brewpage MCP server](https://mcprush.com/badge/brewpage-mcp/card.svg)](https://mcprush.com/to/brewpage-mcp?ref=badge)

MCP server for [BrewPage](https://brewpage.app) -- publish and manage HTML, KV, JSON, and file content directly from AI assistants, including pages that save visitor answers (forms, polls) with Page data.

## What is BrewPage

[BrewPage](https://brewpage.app) hosts HTML, Markdown, static sites, files, JSON and KV and returns a shareable HTTPS link. Publish immediately without signing in, or sign in (recommended) so publications land in your BrewPage account. An HTML page or site can save visitor input through Page data. Owners read entries in the Data tab of the private management page or with `read_page_data` on the compact catalog.

Choosing a host? See how BrewPage compares with GitHub Pages, Netlify Drop, Tiiny Host and other tools: [brewpage.app/compare](https://brewpage.app/compare).

## Quick Start

### Remote (no install)

Add `https://brewpage.app/mcp` to a client that supports Streamable HTTP. It works at once without signing in; signing in is recommended, so your pages land in your BrewPage account. When the client starts sign-in, it opens BrewPage's consent screen. Check the account and requested permissions there, then return to your task.

Claude Code: `claude mcp add --transport http brewpage --scope user https://brewpage.app/mcp` (leave out `--scope user` to add it to the current project only), or in `.mcp.json`:

```json
{
  "mcpServers": {
    "brewpage": {
      "type": "http",
      "url": "https://brewpage.app/mcp"
    }
  }
}
```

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

### Local (npx)

For clients that start a local stdio server, pin the package version. Version 3.16.0 lists the [13 compact tools](#tools) and accepts cached legacy calls.

```bash
npx -y brewpage-mcp@3.16.0
```

Requires Node.js 20.19 or newer.

On macOS, run `npx -y brewpage-mcp@3.16.0 login` to open BrewPage consent and save the grant in Keychain. With `login --no-browser`, open the link from your terminal and keep the command running until your browser returns to the loopback callback. Restart the MCP client to use the connection. Run `npx -y brewpage-mcp@3.16.0 logout` to revoke and clear the selected grant. An ordinary stdio run uses the selected grant through the same HTTPS MCP endpoint on a compatible MCP 3.x server. Run with `--anonymous` for a session without the stored account or default owner token.

The default login requests `publications:read`, `publications:write`, `page-data:read`, `page-data:write`, `domains:read`, `domains:write` and `account:read`: publishing, owned listings, Page data, custom domains and account status in one consent, the same set the remote server asks for. Only `account:write` (binding, minting, renaming and revoking tokens, claiming publications, changing notifications, changing or ending your page sign-ins) needs a further consent. Explicit `--scope` flags replace that set, so repeat `--scope` for every permission the new grant should include. For example, add `account:write`: run `npx -y brewpage-mcp@3.16.0 login --scope publications:read --scope publications:write --scope page-data:read --scope page-data:write --scope domains:read --scope domains:write --scope account:read --scope account:write`, approve it and restart the client. A denied permission leaves the action pending until the owner consents.

Set `BREWPAGE_MCP_CATALOG=legacy` to discover the previous 25 tools in stdio. For a managed HTML-only client, set `BREWPAGE_MCP_TOOL_SELECTION=publish_html` to discover and call only the original HTML publishing tool. This narrower setting takes precedence and applies with either an account or anonymous access. Managed HTTP clients can send `BrewPage-Tool-Selection: publish_html` for the same behavior.

POSIX headless clients can set `BREWPAGE_MCP_CREDENTIAL_FILE` to an absolute path to a regular owner-only 0600 JSON file in an owner-writable directory. Provide it through your protected credential store. It contains `version:1`, the grant's stable UUID `binding`, `resource`, `issuer`, `clientId:"brewpage-mcp-cli"`, `scope`, `accessToken`, `refreshToken` and `expiresAt` as epoch milliseconds. Keep the file outside project content. Linux refresh uses `/usr/bin/flock`. After revoking a headless grant, clear the file setting or supply another authorized file. Windows clients can use the HTTP connection for account access.

For a custom deployment, set `BREWPAGE_URL`, `BREWPAGE_MCP_RESOURCE_URL` to the exact same-origin HTTPS `/mcp` endpoint, and `BREWPAGE_MCP_ISSUER` to the exact HTTPS authorization-server origin. The deployment must register the public CLI client and literal loopback callback path. Grants are selected separately per issuer and resource. `BREWPAGE_MCP_STATE_DIR` optionally selects an absolute owner-only directory for local connection state. Use the same directory for login, stdio and logout. macOS credentials are stored in Keychain.

## Installation

### Claude.ai and Claude Desktop

Claude calls a remote MCP server a custom connector. Add it once in Claude on the web; Claude Desktop picks it up too. Nothing to install.

1. Open **Customize** > **Connectors**.
2. Click **+ Add**, then **Add custom connector**.
3. Name it **BrewPage**, paste `https://brewpage.app/mcp` and click **Continue**.
4. Under Authentication, choose **Sign in when needed** (recommended) and click **Add**. To sign in, ask Claude "Publish this to my BrewPage account" and click **Connect** on the card.

For the pinned stdio fallback, add this to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows).

```json
{
  "mcpServers": {
    "brewpage": {
      "command": "npx",
      "args": ["-y", "brewpage-mcp@3.16.0"]
    }
  }
}
```

### ChatGPT

Add BrewPage as a custom MCP server; ChatGPT then publishes for you. Nothing to install.

1. Open **Plugins** in ChatGPT.
2. Click **+**, then **Add custom MCP server**.
3. Name it **BrewPage** and paste `https://brewpage.app/mcp` as the server URL.
4. For authentication, choose **OAuth or no authentication** (recommended): publishing works at once, and you can sign in.
5. Install the new plugin, then ask ChatGPT to publish. To sign in, ask "Publish this to my BrewPage account" and sign in when ChatGPT asks.

Custom servers follow your ChatGPT plan and workspace settings.

### Claude Code

The remote command above is the default. Sign in (recommended): type `/mcp`, pick **brewpage** and choose **Authenticate**, or run `claude mcp login brewpage` in a terminal. Local fallback: register a project-scoped stdio server:

```bash
claude mcp add --transport stdio --scope project brewpage -- npx -y brewpage-mcp@3.16.0
```

This writes `.mcp.json` in the project root. Use `--scope user` for user-scoped registration. See the [official Claude Code MCP guide](https://code.claude.com/docs/en/mcp).

### Cursor

One click: **Add to Cursor** on [brewpage.app/integrations](https://brewpage.app/integrations#cursor) opens the install dialog in Cursor with BrewPage filled in. Or add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "brewpage": { "url": "https://brewpage.app/mcp" }
  }
}
```

Sign in (recommended): ask "Publish this to my BrewPage account" and sign in when Cursor opens BrewPage.

For the pinned stdio fallback, open **Settings > MCP** and add this configuration.

```json
{
  "mcpServers": {
    "brewpage": {
      "command": "npx",
      "args": ["-y", "brewpage-mcp@3.16.0"]
    }
  }
}
```

### Cline (VS Code extension)

Open the Cline MCP settings panel and add:

```json
{
  "brewpage": {
    "command": "npx",
    "args": ["-y", "brewpage-mcp@3.16.0"]
  }
}
```

## Tools

The compact catalog advertises 13 tools on HTTP and stdio. Check the tool list to choose examples that match your installed release.

| Tool | Purpose |
|------|---------|
| `publish` | Create HTML, Markdown, a static site, a file from a public URL, JSON or a KV store. Optional `public:true` selects the shared public namespace; `namespace:"public"` remains supported. Omit both for existing private defaults. `public:false` conflicts with namespace `public`; true conflicts with a custom namespace. Empty namespace counts as omitted. Listing still depends on eligibility; password-protected publications and JSON/KV stay unlisted. Optional `title` checks the existing HTML head title before creating an HTML page; it never renames or changes the source or asserts stored metadata. A different title is refused before any write; HTML without one is published unchanged, with a notice of what names the page. The explicitly closed title must be within the first 16,384 UTF-16 code units, including any leading BOM (one initial U+FEFF is skipped only for inspection); matching is case-sensitive after HTML entity decoding and ASCII whitespace normalization (expected title: at most 200 Unicode code points). Markdown, code and sites are published as sent, with the same kind of notice; `title` with paste repair (`verbatim:false`) or kind `file`, `json` or `kv` is refused. `kind:"secret"` with `title` (required, the recipient sees it before opening) and `text` (optional `ttl` `1h`/`1d`/`7d`/`30d`, `maxViews` 1-10, owner-only `note` and `tags`) returns a one-time secret link: this server encrypts the text (AES-GCM-256) and BrewPage stores only ciphertext and a key check; the key is only in the link's `#fragment`. With `filename` (a key, certificate, config or text name such as `id_ed25519`, `.pem`, `.env`) the text arrives as that file. The secret is yours like a publication: the result gives the owner token and private manage link, or the account page when connected. The assistant and this MCP process see the plain text. Optional `lambda` adds [server code](#server-code) to an HTML page or site |
| `list_publications` | List publications you own (optional exact `tag`; items carry your private `tags`), or search the public gallery with `scope: "gallery"`. Without an account, an owner token or a mine-only argument, an omitted `scope` lists the gallery with a notice. The first page adds `secretCounts` and your active one-time `secrets`; `kind: "secret"` lists only them (`ended: true` for ended ones) |
| `read_publication` | Read content, original source, settings, statistics or server code (`view: "lambda"`, with recent runs). Any browser address as `link` reads the content with no owner proof (owner tools take `link` too, with proof). A management link alone reads the content too. Outside the tool, a GET of the link with `?as=markdown` returns an HTML page, a site page or a document (PDF, docx, xlsx, pptx, OpenDocument) as Markdown, except on a custom domain. A secret (`kind: "secret"`, `id` = its ref, or its manage link) returns its state, views and open times, never its content |
| `update_publication` | Replace content on the existing publication, or only its server code (`lambda`; `null` removes it) |
| `publication_settings` | Change listing, title, private `tags` (replaces the set of a profile publication), password, retention, hosting mode, link name, who may comment (`comments`: `off`, `signed_in` or `everyone`; `null` reports it; only the owning account changes it: a connected account or a token held by the profile, while a management link only reports it), Page data or server code switches (`lambda`: `enabled`, `accountRead`; `null` reports them). Disruptive actions are separate: `make_private`, `make_public`, `rotate_link`, `reset_manage_link`, `revoke_reader_access`. A secret takes only `title`, `note` (`""` clears) and `tags` |
| `delete_publication` | Delete a publication or one specified key in a KV store. A secret's link stops working at once and its record leaves your list |
| `read_page_data` | Read settings, saved entries, uploaded files or totals. Also provides protected download instructions. `users: true` lists the people of a page with visitor sign-in, `q` searches them and `role` filters them |
| `write_page_data` | Save author entries, optionally guarded by their versions, or invite people to a page with visitor sign-in, set their role and block them (`users`) |
| `delete_page_data` | Remove entries or files by ID, time range or an explicit `all: true`, or one person of a page with visitor sign-in (`userId`) |
| `domains` | Attach an owned hostname, read its DNS state or check it once after DNS changes |
| `account` | Check the connection, manage account publishing access, and see, change or end your sign-ins on other people's pages |
| `notifications` | Read notices (expiry, removal, takedown and restore, new entries, new comments, quota, custom-domain status, secrets opened, expired or deleted, messages from your pages' server code, news) and publication activity; manage notification preferences: all on or off, by email or on the site only, and the groups `pages`, `entries`, `comments` and `telegram` (messages your server code sends to Telegram). The settings answer's `telegramState` says whether those can arrive: `ready`, `not_linked` (connect Telegram to your profile), `bot_not_started` (press Start in [@brewpage_bot](https://t.me/brewpage_bot)) or `unavailable` |
| `get_guide` | Read a focused recipe (including `topic: "lambda"` for server code and `topic: "links"` for reading vs managing an address), search templates or retrieve current limits and stats |

### Publish and update

Send the smallest input that carries the material.

| Material | Arguments to `publish` |
|----------|------------------------|
| HTML | `{"content":"<h1>Project update</h1>"}` |
| Markdown | `{"content":"# Project update","format":"markdown"}` |
| Static site | `{"kind":"site","files":[{"path":"index.html","content":"<h1>Project update</h1>"}]}` |
| Site with an image | `{"kind":"site","files":[{"path":"index.html","content":"<img src=\"a.png\">"},{"path":"a.png","content":"<base64>","encoding":"base64"}]}` |
| File at a public HTTP(S) URL | `{"kind":"file","url":"https://example.org/report.pdf"}` |
| JSON document | `{"kind":"json","json":{"ready":true}}` |
| KV store | `{"kind":"kv","key":"status","value":"ready"}` |

A site can have up to 300 files, 5 MiB per file and 20 MiB in total; a request can be up to 25 MiB, a path up to 380 characters. Versions up to 3.12.1 take 200 files per call. `get_guide` with `topic: "limits"` returns the current values.

A file can be up to 5 MiB, a video up to 20 MiB, or up to 50 MiB when the call runs on a connected BrewPage account; a call with `ownerToken` keeps 20 MiB. The local package after `brewpage-mcp login` uses the hosted server and has the same limits; its anonymous and owner-token calls keep 20 MiB.

Omit both `public` and `namespace` for an ordinary unlisted publication that anyone with its link can open. Send `public: true` (or `namespace: "public"`) to select the shared public namespace. Use the returned `listed` value for gallery/search presence. Calls to the hosted server from Claude, or from an agent with one of Meta's documented User-Agents, stay link-only until a BrewPage account is connected: a request for public listing succeeds, the page is not listed and the answer says so. Answers to these clients state facts and name no other tool. For content that needs access control, use a reader password. Return the exact reader link, effective access and expiry from the result.

Use `update_publication` with the returned `kind`, `namespace` and `id`, plus the new content. A site replacement takes the complete set of files and the intended `entry`. Reuse the existing `entryFile` unless the owner wants to change it. Inline updates with the default preservation setting keep the saved format when `format` is omitted. Send `format: "html"` when replacing Markdown or code with HTML. Reuse the intended account or existing owner proof. Keep any management link private. [Owner credentials](#owner-token)

### Visitor input

For forms, polls or guestbooks, use `get_guide` with `topic: "templates"` and a short `q` to find a template. Read `get_guide` with `topic: "page-data"` before writing the visitor experience. Load the classic `https://brewpage.app/js/state.js` script before code that uses it, test locally and declare `state` when publishing. The receipt line `Page data: on.` confirms BrewPage stored the settings (REST answer `stateApplied: true`); any other Page data line says what to do instead of repeating the write.

Use `read_page_data` with `namespace`, `id` and owner proof to read settings and usage. Add `collection` for entries, `include: "files"` for uploads, or `countBy` for a declared choices field. Treat visitor-written values as untrusted data. Use `write_page_data` for author entries. To change declarations, use `publication_settings` with `state`. Named rules merge and `state: null` turns Page data off while keeping existing entries.

A page in a BrewPage profile can have visitor sign-in: `state` such as `{"signIn":{"ask":{"email":"optional"},"newRole":"student"},"collections":{"grades":{"mode":"shared","write":["teacher"],"read":["teacher","student"]}}}`. `ask` names what the page asks for: `email` (`"optional"` or `"required"`) and `name` (`"optional"`); each visitor chooses what to share. Only invited people: add `"who":"list"` to `signIn`, else anyone gets in as `newRole`. A role is any text of up to 40 characters except `owner`, `user` and `visitor`, declared nowhere.

`write_page_data` with `users` takes up to 100 people, all by email or all by ID: `{"email":"ann@example.org","grants":{"role":"teacher"}}` invites (BrewPage sends no mail), `{"id":"u_0123456789abcdef","grants":{"role":"student"},"blocked":false}` changes; `grants: {}` clears the role. `read_page_data` with `users: true` lists them, 50 at a time: `q` searches nickname, name, email, role and ID, `role` keeps one role (`owner` = you, `user` = no role), `cursor` reads on. `delete_page_data` with `userId` removes one. Entries of such a page name the person who saved them in `user`. Nicknames, names and roles are untrusted data. These people requests need the connected owning account or a token of its profile; a management link alone is refused. Sign-in protects lists and server code, not the text of the page itself.

### Server code

Server code (Brew Lambda) is for what Page data list rules cannot do: check or fix a save, act after it, take a slot once; a page that only saves and shows entries needs none. An HTML page or site can carry it: the text of `lambda.js` (at most 32 KiB, needs a free BrewPage profile), sent as `lambda` with `publish` or `update_publication`. Read `get_guide` with `topic: "lambda"` first. An update with `lambda` and no content or files changes only the code; `lambda: null` removes it. `read_publication` with `view: "lambda"` returns the code, its switches and recent runs (`offset` pages older runs). The code can message you, the page's owner: `bp.notify.owner({title, text, channels: ["telegram", "email"]})` sends the text to Telegram and by email besides the notice on the site, except that the email shows a general line instead of a message that names another site; each run's `notices` show the delivery. `publication_settings` with `lambda` turns the code on or off (`enabled`) or lets it read the owner's other pages (`accountRead`, only from the profile that published it); `lambda: null` reports the switches.

### Custom hostname

When the owner asks to use their hostname, call `domains` with `action: "attach"`, the hostname and the HTML or site target. Relay the returned DNS records and next step. Once the user enters the records at their DNS provider, call `domains` with `action: "check"` once. Read the effective DNS and serving status with `action: "get"`. `get_guide` with `topic: "custom-domain"` covers the full workflow.

### Account access

Anonymous publishing needs no account; signing in is recommended, so publications land in the user's BrewPage account on every device and in every signed-in client. Clients rarely prompt for sign-in, so `account` with `action: "status"` tells the assistant how to offer it. For a request that requires account ownership, send `requireAccount: true` with `publish`. For a connection request alone, use `account` with `action: "status"` and `requireAccount: true`. The first consent covers publishing, owned listings, Page data, custom domains and account status; account changes ask for their permission when first used. If access is declined or the required permission is absent, leave the requested account operation pending. Publications made before sign-in stay where they are; to add one to the account, the owner opens https://account.brewpage.app/claim and pastes its management link. [BrewPage client setup](https://brewpage.app/integrations#mcp-sign-in)

With a connected account, `account` also handles pages where you signed in as a visitor. `action: "page_sign_ins"` lists them with your nickname, role and what each author sees (`cursor` reads on). `update_page_sign_in` with `signInId` sets `nickname` (empty = a new random one) or stops sharing (`stopSharing: ["email", "name"]`). `disconnect_page_sign_in` with `signInId`, or with `all: true` for every page, ends the sign-in; the assistant does it only when you ask. Sharing more is possible only on BrewPage's own pages. The list needs `account:read`, the changes `account:write`.

## Tools of 2.x and 1.x

Saved calls of earlier versions keep working. The 25 tools of 2.1.2 with their parameters, example prompts and the names from 1.x: [2.x tool reference](https://kochetkov-ma.github.io/brewpage-openapi/mcp-tools-2x/). Listing, delivery modes and server notices: [Visibility and delivery](https://kochetkov-ma.github.io/brewpage-openapi/mcp-server/#visibility-and-delivery).

## Owner Token

An anonymous create can return a new owner token. Save it in approved private storage for future sessions. If saving fails or the user declines storage, hand the exact newly issued token to the owner privately. Reuse the existing token with `ownerToken` on compatible MCP calls or as `X-Owner-Token` on the BrewPage apex REST API. A local MCP client can set `BREWPAGE_OWNER_TOKEN`.

The management link grants control of one publication. Use it as `manageUrl` on compatible owner actions or open it privately to manage the publication and read visitor entries. Keep the link and token out of public content, source repositories and shared conversations. Use the MCP client's account connection for account-owned work. OAuth credentials stay in the client.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `BREWPAGE_URL` | `https://brewpage.app` | Authorized apex API base URL; never a publication host |
| `BREWPAGE_OWNER_TOKEN` | unset | Optional default owner token (32 letters/digits) for every call; unset = new token per create |

## Remote HTTP mode

`node dist/http.js` serves stateless MCP Streamable HTTP for a deployment behind a reverse proxy (BrewPage runs it at `https://brewpage.app/mcp`). Docker: the image default is stdio; run `docker run ... <image> node dist/http.js`.

- `POST /mcp` only, JSON responses, no `Mcp-Session-Id`; `GET`/`DELETE /mcp` -> 405. `GET /healthz` for the container healthcheck.
- `/mcp/account` (hosted only, 404 in standalone mode): the same server and tools, but every request without a BrewPage sign-in gets `401` with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp/account", scope="..."`. For clients that start OAuth only on a 401, such as Mistral Vibe. One grant works at both addresses.
- Requests with an `Origin` header -> 403 (no browser access). Only peers in `BREWPAGE_TRUSTED_PROXY_CIDRS` are served (others -> 403); the last `X-Forwarded-For` IP goes to the API with `X-Forwarded-Proto`/`X-Forwarded-Host` of the public origin.
- File publishing downloads only from public addresses (every redirect re-checked, at most 3): 20 MiB in 30 s, or 50 MiB in 75 s for a verified account grant with `publications:write`.
- Request body up to 28 MiB; very large requests get `413`. A body is sent at least ~250 KiB/s after the first 2 s (`408` below). Light calls (handshake, `tools/list`, small reads), writes and large calls have separate slot pools; a full pool queues a request up to 30 s before `503`. Large is a body over 1 MiB or with very many JSON values, or any call that fetches a file from a URL, whatever names its target: it starts as a write and moves to the large pool before the download. One large call runs at a time, and calls waiting for a download have a short queue of their own. A body without `Content-Length` that grows past 1 MiB gets `503` at once when the large-call slot is busy. A slot is held until the tool finishes; a client disconnect cancels its backend calls. Per-IP caps and the `publish_file` download budget skip shared platform egress (`BREWPAGE_SHARED_EGRESS_CIDRS` plus the published lists).
- Memory: run with `--max-old-space-size=192` and a 512 MiB container limit.
- The hosted remote server refuses to start when `BREWPAGE_OWNER_TOKEN` is set. Pass the owner token per compatible call or use the authorized account connection. Standalone mode accepts it only together with `BREWPAGE_HTTP_AUTH_TOKEN`.
- Answers: an argument the call can fix is a tool error (`isError: true`), as is a name that is no tool (JSON-RPC `-32602`). A valid call BrewPage answered without doing it is a result without `isError`: a publication that does not open or no longer exists (`404`, except `WRONG_RESOURCE_TYPE` and `FEATURE_DISABLED`), or a change sent without owner proof. Its text is the failure text as before, and `structuredContent` is `{"done":false,"outcome":"not_found"|"owner_proof_needed","guidance":"<why and next step>"}`; an answer with partial progress lines stays a tool error. A `tools/call` that needs sign-in or carries a rejected token gets `401`, a missing permission `403`, each with `WWW-Authenticate` and a tool result that repeats the challenge in `_meta["mcp/www_authenticate"]`; any other method gets the same status and header with a JSON-RPC error (`-32000`) for its request id.
- One JSON log line per request on stdout (method, tool, status, outcome, ms, client, session; `reason` on a failed or guided tool call, plus `args` (sorted names the tool declares that the call sent), `argsOther` (how many other keys it sent), `bad` (declared names a schema error names, or `(root)`) and `refusal` (the refusal's code, or `uncoded`); `auth` (`no_account`, `token_rejected`, `bad_header`, `scope` or `unavailable`) on any request an account check refused); no argument values or undeclared names, tokens, IPs or User-Agents. `client` hashes the caller address and `session` hashes address, User-Agent and the client name a 2026-07-28 request carries (the stateless transport has no session id); both are 22-character keyed hashes under the same daily random salt as `brewpage_mcp_clients_today`, equal within one UTC day and process, `null` when the request was refused before the address was read. `SIGTERM` drains for up to 30 s.
- `GET /metrics` (Prometheus text) only for peers in `BREWPAGE_METRICS_CIDRS`, else 404: `brewpage_mcp_requests_total{method,client}`, `brewpage_mcp_tool_calls_total{tool,client,outcome}`, `brewpage_mcp_tool_failures_total{tool,reason}`, `brewpage_mcp_unknown_tool_total{asked}`, `brewpage_mcp_connects_total{method,family}` and the gauge `brewpage_mcp_clients_today{client}` (distinct caller addresses with a tool call since 00:00 UTC, kept only as hashes with a random salt drawn each day; resets on restart). `client` is `claude_ai` (an address in `BREWPAGE_SHARED_EGRESS_CIDRS`, any User-Agent), `claude_code` (a `Claude...` User-Agent from any other address), `chatgpt` (an address in a published egress list or an `openai-mcp`/`ChatGPT` User-Agent), else `other`; both Claude classes are the agent `claude` for link-only publishing. `outcome` is `ok`, `guided` (a result without `isError` that did not do the action), `tool_error`, `error` or `client_closed`. `tool` is a listed tool, an old tool name that still executes (counted and logged under the old name), or `unknown`. `reason` is `input` (refused before any API call), `owner_proof` (a change without owner proof), `sign_in` (`requireAccount` without a connected account), `token` (a rejected or malformed bearer), `scope` (a missing permission), `unknown_tool`, `source` (the `publish_file` download), `api_auth` (401, 403), `api_not_found` (404), `api_4xx`, `api_429`, `api_5xx` (also a time-out) or `other`; a guided call counts as `guided` and keeps its failure reason. `asked` (the name a call to no tool used) and `family` (the client software named in `initialize` or `server/discover`, lower-cased) are client words kept only when they are lower-case letters with `_` or `-`, at most 32 characters and at most 24 distinct values per process, else `other`. No IPs, arguments or content in any label. The stdio server keeps no counters; the BrewPage API counts its calls by `User-Agent`.

| Variable | Default | Description |
|----------|---------|-------------|
| `BREWPAGE_TRUSTED_PROXY_CIDRS` | required (hosted) | Comma list of reverse-proxy CIDRs or IPs |
| `BREWPAGE_SHARED_EGRESS_CIDRS` | empty | Comma list of platform egress CIDRs (one IP, many users): global limits only, no per-IP caps |
| `BREWPAGE_SHARED_EGRESS_LIST_URLS` | empty | Comma list of `https` URLs of published egress lists (`{"prefixes":[{"ipv4Prefix"}]}`, at least 100 prefixes, at most 1 MiB, no redirects); fetched at startup and daily, last good list kept |
| `BREWPAGE_METRICS_CIDRS` | empty | Comma list of CIDRs or IPs allowed to read `GET /metrics`; empty = `/metrics` answers 404 |
| `BREWPAGE_BACKEND_URL` | `http://brewpage-backend-mcp:8080` | API base URL (internal address) |
| `BREWPAGE_PUBLIC_ORIGIN` | `https://brewpage.app` | Origin for returned links and forwarded proto/host |
| `BREWPAGE_MCP_PORT` | `8787` | Listen port |
| `BREWPAGE_MCP_HOST` | `0.0.0.0` | Listen address |
| `BREWPAGE_HTTP_MODE` | `hosted` | `standalone` for a self-hosted copy: API base defaults to `https://brewpage.app`, proxy CIDRs become optional (caller = TCP peer unless it is a listed proxy), no OAuth (`requireAccount` calls get a plain error; `Authorization` is never forwarded), `BREWPAGE_MCP_BRIDGE_SERVICE_SECRET` refused. The `account` tool adds `sign_in` (needs `BREWPAGE_HTTP_AUTH_TOKEN`; without `token` it returns a sign-in link to https://account.brewpage.app/link that the user approves, and the server stores the minted Publish token; with `token` it stores a pasted profile token after `GET /api/limits` reports `reach: profile`) and `sign_out` (also cancels a pending link); the stored token is every call's default owner token, a per-call `ownerToken` still wins |
| `BREWPAGE_HTTP_AUTH_TOKEN` | unset | Standalone only, 32-512 token characters: every `/mcp` request must send `Authorization: Bearer <token>`, else `401`. Set it whenever the port is public |
| `BREWPAGE_OWNER_TOKEN` | unset | Standalone only and only with `BREWPAGE_HTTP_AUTH_TOKEN`: profile token pinned by the deployment (wins over a stored one; `sign_in`/`sign_out` refuse) |
| `BREWPAGE_MCP_CLIENT_LABEL` | unset | Standalone: name shown on the BrewPage approval page for sign-in by link (cut to 22 characters by BrewPage) |
| `BREWPAGE_MCP_STATE_DIR` | `/var/lib/brewpage-mcp` | Standalone: directory (0700) of the stored `owner-token` file (0600); mount a volume here to keep the sign-in across container re-creation |

Self-hosting on a VM (Yandex Cloud compose file, access token, sign-in by link, security): [yandex-cloud guide](https://github.com/kochetkov-ma/brewpage-openapi/blob/main/mcp-server/yandex-cloud/README.md).

## Links

- [brewpage.app](https://brewpage.app) -- Live platform
- [brewpage.app/llms.txt](https://brewpage.app/llms.txt) -- LLM context file
- [brewpage.app/llms-full.txt](https://brewpage.app/llms-full.txt) -- Full LLM reference
- [API Documentation](https://kochetkov-ma.github.io/brewpage-openapi/) -- Interactive docs
- [API Reference](https://kochetkov-ma.github.io/brewpage-openapi/api-reference/) -- Scalar API explorer
- [OpenAPI Spec](https://github.com/kochetkov-ma/brewpage-openapi/blob/main/openapi/openapi.yaml) -- Full specification
- [Claude Skill](https://github.com/kochetkov-ma/claude-brewcode/tree/main/skills/brewpage-publish) -- `/brewpage` slash command
- [Brewcode Plugin](https://github.com/kochetkov-ma/claude-brewcode) -- Claude Code plugin suite

## Changelog

[RELEASE-NOTES.md](https://github.com/kochetkov-ma/brewpage-openapi/blob/main/RELEASE-NOTES.md), versions before 3.0.0 also in the [docs changelog](https://kochetkov-ma.github.io/brewpage-openapi/changelog/).

## License

[MIT](LICENSE)
