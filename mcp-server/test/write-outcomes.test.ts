import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createBridge, createStdioBridge } from "../src/compact/auth.js";
import { createServer, type ServerOptions } from "../src/tools.js";

const id = "DEMO123457";
const ownerToken = "test-owner-token";
const hostname = "schedule.example.org";
const uuid = "087f90d4-ba9f-4c6e-b6b0-4780d08e44ca";
const user = "u_0123456789abcdef";
const old = { namespace: "public", id, ownerToken };
const page = { ...old, kind: "html" };
const signed = { namespace: "public", id, kind: "html" };
const files = [{ path: "index.html", content: "<h1>x</h1>" }];
const docs = ["a", "b", "c"].map((key) => ({ key, value: 1 }));

type Args = Record<string, unknown>;
type Fail = () => Promise<Response>;
const json = (text: string, status = 200) => new Response(text, { status, headers: { "Content-Type": "application/json" } });
/** Every way an answer to a write is lost: each may hide a finished write. */
const LOST: Record<string, Fail> = {
  "a cut 200": async () => json('{"items":['),
  "a dropped connection": async () => { throw new TypeError("fetch failed"); },
  "a gateway 504": async () => new Response("<h1>504</h1>", { status: 504 }),
};
const READS: Record<string, unknown> = { "/api/limits": { sites: { allowedExtensions: ["html"] } }, [`/api/public/${id}/state`]: { declared: true, config: {} } };

/** One call; each write takes the next of [first], later ones [fail]; requests = the writes sent. */
async function call(t: TestContext, name: string, args: Args, account: boolean, fail: Fail, first: string[] = []) {
  const writes: string[] = [];
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    if ((init?.method ?? "GET") === "GET") return Response.json(READS[pathname]);
    writes.push(`${init!.method} ${pathname}`);
    return writes.length <= first.length ? json(first[writes.length - 1]) : fail();
  };
  const options: ServerOptions = { catalog: "both", fetch, fetchSource: async () => new Blob(["x"]), compactFetchSource: async () => new Blob(["x"]),
    authority: account ? "account" : "unsigned", bridge: createBridge("https://brewpage.app", "fixture-service", "fixture-account", fetch).call };
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(options);
  const client = new Client({ name: "write-outcomes-test", version: "1.0.0" });
  t.after(async () => { await client.close(); await server.close(); });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text: string }> };
  return { isError: result.isError, writes: writes.length, text: result.content[0].text };
}

const RECEIPT = '{"code":"WRITE_OUTCOME_UNKNOWN","message":"Check the current publication or owner listing before retrying. BrewPage did not return a write receipt."}';
const failed = (operation: string, next: string, ...batch: string[]) => [`Failed to ${operation} (502): ${RECEIPT}`, `Next: ${next}`, ...batch].join("\n");
const CREATED = "do not repeat the call: the publication may exist already. With an owner token, search_gallery with `mine: true` lists pages, sites and files; " +
  "otherwise tell the user and publish again only if they agree.";
const LOOK = "look at the publication before deciding whether to repeat the call: get_page reads a page, JSON or KV value, search_gallery with `mine: true` lists pages, sites and files.";
const TOKENS = "check the token list at https://account.brewpage.app/tokens before deciding whether to repeat the call.";
const DOMAIN = "read the status with list_domains (same type, namespace and id, or hostname) before deciding whether to repeat the call.";
const DATA = "read the page data with get_page_data before deciding whether to repeat the change.";
const compact = (operation: string) => `Failed to ${operation} (502) ${RECEIPT}\nNext: read_publication shows this publication, list_publications your own ones; if neither can tell, ask the user before repeating the call.`;
const unknown = (text: string) => `WRITE_OUTCOME_UNKNOWN: ${text}`;
const SETTINGS = unknown("BrewPage did not confirm the settings change. Read the current publication settings with read_publication view=settings before deciding which changes to request again.");
const domain = (action: string) => unknown(`BrewPage did not confirm the domain change. Read the current domain status with domains(action=get) before deciding whether to request ${action} again.`);
const moved = (action: string) => unknown(`BrewPage did not confirm ${action} for html public/${id}. Check the publication with read_publication, or its new address with list_publications, before deciding whether to request this action again.`);
const account = (what: string) => unknown(`BrewPage did not confirm the account action. Check ${what} and any pending confirmation before deciding whether to request it again.`);
const notified = (readback: string) => unknown(`BrewPage did not confirm the notification change. Read ${readback} before deciding whether to request it again.`);
const entries = () => unknown(`Read the supplied entries and their versions in list menu on html public/${id} with read_page_data before retrying the write.`);
const removal = (what: string) => unknown(`Check the ${what} in list menu on html public/${id} with read_page_data before retrying the delete.`);
const people = (verb: string) => unknown(`Check the users in the sign-in list of html public/${id} with read_page_data before retrying the ${verb}.`);
const MINT = unknown("BrewPage did not confirm the token mint. Check the token list in your BrewPage account before requesting another token.");
const SECRET = unknown("BrewPage did not confirm the secret. No link was given out, so nothing can open it; list your secrets with list_publications kind=secret before creating it again.");

