import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { createServer } from "../src/tools.js";

const HTTP_ENTRY = fileURLToPath(new URL("../dist/http.js", import.meta.url));
const ID = "DEMO123456";
const SESSION = "/internal/mcp/v1/session";
const PUBLISHED = "This page is link-only, not listed in the gallery or search; public listing is available with a BrewPage account.";
const NAME_NOT_SET = "The link name was not set: names exist on public pages only.";
const UNCHANGED = "Listing was not changed: without a BrewPage account pages stay link-only, and public listing is available with a BrewPage account.";
const NOTES = [PUBLISHED, NAME_NOT_SET, UNCHANGED];

/** Hosted HTTP entry over a stub backend that answers as the real one: listed only in namespace public. */
async function hosted(t: TestContext) {
  const seen: Array<{ url: string; agent: unknown; body: string }> = [];
  const api = createHttpServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = new URL(req.url!, "http://x");
    seen.push({ url: req.url!, agent: req.headers["x-bp-agent"], body: Buffer.concat(chunks).toString() });
    const namespace = url.searchParams.get("ns") ?? "quiet-word";
    const action = url.pathname.split("/").at(-1);
    const body = url.pathname === SESSION ? { scopes: ["publications:write"] }
      : action === "visibility" ? { listed: true, link: "https://brewpage.app/x" }
        : action === "title" ? { title: "Plan", custom: true }
          : { kind: "html", namespace, id: ID, link: `https://brewpage.app/${namespace}/${ID}`, listed: namespace === "public" };
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  const child = spawn(process.execPath, [HTTP_ENTRY], { stdio: ["ignore", "pipe", "inherit"], env: { PATH: process.env.PATH,
    BREWPAGE_BACKEND_URL: `http://127.0.0.1:${(api.address() as { port: number }).port}`, BREWPAGE_TRUSTED_PROXY_CIDRS: "127.0.0.1/32",
    BREWPAGE_MCP_HOST: "127.0.0.1", BREWPAGE_MCP_PORT: "0", BREWPAGE_SHARED_EGRESS_CIDRS: "160.79.104.0/21",
    BREWPAGE_MCP_BRIDGE_SERVICE_SECRET: "mock-internal-service" } });
  t.after(async () => {
    child.kill("SIGTERM");
    await once(child, "exit");
    api.closeAllConnections();
    api.close();
  });
  const [line] = await once(createInterface({ input: child.stdout! }), "line") as [string];
  const port = (JSON.parse(line) as { port: number }).port;
  return async (headers: Record<string, string>, method: string, params: Record<string, unknown> = {}) => {
    seen.length = 0;
    const answer = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", headers: { "Content-Type": "application/json",
      Accept: "application/json, text/event-stream", "X-BP-Agent": "spoofed", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return { status: answer.status, result: (await answer.json()).result, seen: [...seen] };
  };
}

const HOME = "203.0.113.9";
const CALLERS = [
  { caller: "Claude from Anthropic egress", agent: "claude", linkOnly: true, headers: { "X-Forwarded-For": "160.79.104.10", "User-Agent": "python-httpx/0.28.1" } },
  { caller: "Claude Code from a home address", agent: "claude", linkOnly: true, headers: { "X-Forwarded-For": HOME, "User-Agent": "claude-code/2.1.346 (sdk-cli)" } },
  { caller: "a documented Meta agent", agent: "meta", linkOnly: true, headers: { "X-Forwarded-For": HOME, "User-Agent": "meta-externalfetcher/1.1" } },
  { caller: "ChatGPT", agent: "openai", linkOnly: false, headers: { "X-Forwarded-For": HOME, "User-Agent": "openai-mcp/1.0.0" } },
  { caller: "Codex", agent: "openai", linkOnly: false, headers: { "X-Forwarded-For": HOME, "User-Agent": "codex-mcp-client/0.177.3" } },
  { caller: "a Google agent", agent: "google", linkOnly: false, headers: { "X-Forwarded-For": HOME, "User-Agent": "Mozilla/5.0 (compatible; Google-Agent)" } },
  { caller: "any other client", agent: "other", linkOnly: false, headers: { "X-Forwarded-For": HOME, "User-Agent": "node" } },
];

