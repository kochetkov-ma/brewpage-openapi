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
const IN_USE = { text: "This address is already in use.", action: "change", records: ["TXT", "CNAME"], way: { label: "Connect it anyway", text: "The current site stops." },
  alternative: { hostname: "page.example.org" } };
/** In use, with no safe way to connect it. */
const NO_WAY = { text: "This address receives email.", action: "change", records: [], alternative: IN_USE.alternative };

type Args = Record<string, unknown>;
type Hint = Record<string, unknown>;
interface World { shows?: typeof NEW; hint?: Hint; lost?: true }

/** BrewPage's own rules: a create with `domain` and an attach without `move:false` take the hostname at once. */
async function run(t: TestContext, name: string, args: Args, signed: boolean, world: World) {
  let shows = world.shows;
  const item = () => ({ hostname, status: "pending_dns", records: RECORDS, hint: world.hint ?? FREE, nextStep: "Next.", attachedTo: shows });
  const created = (body: Args, domain: unknown) => {
    if (domain) shows = NEW;
    return { status: 201, data: { ...NEW, kind: body.kind ?? "html", link: "https://brewpage.app/quiet-word/DEMO123457", isOwner: true, ...(domain ? { customDomain: item() } : {}), ...(signed ? {} : issued) } };
  };
  const attach = (target: typeof NEW, move: unknown) => {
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
      const { data, status } = attach({ type, namespace, id }, JSON.parse(String(init.body)).move);
      return Response.json(data, { status });
    }
    return Response.json(url.pathname === "/api/domains" && init?.method !== "POST" ? { limit: 5, used: 1, items: [item()] } : item());
  };
  const bridge = async (operation: string, sent: Args) => {
    const { status, data } = operation === "publish" ? created(sent, sent.domain)
      : sent.action === "attach" ? attach({ type: String(sent.kind), namespace: String(sent.namespace), id: String(sent.id) }, sent.move)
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
];

for (const [state, hint, rows, expected] of [
  ["free", FREE, SHOWN, { records: true, warned: false, another: false }],
  ["in use", IN_USE, SHOWN, { records: false, warned: true, another: true }],
  ["in use and accepted by the user", IN_USE, ACCEPTED, { records: true, warned: true, another: true }],
  ["in use without a safe way", NO_WAY, [...SHOWN, ...ACCEPTED], { records: false, warned: true, another: true }],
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
        warned: leads(`For the user, about ${hostname}: ${hint.text}`), another: leads("page.example.org. Offer another hostname first.") };
    }));
    // THEN the warning and another hostname come first, and the values only with consent.
    assert.deepEqual(actual, rows.map(([name, args]) => ({ name, args, isError: false, any: expected.records, ...expected })), "records follow the user's consent");
  });
}