interface Row { tool: string; args: Args; text: string; account?: true; first?: string[] }
const OLD_TOOLS: Row[] = [
  { tool: "publish_html", args: { content: "x" }, text: failed("publish", CREATED) },
  { tool: "publish_html", args: { files }, text: failed("publish site", CREATED) },
  { tool: "publish_json", args: { json: { a: 1 } }, text: failed("publish JSON", CREATED) },
  { tool: "publish_kv", args: { key: "a", value: "1" }, text: failed("publish KV", CREATED) },
  { tool: "publish_file", args: { url: "https://example.org/a.txt" }, text: failed("upload file", CREATED) },
  { tool: "update_html", args: { ...old, content: "x" }, text: failed("update HTML", LOOK) },
  { tool: "update_html", args: { ...old, files }, text: failed("republish site", LOOK) },
  { tool: "update_json", args: { ...old, json: {} }, text: failed("update JSON", LOOK) },
  { tool: "set_kv", args: { ...old, key: "a", value: "1" }, text: failed("set KV", LOOK) },
  { tool: "delete_resource", args: { ...old, type: "html" }, text: failed("delete", LOOK) },
  { tool: "make_private", args: { ...old, type: "html" }, text: failed("make private", LOOK) },
  { tool: "set_publication", args: { ...old, type: "html", password: "x" }, text: failed("set password", LOOK) },
  { tool: "set_publication", args: { ...old, type: "html", badgeHidden: true, title: "T", extend: true }, first: ['{"hidden":true}'],
    text: failed("set title", LOOK, "Changed before it:", "BADGE: hidden · link unchanged", "Not attempted: extend") },
  { tool: "bind_token", args: { token: "x", ownerToken }, text: failed("bind token", TOKENS) },
  { tool: "mint_token", args: { ownerToken }, text: MINT },
  { tool: "set_domain", args: { ...old, type: "html", hostname }, text: failed("set domain", DOMAIN) },
  { tool: "check_domain", args: { hostname, ownerToken }, text: failed("check domain", DOMAIN) },
  { tool: "remove_domain", args: { hostname, ownerToken }, text: failed("remove domain", DOMAIN) },
  { tool: "set_page_data", args: { ...old, collection: "menu", docs }, first: ['{"key":"a","version":1}'],
    text: failed("write page data entry b", DATA, "Saved before it: a (v1)", "Not attempted: c") },
  { tool: "configure_page_data", args: { ...old, state: null }, text: failed("change page data settings", DATA) },
  { tool: "delete_page_data", args: { ...old, collection: "menu", all: true }, text: failed("delete page data entries", DATA) },
  { tool: "configure_page_data", args: { ...old, state: {} }, text: failed("change page data settings", DATA) },
  { tool: "delete_page_data", args: { ...old, collection: "menu", docIds: ["a", "b", "c"] }, first: ['{"deleted":1}'],
    text: failed("delete page data entry b", DATA, "Deleted before it: 1 entry", "Not attempted: c") },
];
const COMPACT_TOOLS: Row[] = [
  { tool: "publish", args: { content: "x" }, text: compact("publish") },
  { tool: "publish", args: { kind: "secret", title: "T", text: "pass phrase" }, text: SECRET },
  { tool: "update_publication", args: { ...page, content: "x" }, text: compact("update") },
  { tool: "delete_publication", args: page, text: compact("delete publication") },
  { tool: "publication_settings", args: { ...page, badgeHidden: true, title: "T", extend: true }, first: ['{"hidden":true}'],
    text: `Applied: badgeHidden: {"hidden":true}\nUnconfirmed: title · ${SETTINGS}\nSkipped: extend` },
  { tool: "publication_settings", args: { ...page, action: "make_private" }, text: moved("make_private") },
  { tool: "publication_settings", args: { kind: "secret", id: "abcdefghij", title: "T", ownerToken },
    text: unknown("BrewPage did not confirm the request to change secret. Read the secret with read_publication before deciding whether to repeat it.") },
  ...["add", "check", "detach", "remove"].map((action) => ({ tool: "domains", args: { action, hostname, ownerToken }, text: domain(action) })),
  { tool: "domains", args: { ...page, action: "attach", hostname }, text: domain("attach") },
  { tool: "write_page_data", args: { ...page, collection: "menu", docs }, first: ['{"key":"a","version":1}'],
    text: `Saved: [{"key":"a","version":1}]\nUnconfirmed: b · ${entries()}\nSkipped: ["c"]` },
  { tool: "write_page_data", args: { ...page, users: [{ email: "ann@example.org" }] }, text: people("write") },
  { tool: "write_page_data", args: { ...page, users: [user, "u_1123456789abcdef", "u_2123456789abcdef"].map((person) => ({ id: person, blocked: true })) }, first: [`{"id":"${user}"}`],
    text: `HTTP 502\nupdated: 1\nfailed: ${JSON.stringify({ id: "u_1123456789abcdef", code: "WRITE_OUTCOME_UNKNOWN", message: people("write").slice(23) })}\nskipped: ["u_2123456789abcdef"]` },
  { tool: "delete_page_data", args: { ...page, collection: "menu", fileIds: ["a", "b", "c"] }, first: ['{"deleted":1}'],
    text: `Deleted: 1 · Already absent: 0\nUnconfirmed: b · ${removal("selected files")}\nSkipped: ["c"]` },
  { tool: "delete_page_data", args: { ...page, collection: "menu", all: true }, text: removal("affected entries and files") },
  { tool: "delete_page_data", args: { ...page, userId: user }, text: people("delete") },
  { tool: "account", args: { action: "mint_token", ownerToken }, text: MINT },
  { tool: "account", args: { action: "revoke_token", tokenId: uuid, ownerToken }, text: account("your account's token list (https://account.brewpage.app/tokens)") },
  { tool: "account", args: { action: "revoke_others", ownerToken }, text: account("your account's token list (https://account.brewpage.app/tokens)") },
  { tool: "notifications", args: { action: "mark_read", all: true, ownerToken }, text: notified("the current notifications with notifications(action=list)") },
  { tool: "notifications", args: { ...page, action: "set_page_switch", entries: true }, text: notified("the page switch with notifications(action=get_page_switch)") },
];
const SIGNED: Row[] = [
  { tool: "publish", args: { content: "x" }, text: compact("publish") },
  { tool: "delete_publication", args: signed, text: compact("delete publication") },
  { tool: "publication_settings", args: { ...signed, listed: false }, text: SETTINGS },
  { tool: "publication_settings", args: { ...signed, action: "make_private" }, text: moved("make_private") },
  { tool: "set_publication", args: { type: "html", namespace: "public", id, listed: false }, text: SETTINGS },
  { tool: "domains", args: { ...signed, action: "attach", hostname }, text: domain("attach") },
  { tool: "write_page_data", args: { ...signed, collection: "menu", docs }, text: entries() },
  { tool: "delete_page_data", args: { ...signed, collection: "menu", docIds: ["a"] }, text: removal("selected entries") },
  { tool: "account", args: { action: "claim", ...signed }, text: account("the publication in your account (list_publications)") },
  { tool: "notifications", args: { action: "mark_read", all: true }, text: notified("the current notifications with notifications(action=list)") },
].map((row) => ({ ...row, account: true }));