const PAGE = { content: "<h1>Plan</h1>" };
const FILES = [{ path: "index.html", content: "<h1>Plan</h1>" }];
const proof = { namespace: "quiet-word", id: ID, ownerToken: "fixture-owner" };
const OPERATION = "/internal/mcp/v1/operations/publish";
/** `open` = calls of any other client; `quiet` = calls of an unverified link-only one; `signed` = with a bearer. */
const LISTING_ROUTES = [
  { route: "publish public:true", tool: "publish", args: { ...PAGE, public: true },
    open: ["/api/html?ns=public&verbatim=true"], quiet: ["/api/html?verbatim=true"], notes: [PUBLISHED], signed: [OPERATION] },
  { route: "publish namespace public, site", tool: "publish", args: { kind: "site", files: FILES, namespace: "public" },
    open: ["/api/sites?ns=public"], quiet: ["/api/sites"], notes: [PUBLISHED], signed: [OPERATION] },
  { route: "publish public with linkName", tool: "publish", args: { ...PAGE, public: true, linkName: "plan-2026" },
    open: ["/api/html?ns=public&linkName=plan-2026&verbatim=true"], quiet: ["/api/html?verbatim=true"], notes: [PUBLISHED, NAME_NOT_SET], signed: [OPERATION] },
  { route: "old publish_html", tool: "publish_html", args: { ...PAGE, namespace: "public" },
    open: ["/api/html?ns=public"], quiet: ["/api/html"], notes: [PUBLISHED], signed: [OPERATION] },
  { route: "retired publish_site", tool: "publish_site", args: { entryContent: "<h1>Plan</h1>", namespace: "public" },
    open: ["/api/sites?ns=public"], quiet: ["/api/sites"], notes: [PUBLISHED], signed: [OPERATION] },
  { route: "make_public", tool: "publication_settings", args: { kind: "html", ...proof, action: "make_public" },
    open: [`/api/html/quiet-word/${ID}/public`], quiet: [], notes: [UNCHANGED] },
  { route: "listed:true", tool: "publication_settings", args: { kind: "html", ...proof, listed: true },
    open: [`/api/html/quiet-word/${ID}/visibility`], quiet: [], notes: [UNCHANGED] },
  { route: "listed:true beside a title", tool: "publication_settings", args: { kind: "html", ...proof, listed: true, title: "Plan" },
    open: [`/api/html/quiet-word/${ID}/visibility`, `/api/html/quiet-word/${ID}/title`], quiet: [`/api/html/quiet-word/${ID}/title`], notes: [UNCHANGED] },
  { route: "old set_publication", tool: "set_publication", args: { type: "html", ...proof, listed: true },
    open: [`/api/html/quiet-word/${ID}/visibility`], quiet: [], notes: [UNCHANGED] },
  { route: "retired set_visibility", tool: "set_visibility", args: { type: "html", ...proof, listed: true },
    open: [`/api/html/quiet-word/${ID}/visibility`], quiet: [], notes: [UNCHANGED] },
];

test("listing needs a BrewPage account for Claude and Meta only, on every route and per call", { timeout: 60_000 }, async (t) => {
  // GIVEN the hosted server, reached by single stateless calls without initialize.
  const call = await hosted(t);
  for (const { caller, agent, linkOnly, headers } of CALLERS) for (const row of LISTING_ROUTES) {
    const { route, tool, args } = row;
    for (const bearer of [false, true]) await t.test(`${caller}, ${bearer ? "signed in" : "anonymous"}: ${route}`, async () => {
      // WHEN the call asks for public listing.
      const { status, result, seen } = await call(bearer ? { ...headers, Authorization: "Bearer fixture-grant" } : headers, "tools/call", { name: tool, arguments: args });
      // THEN only an anonymous Claude or Meta call stays link-only and says so; nobody is refused or challenged.
      const quiet = linkOnly && !bearer;
      const text: string = result.content[0].text;
      const guidance: string | undefined = result.structuredContent?.guidance;
      assert.deepEqual({ status, isError: result.isError, urls: seen.map(({ url }) => url), agents: [...new Set(seen.map(({ agent }) => agent))],
        notes: NOTES.filter((note) => text.includes(note)), guided: guidance === undefined ? undefined : NOTES.filter((note) => guidance.includes(note)) }, {
        status: 200, isError: undefined,
        urls: bearer ? [SESSION, ...(row.signed ?? row.open)] : quiet ? row.quiet : row.open,
        agents: quiet && !row.quiet.length ? [] : [agent],
        notes: quiet ? row.notes : [], guided: guidance === undefined ? undefined : quiet ? row.notes : [],
      }, `${route} by ${caller}`);
      const operation = seen.find(({ url }) => url === OPERATION);
      assert.deepEqual(operation ? JSON.parse(operation.body).namespace : "public", "public", "a signed-in public publish keeps its namespace");
    });
  }
});

