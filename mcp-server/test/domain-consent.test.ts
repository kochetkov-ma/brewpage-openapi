import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer, type ServerOptions } from "../src/tools.js";

const hostname = "www.example.org";
const NEW = { type: "html", namespace: "quiet-word", id: "DEMO123457" };
const OTHER = { type: "html", namespace: "quiet-word", id: "DEMO123458" };
const issued = { ownerToken: "issued-owner-token", manageUrl: "https://brewpage.app/manage/html/quiet-word/DEMO123457#k=fixture" };
const RECORDS = [{ type: "TXT", host: "_brewpage.www", value: "bp-verify=held" }, { type: "CNAME", host: "www", value: "target.invalid" }];
const FREE = { text: "Add these two records.", action: "check", records: ["TXT", "CNAME"] };
const RISK = "Connecting this address to BrewPage could take the current site offline.";
/** Cloudflare with the TXT record in place: the server's sentence names the CNAME target. */
const PROXY = { code: "PROXY", text: "In Cloudflare, select DNS only if www already points to target.invalid.", parts: [{ t: "target.invalid", code: true }], action: "check", records: ["TXT", "CNAME"],
  way: { label: "Connect this address", text: "The current site stops." }, mail: true, alternative: { hostname: "page.example.org" } };
const IN_USE = { text: "This address is already in use.", action: "change", records: ["TXT", "CNAME"], way: { label: "Connect it anyway", text: "The current site stops." },
  alternative: { hostname: "page.example.org" } };
/** In use, with no safe way to connect it. */
const NO_WAY = { text: "This address receives email.", action: "change", records: [], alternative: IN_USE.alternative };

type Args = Record<string, unknown>;
type Hint = Record<string, unknown>;
interface World { shows?: typeof NEW; hint?: Hint; lost?: true; moved?: true; unsaved?: true }
const OWN_LINK = "https://demo123457.brewpage.app/";
const BEFORE = { deliveryMode: "path", effectiveDeliveryMode: "path", deliveryModeMatched: true, deliveryNotice: "Stays on its path.", hostingVersion: 1 };