for (const [group, rows] of Object.entries({ "older tools": OLD_TOOLS, "current tools": COMPACT_TOOLS, "signed-in calls": SIGNED })) {
  for (const [loss, fail] of Object.entries(LOST)) {
    test(`a write of ${group} whose answer is lost to ${loss} is an unknown outcome, never saved and never repeated`, async (t) => {
      // GIVEN writes whose confirming answer never arrives, some after a confirmed item.
      // WHEN each mutation runs.
      const actual = await Promise.all(rows.map(async ({ tool, args, account: own, first }) => [tool, args, await call(t, tool, args, own === true, fail, first)]));
      // THEN the batch stops there and the answer names what settles the outcome.
      assert.deepEqual(actual, rows.map(({ tool, args, first = [], text }) => [tool, args, { isError: true, writes: first.length + 1, text }]), "a lost receipt is an unknown outcome");
    });
  }
}

test("only a 503 that BrewPage issued itself keeps its retry advice", async (t) => {
  // GIVEN an edge 503 without a reason, a server fault and BrewPage's own refusal.
  const answers = [new Response(null, { status: 503 }), json('{"status":500,"message":"Internal server error"}', 500), json('{"code":"BUSY"}', 503)];
  // WHEN a page is updated.
  const actual = await Promise.all(answers.map((answer) => call(t, "update_html", { ...old, content: "x" }, false, async () => answer)));
  // THEN the first two may hide a finished write.
  const lost = failed("update HTML", LOOK);
  assert.deepEqual(actual.map(({ text }) => text), [lost, lost,
    'Failed to update HTML (503): {"code":"BUSY"}\nNext: temporary: repeat the same call once after a short wait; if it fails again, tell the user.'], "only a named refusal is definite");
});