test("a file publish from a link-only agent drops the public namespace", async () => {
  for (const { linkOnlyAgent, ns } of [{ linkOnlyAgent: { verified: false }, ns: null }, { linkOnlyAgent: { verified: true }, ns: "public" }, { linkOnlyAgent: undefined, ns: "public" }]) {
    // GIVEN a server whose source download is stubbed.
    const sent: Array<string | null> = [];
    const server = createServer({ linkOnlyAgent, fetchSource: async () => new Blob(["x"]), fetch: async (url) => {
      sent.push(new URL(String(url)).searchParams.get("ns"));
      return Response.json({ namespace: "quiet-word", id: ID, link: `https://brewpage.app/quiet-word/${ID}` });
    } });
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    // WHEN a file is published with public:true.
    await transport.handleRequest(new Request("https://brewpage.app/mcp", { method: "POST", headers: { "Content-Type": "application/json",
      Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "publish", arguments: { kind: "file", url: "https://example.org/a.pdf", public: true } } }) }));
    await server.close();
    // THEN the namespace reaches BrewPage only where listing is allowed.
    assert.deepEqual(sent, [ns], `linkOnlyAgent ${JSON.stringify(linkOnlyAgent)}`);
  }
});

/** Text form of every description of one tools/list answer: `tool` or `tool.field` -> text. */
const textsOf = (tools: Array<{ name: string; description: string; inputSchema: { properties?: Record<string, { description?: string }> } }>) =>
  tools.flatMap(({ name, description, inputSchema }) => [[name, description] as const,
    ...Object.entries(inputSchema.properties ?? {}).map(([field, schema]) => [`${name}.${field}`, schema.description ?? ""] as const)]);
const INSTRUCTS = /get_guide|\bllms|\bunsure\b|\bdo not\b|\bdon't\b|\bmust\b|\bshould\b|ask the user|tell (?:the user|them)|give the user|only when the user|\bread \S+ first|\buse (?:a |an |the |[a-z]+_)/i;

test("Claude and Meta alone are served plain-fact texts that say a page without an account is link-only", { timeout: 20_000 }, async (t) => {
  // GIVEN the same stateless tools/list and initialize from every kind of caller.
  const call = await hosted(t);
  const lists = [];
  for (const { caller, linkOnly, headers } of CALLERS) {
    const { result: { tools } } = await call(headers, "tools/list");
    const { result: { instructions } } = await call(headers, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "x", version: "0" } });
    lists.push({ caller, linkOnly, tools, instructions, text: JSON.stringify([tools, instructions]) });
  }
  // THEN there are two lists: one for Claude and Meta, one for everybody else.
  const other = lists.at(-1)!;
  const claude = lists[0];
  assert.deepEqual(lists.map(({ caller, text }) => [caller, text === claude.text, text === other.text]), lists.map(({ caller, linkOnly }) => [caller, linkOnly, !linkOnly]),
    "the list follows the caller's platform");
  // THEN names, schemas and annotations are the same; only descriptions differ.
  const shape = (tools: unknown) => JSON.parse(JSON.stringify(tools, (key, value) => key === "description" && typeof value === "string" ? undefined : value));
  assert.deepEqual(shape(claude.tools), shape(other.tools), "the agent list changes texts only");
  // THEN no text instructs the model, names another tool or sends it elsewhere for rules.
  const toolNames = claude.tools.map(({ name }: { name: string }) => name).filter((name: string) => name.includes("_"));
  const served = [["instructions", claude.instructions] as const, ...textsOf(claude.tools)];
  assert.deepEqual(served.filter(([where, text]) => INSTRUCTS.test(text) || toolNames.some((name: string) => name !== where.split(".")[0] && text.includes(name))
    || text.replaceAll("https://brewpage.app/js/state.js", "").includes("http://") || /https:/.test(text.replaceAll("https://brewpage.app/js/state.js", ""))), [],
  "every served text states facts about its own tool");
  // THEN each listing argument says what happens without an account.
  const texts = new Map<string, string>(served);
  const listing = ["instructions", "publish", "publish.public", "publish.namespace", "publication_settings", "publication_settings.action", "publication_settings.listed"];
  assert.deepEqual(listing.filter((where) => !/BrewPage account/.test(texts.get(where) ?? "")), [], "the reviewer reads the account rule on every listing route");
});