/** BrewPage's own rules: a create with `domain` and an attach without `move:false` take the hostname at once. */
async function run(t: TestContext, name: string, args: Args, signed: boolean, world: World) {
  let shows = world.shows;
  const item = () => ({ hostname, status: "pending_dns", records: RECORDS, hint: world.hint ?? FREE, nextStep: "Next. Add target.invalid.", provider: "cloudflare",
    attachedTo: world.moved && shows ? { ...shows, type: shows.type === "html" ? "site" : "html", link: OWN_LINK } : shows, ...(world.moved ? { deliveryModeChanged: true } : {}) });
  const created = (body: Args, domain: unknown) => {
    if (domain) shows = NEW;
    return { status: 201, data: { ...NEW, kind: body.kind ?? "html", link: "https://brewpage.app/quiet-word/DEMO123457", isOwner: true, ...(world.moved ? BEFORE : {}), ...(domain ? { customDomain: item() } : {}), ...(signed ? {} : issued) } };
  };
  const attach = (target: typeof NEW, move: unknown, asked: unknown) => {
    if (asked !== hostname) return { status: 400, data: { code: "INVALID_HOSTNAME", message: "Send a bare hostname." } };
    if (world.lost) throw new TypeError("fetch failed");
    if (move === false && shows && shows.id !== target.id) return { status: 409, data: { code: "DOMAIN_ATTACHED", message: "Send the request without `move: false`.", attachedTitle: "Trip notes" } };
    shows = target;
    return { status: 201, data: item() };
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const [, , group, type, namespace, id, last] = url.pathname.split("/");
    if (init?.method === "POST" && (group === "html" || group === "sites") && !type) {
      const { data, status } = created({ kind: group === "html" ? "html" : "site" }, url.searchParams.get("domain"));
      return Response.json(data, { status });
    }
    if (init?.method === "PUT" && last === "domain") {
      const { move, hostname: asked } = JSON.parse(String(init.body));
      const { data, status } = attach({ type, namespace, id }, move, asked);
      return Response.json(data, { status });
    }
    return Response.json(url.pathname === "/api/domains" && init?.method !== "POST" ? { limit: 5, used: 1, items: [item()] } : item());
  };
  const bridge = async (operation: string, sent: Args) => {
    if (world.unsaved) throw new TypeError("fetch failed");
    const { status, data } = operation === "publish" ? created(sent, sent.domain)
      : sent.action === "attach" ? attach({ type: String(sent.kind), namespace: String(sent.namespace), id: String(sent.id) }, sent.move, sent.hostname)
      : { status: 200, data: sent.action === "list" ? { limit: 5, used: 1, items: [item()] } : item() };
    return { ok: status < 400, status, data, headers: new Headers() };
  };
  const server = createServer({ catalog: "both", fetch, authority: signed ? "account" : "unsigned", bridge } as unknown as ServerOptions);
  const client = new Client({ name: "domain-consent-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => { await client.close(); await server.close(); });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const { isError = false, content } = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text: string }> };
  return { isError, text: content[0].text, shows };
}

const files = [{ path: "index.html", content: "<h1>x</h1>" }];
/** Every tool that takes `domain`, by token and by account. */
const CREATES: Array<[string, Args, boolean]> = [
  ["publish", { content: "<h1>x</h1>" }, false], ["publish", { kind: "site", files }, false], ["publish", { content: "<h1>x</h1>" }, true], ["publish", { kind: "site", files }, true],
  ["publish_html", { content: "<h1>x</h1>" }, false], ["publish_html", { files }, false],
  ["publish_html", { content: "<h1>x</h1>" }, true], ["publish_html", { content: "<h1>x</h1>", showTopBar: false }, true],
];
const FATE: Record<string, { world: World; shows?: string; says: string }> = {
  "shows another publication": { world: { shows: OTHER }, shows: OTHER.id, says: 'Ask the user whether to move it here from "Trip notes"; only after a yes' },
  "is free": { world: {}, shows: NEW.id, says: "bp-verify=held" },
  "loses its answer": { world: { lost: true }, shows: undefined, says: "WRITE_OUTCOME_UNKNOWN" },
};

for (const [fate, { world, shows, says }] of Object.entries(FATE)) {
  test(`a publish with a domain that ${fate} keeps its receipt and moves nothing unasked`, async (t) => {
    // GIVEN a hostname in that state.
    // WHEN each tool that takes `domain` publishes with it.
    const actual = await Promise.all(CREATES.map(async ([name, args, signed]) => {
      const { isError, text, shows: after } = await run(t, name, { ...args, domain: hostname }, signed, world);
      const kept = ["https://brewpage.app/quiet-word/DEMO123457", ...(signed ? [] : Object.values(issued))].every((value) => text.includes(value));
      return { name, args, signed, isError, kept, says: text.includes(says), contradicts: text.includes("without `move: false`"), shows: after?.id };
    }));
    // THEN the publication and its private values are answered and the hostname is where it belongs.
    assert.deepEqual(actual, CREATES.map(([name, args, signed]) => ({ name, args, signed, isError: false, kept: true, says: true, contradicts: false, shows })),
      "a create never takes a hostname and never loses its receipt");
  });
}

test("a domain that moves a new page to its own address leaves no older delivery fact, whatever type BrewPage corrects", async (t) => {
  // GIVEN a pasted hostname and an attach that answers the page's stored type and its new address.
  const calls = [...CREATES.map(([name, args, signed]) => [name, { ...args, domain: `  ${hostname} ` }, signed] as const),
    ["domains", { ...page, action: "attach", hostname, ownerToken: "owner" }, false] as const, ["set_domain", { ...old, hostname, ownerToken: "owner" }, false] as const];
  // WHEN each tool publishes with it or attaches it.
  const actual = await Promise.all(calls.map(async ([name, args, signed]) => {
    const { isError, text } = await run(t, name, args, signed, { moved: true });
    return { name, args, isError, own: text.includes(OWN_LINK), records: text.includes("bp-verify=held"), stale: Object.keys(BEFORE).filter((field) => new RegExp(`\\b${field}\\b`).test(text)), notice: text.includes(BEFORE.deliveryNotice) };
  }));
  // THEN it is a success with the new link alone.
  assert.deepEqual(actual, calls.map(([name, args]) => ({ name, args, isError: false, own: true, records: true, stale: [], notice: false })), "the receipt describes the page after the attach");
});

const CURRENT_NAMES = /\bdomains(?: \{|\(action)|\b(?:read|list)_publications?\b|\bread_page_data\b|\bpublication_settings\b/;
test("a signed call of an older tool names only older tools in its next steps", async (t) => {
  // GIVEN each domain answer that asks for a further call, and other writes whose answer is lost.
  const rows = [
    ...CREATES.filter(([name, , signed]) => signed && name === "publish_html").flatMap(([name, args]) => [
      [name, { ...args, domain: hostname }, { hint: IN_USE }, `list_domains ${JSON.stringify({ ...old, hostname, acceptInUse: true })}`], [name, { ...args, domain: hostname }, { shows: OTHER }, "call set_domain for this publication with move:true"],
      [name, { ...args, domain: hostname }, { lost: true }, "with list_domains before"], [name, { ...args, domain: "x.example.org" }, {}, "set_domain connects it later"]] as const),
    ["set_domain", { ...old, hostname }, { hint: IN_USE }, `list_domains ${JSON.stringify({ ...old, hostname, acceptInUse: true })}`] as const,
    ["set_domain", { ...old, hostname }, { lost: true }, "with list_domains before"] as const,
    ["publish_json", { json: {} }, { unsaved: true }, "get_page shows this publication, search_gallery with mine=true your own ones"] as const,
    ["make_private", { ...old, namespace: "public" }, { unsaved: true }, "with get_page, or its new address with search_gallery mine=true"] as const,
    ["set_page_data", { namespace: NEW.namespace, id: NEW.id, collection: "menu", docs: [{ key: "a", value: 1 }] }, { unsaved: true }, "with get_page_data before"] as const,
  ];
  // WHEN it runs on an account connection.
  const actual = await Promise.all(rows.map(async ([name, args, world, next]) => {
    const { text } = await run(t, name, args, true, world);
    return { name, args, next: text.includes(next), current: CURRENT_NAMES.exec(text)?.[0] };
  }));
  // THEN every step is a tool of that catalog.
  assert.deepEqual(actual, rows.map(([name, args]) => ({ name, args, next: true, current: undefined })), "a client limited to its listed tools can follow");
});

const page = { kind: "html", namespace: NEW.namespace, id: NEW.id };
const old = { type: "html", namespace: NEW.namespace, id: NEW.id };
/** Every call that shows a domain: [tool, arguments, signed]. */
const SHOWN: Array<[string, Args, boolean]> = [
  ...[false, true].flatMap((signed) => [["attach", { ...page, hostname }], ["get", { hostname }], ["check", { hostname }], ["list", {}]]
    .map(([action, args]) => ["domains", { action, ...(args as Args), ...(signed ? {} : { ownerToken: "owner" }) }, signed] as [string, Args, boolean])),
  ["domains", { action: "add", hostname, ownerToken: "owner" }, false],
  ["set_domain", { ...old, hostname, ownerToken: "owner" }, false], ["set_domain", { ...old, hostname }, true],
  ["list_domains", { hostname, ownerToken: "owner" }, false], ["list_domains", { ownerToken: "owner" }, false], ["check_domain", { hostname, ownerToken: "owner" }, false],
  ...CREATES.map(([name, args, signed]) => [name, { ...args, domain: hostname }, signed] as [string, Args, boolean]),
];
const ACCEPTED: Array<[string, Args, boolean]> = [
  ["domains", { action: "get", hostname, acceptInUse: true, ownerToken: "owner" }, false], ["domains", { action: "get", ...page, acceptInUse: true }, true],
  ["list_domains", { hostname, acceptInUse: true, ownerToken: "owner" }, false], ["list_domains", { ...old, acceptInUse: true }, true],
  ["domains", { action: "get", ...page, hostname, acceptInUse: true, ownerToken: "owner" }, false], ["domains", { action: "get", ...page, hostname, acceptInUse: true }, true],
  ["list_domains", { ...old, hostname, acceptInUse: true, ownerToken: "owner" }, false], ["list_domains", { ...old, hostname, acceptInUse: true }, true],
];

test("adding a hostname together with a page points to attach, never to another token", async (t) => {
  // GIVEN the page as its link and as its address.
  const rows = [{ link: "https://brewpage.app/quiet-word/DEMO123457" }, page];
  // WHEN `add` is asked for it.
  const actual = await Promise.all(rows.map(async (sent) => (await run(t, "domains", { action: "add", hostname, ownerToken: "owner", ...sent }, false, {})).text));
  // THEN the refusal keeps the page in the next call.
  assert.deepEqual(actual, rows.map(() => 'Failed to add custom domain (refused): The address does not match the action.\nNext: To connect this page use action "attach" with the same hostname and page.'), "the page is not dropped");
});

/** The yes was given for a hostname this publication no longer has. */
const REPLACED = ACCEPTED.slice(-4).map(([name, args, signed]) => [name, { ...args, hostname: "before.example.org" }, signed] as [string, Args, boolean]);

for (const [state, hint, rows, expected, said] of [
  ["free", FREE, SHOWN, { records: true, warned: false, another: false }, FREE.text],
  ["in use", IN_USE, SHOWN, { records: false, warned: true, another: true }, RISK],
  ["in use behind a proxy", PROXY, SHOWN, { records: false, warned: true, another: true }, `${RISK} It could also stop email from reaching ${hostname}.`],
  ["in use, accepted for the hostname before it", PROXY, REPLACED, { records: false, warned: true, another: true }, RISK],
  ["in use and accepted by the user", IN_USE, ACCEPTED, { records: true, warned: true, another: true }, `${IN_USE.text} ${IN_USE.way.text}`],
  ["in use without a safe way", NO_WAY, [...SHOWN, ...ACCEPTED], { records: false, warned: true, another: true }, NO_WAY.text],
] as const) {
  test(`the DNS records of a hostname that is ${state} are ${expected.records ? "given" : "held back"}`, async (t) => {
    // GIVEN BrewPage's answer for that hostname, always with every record row.
    // WHEN each call that shows a domain runs.
    const actual = await Promise.all(rows.map(async ([name, args, signed]) => {
      const { isError, text } = await run(t, name, args, signed, { hint });
      const at = (part: string) => text.indexOf(part);
      const first = Math.min(...["bp-verify=held", '"nextStep"', "Next: Next."].map(at).filter((index) => index >= 0));
      const leads = (part: string) => at(part) >= 0 && at(part) < first;
      return { name, args, isError, records: RECORDS.every(({ value }) => text.includes(value)), any: RECORDS.some(({ value }) => text.includes(value)),
        warned: leads(`For the user, about ${hostname}: ${said}`), another: leads("page.example.org. Offer another hostname first.") };
    }));
    // THEN the warning and another hostname come first, and the values only with consent.
    assert.deepEqual(actual, rows.map(([name, args]) => ({ name, args, isError: false, any: expected.records, ...expected })), "records follow the user's consent");
  });
}