test("a signed batch whose refusal is cut asks for no new sign-in, a single operation still does", async () => {
  // GIVEN a 401 whose JSON body ends midway.
  const bridge = createBridge("https://brewpage.app", "fixture-service", "fixture-account", async () => json('{"saved":[', 401));
  // WHEN a batch and a single operation get it.
  const batch = await bridge.call("write_page_data", { namespace: "public", id, collection: "menu", docs });
  const single = await bridge.call("delete_publication", { kind: "html", namespace: "public", id });
  // THEN the batch outcome is unknown, as items before the refusal may be saved.
  assert.deepEqual([batch, single].map(({ status, data }) => ({ status, data })), [
    { status: 502, data: { code: "bridge_outcome_unknown", message: "BrewPage did not return a usable response." } }, { status: 401, data: null }], "a cut refusal hides progress");
});

test("a local settings merge relays the hosted server's unknown outcome, never a refusal", async () => {
  // GIVEN a hosted server that could not confirm the merge.
  const content = [{ type: "text", text: "Applied: none\nUnconfirmed: state · WRITE_OUTCOME_UNKNOWN: No settings receipt was received." }];
  const bridge = createStdioBridge("https://brewpage.app", undefined, async () => Response.json({ id: 1, result: { isError: true, content } }));
  // WHEN the local server asks for it.
  const { status, data } = await bridge("merge_page_data", { ...signed, kind: "html", state: {} }, { proof: { ownerToken } });
  // THEN the outcome stays unknown here too.
  assert.deepEqual({ status, code: (data as { code: string }).code }, { status: 502, code: "merge_outcome_unknown" }, "an unknown merge is no refusal");
});

const CUT_READ = "(error): Unexpected end of JSON input\nNext: repeat the same call once; if it fails again, tell the user.";
const NO_DATA = "BrewPage returned no readable page data.";
const NO_LIST = "BrewPage returned no readable list.";
const thrown = (text: string) => `(error): ${text}\nNext: repeat the same call once; if it fails again, tell the user.`;
for (const [answer, body, rows] of [
  ["cut midway", '{"items":[', [
    ...[{}, { collection: "menu" }, { collection: "menu", countBy: "choice" }].flatMap((args) => [["read_page_data", { ...page, ...args }], ["get_page_data", { ...old, ...args }]] as const),
    ["list_domains", { ownerToken }], ["list_publications", { ownerToken }],
  ].map(([tool, args]) => [tool, args, `Failed to run ${tool} ${CUT_READ}`])],
  ["without its content", "{}", [
    ["read_page_data", page, NO_DATA], ["read_page_data", { ...page, collection: "menu" }, NO_LIST], ["read_page_data", { ...page, collection: "menu", countBy: "choice" }, NO_DATA],
    ["get_page_data", old, `Failed to run get_page_data ${thrown(NO_DATA)}`], ["get_page_data", { ...old, collection: "menu" }, `Failed to run get_page_data ${thrown(NO_LIST)}`],
    ["get_page_data", { ...old, collection: "menu", countBy: "choice" }, `Failed to run get_page_data ${thrown(NO_DATA)}`], ["list_domains", { ownerToken }, `Failed to run list_domains ${thrown(NO_LIST)}`],
  ]],
] as Array<[string, string, Array<[string, Args, string]>]>) {
  test(`a read answered 200 ${answer} is an error, never an empty result`, async (t) => {
    // GIVEN a complete HTTP answer whose JSON is not the promised content.
    const actual = await Promise.all(rows.map(async ([tool, args]) => {
      const server = createServer({ catalog: "both", fetch: async () => json(body) });
      const client = new Client({ name: "write-outcomes-test", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      t.after(async () => { await client.close(); await server.close(); });
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      // WHEN it is read.
      const result = await client.callTool({ name: tool, arguments: args }) as { isError?: boolean; content: Array<{ text: string }> };
      return [tool, args, { isError: result.isError, text: result.content[0].text }];
    }));
    // THEN no row reports nothing saved.
    assert.deepEqual(actual, rows.map(([tool, args, text]) => [tool, args, { isError: true, text }]), "an unreadable read is an error");
  });
}
