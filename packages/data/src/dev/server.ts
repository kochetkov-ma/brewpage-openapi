/// <reference types="node" />
// Dev server: one origin for the page, the visitor API (page-data-host.yaml), POST /_bp/lambda/v1/{name}, the viewer and its JSON API.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Json } from "./core.js";
import { DevError, refusal } from "./errors.js";
import { parseBody, who, type Project, type Visitor, type Who } from "./project.js";
import { ruleOf } from "./state-config.js";
import { bucketOf, KEY_RE, LIST_RE } from "./ops.js";
import { contentTypeOf, instant, item, type Entry } from "./store.js";
import { STATE_TEXTS, fill } from "./texts.js";
import { OWNER } from "./users.js";
import { SIGN_IN_HTML, VIEWER_HTML } from "./viewer.js";

export interface DevServer {
  /** `http://localhost:<port>/` */
  url: string;
  port: number;
  close(): Promise<void>;
}

/** Local paths F1's `?bp-local=dev` network path targets: the published page's own same-origin paths. */
export const DEV_PATHS = {
  state: "/_bp/state/v1",
  lambda: "/_bp/lambda/v1/",
  viewer: "/_bp/dev/",
  api: "/_bp/dev/api/",
  signIn: "/_bp/dev/sign-in",
} as const;

const COOKIE = "bp-dev-v";
const DEFAULT_VISITOR = "v:visitor-1";
const VISITOR_LIST_MAX = 100;
const LIST_BYTE_CAP = 1048576;
const USERS_BODY_BYTES = 65536;
const STATS_EVERY = 5;
const REASON: Record<number, string> = {
  400: "Bad Request", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 413: "Payload Too Large",
  422: "Unprocessable Entity", 429: "Too Many Requests", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout",
};
const ACTION: Record<number, string> = { 429: "rate_limited", 403: "unavailable" };

const unavailable = (): DevError => refusal("STATE_UNAVAILABLE", STATE_TEXTS.unavailable);
const invalid = (part: string, what: string): DevError => refusal("STATE_INVALID", fill(STATE_TEXTS.invalid, { part, what }));

/** Identity cookie value <-> visitor: `v:<name>` anonymous, `m:<name>` signed in, `u:<name>` user of users.json (URI-encoded), `owner` = the owner's session, `u:owner` = the owner signed in on the page. */
export function identity(value: string | undefined): Who | null {
  if (value === undefined) return null;
  if (value === "owner") return who({ name: "owner", owner: true });
  const user = /^u:([A-Za-z0-9_.!~*'()%-]{1,480})$/.exec(value);
  if (user !== null) {
    try {
      return who({ user: decodeURIComponent(user[1]) });
    } catch {
      return null;
    }
  }
  const m = /^([vm]):([A-Za-z0-9_.-]{1,40})$/.exec(value);
  if (m === null) return null;
  return m[1] === "m" ? who({ name: m[2], signedIn: true }) : who(m[2]);
}

const valueOf = (w: Who): string => (w.user ? `u:${encodeURIComponent(w.name)}` : w.owner ? "owner" : `${w.signedIn ? "m" : "v"}:${w.name}`);
export const identityValue = (v: Visitor): string => valueOf(who(v));

// The owner by sign-in only while signed in here; on a `signIn` page `X-BP-View: visitor` leaves the owner out (server StateHostHandler).
function callerOf(project: Project, req: IncomingMessage): Who | null {
  const w = identity(cookieOf(req));
  if (w === null || !w.owner) return w;
  const hidden = project.state.signIn !== null && req.headers["x-bp-view"] === "visitor";
  return hidden || (w.user && project.person(w) === null) ? { ...w, owner: false } : w;
}

const cookieOf = (req: IncomingMessage): string | undefined =>
  (req.headers.cookie ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
const setCookie = (res: ServerResponse, value: string): void => {
  res.setHeader("Set-Cookie", `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000`);
};

function readBody(req: IncomingMessage, max: number): Promise<Buffer | "too_large"> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) over = true;
      else parts.push(chunk);
    });
    req.on("end", () => resolve(over ? "too_large" : Buffer.concat(parts)));
    req.on("error", reject);
  });
}

function json(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin", ...headers });
  res.end(body);
}

/** ErrorResponse as the server writes it (GlobalExceptionHandler): status, error, message, timestamp, retry, result, code. */
export function errorBody(e: DevError): string {
  const status = e.status || 500;
  return JSON.stringify({
    status,
    error: REASON[status] ?? "Error",
    message: e.message,
    timestamp: new Date().toISOString(),
    ...(e.retryAfter !== null ? { retryAfterSeconds: e.retryAfter } : {}),
    result: { code: "failed", action: ACTION[status] ?? "rejected", reason: e.message },
    ...(e.serverCode !== null ? { code: e.serverCode } : {}),
  });
}

function fail(res: ServerResponse, e: unknown): void {
  const err = e instanceof DevError ? e : new DevError("error", (e as Error)?.message ?? String(e), 500, null);
  const headers: Record<string, string> = { "Cache-Control": "private, no-store" };
  if (err.retryAfter !== null) headers["Retry-After"] = String(err.retryAfter);
  json(res, err.status || 500, errorBody(err), headers);
}

// Visitor Doc (server StateHostHandler.doc): value as saved, byte for byte; [author] = the owner's all-view: visitor alias, on a `signIn` page also the person.
function docJson(e: Entry, caller: Who | null, author = ""): string {
  return `{"key":${JSON.stringify(e.key)},"id":${JSON.stringify(e.id)},"value":${e.raw},"version":${e.version},"mine":${caller !== null && e.visitor === caller.id}${author},"createdAt":"${instant(e.createdAt)}","updatedAt":"${instant(e.updatedAt)}"}`;
}

// Server listOrder: case, `_`, a leading `+` and padding ignored; absent or unknown -> -createdAt.
function orderOf(raw: string | null): string {
  const wanted = raw?.trim().replace(/^\+/, "").replaceAll("_", "").toLowerCase();
  return ["createdAt", "-createdAt", "updatedAt", "-updatedAt", "index", "-index"].find((o) => o.toLowerCase() === wanted) ?? "-createdAt";
}

function limitOf(raw: string | null): number {
  if (raw === null || raw.trim() === "") return 20;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw refusal("STATE_INVALID", fill(STATE_TEXTS.invalid, { part: "request", what: `limit must be a whole number from 1 to ${VISITOR_LIST_MAX}` }));
  return n < 1 ? 20 : n > VISITOR_LIST_MAX ? VISITOR_LIST_MAX : Math.trunc(n);
}

/** Starts the dev server for [project] on 127.0.0.1; `port` 0 = any free port. */
export async function startServer(project: Project, options: { port?: number } = {}): Promise<DevServer> {
  const server = createServer((req, res) => {
    handle(project, req, res).catch((e: unknown) => fail(res, e));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 8787, "127.0.0.1", () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  const url = `http://localhost:${port}/`;
  project.pageUrl = url;
  return {
    url,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function handle(project: Project, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (path === "/_bp/dev" || path === "/_bp/dev/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(VIEWER_HTML);
    return;
  }
  if (path === DEV_PATHS.signIn && project.state.signIn !== null) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(SIGN_IN_HTML);
    return;
  }
  if (path.startsWith("/_bp/dev/api/")) return devApi(project, req, res, path.slice("/_bp/dev/api/".length));
  if (path === "/_bp/state/v1" || path.startsWith("/_bp/state/v1/")) return visitorApi(project, req, res, url);
  if (path.startsWith("/_bp/lambda/")) return lambdaCall(project, req, res, path);
  if (path.startsWith("/_bp/")) return fail(res, unavailable());
  return serveMember(project, req, res, url);
}

// The page's members as published (L7): never lambda.js, state.json or .brewpage/; a navigation gets ?bp-local=dev once.
function serveMember(project: Project, req: IncomingMessage, res: ServerResponse, url: URL): void {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end();
    return;
  }
  let path: string;
  try {
    path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch {
    path = "\u0000";
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  if (!project.store.site.has(path) && project.store.site.has(`${path}/index.html`)) path += "/index.html";
  const bytes = project.store.site.get(path);
  if (bytes === undefined || path.split("/").includes("..")) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const type = contentTypeOf(path);
  const navigation = (req.headers["sec-fetch-mode"] === "navigate" || (req.headers.accept ?? "").includes("text/html")) && type === "text/html";
  if (navigation && !url.searchParams.has("bp-local")) {
    url.searchParams.set("bp-local", "dev");
    res.writeHead(302, { Location: url.pathname + url.search + url.hash });
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": type.startsWith("text/") || type === "application/json" ? `${type}; charset=utf-8` : type, "Cache-Control": "no-store" });
  res.end(req.method === "HEAD" ? undefined : bytes);
}

// Server StateRequestGate.crossOrigin: X-BP-State 1, Sec-Fetch-Site same-origin when sent, Origin equal on every non-GET.
function crossOrigin(req: IncomingMessage): boolean {
  if (req.headers["x-bp-state"] !== "1") return true;
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return true;
  return req.method !== "GET" && req.headers.origin !== `http://${req.headers.host}`;
}

async function visitorApi(project: Project, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const method = req.method ?? "GET";
  if (method === "OPTIONS" || crossOrigin(req)) return fail(res, refusal("STATE_CROSS_ORIGIN", STATE_TEXTS.crossOrigin));
  const rest = url.pathname === "/_bp/state/v1" ? "" : url.pathname.slice("/_bp/state/v1/".length);
  const cookie = cookieOf(req);
  const caller = callerOf(project, req);
  const role = caller?.owner === true ? "owner" : "visitor";
  if (rest === "") {
    if (method !== "GET" && method !== "POST") return fail(res, unavailable());
    let visitor = caller;
    if (method === "POST" && visitor === null) {
      setCookie(res, DEFAULT_VISITOR);
      visitor = identity(DEFAULT_VISITOR);
    }
    const saved = visitor !== null && [...project.store.lists.values()].some((l) => l.some((e) => e.visitor === visitor.id));
    const ping = { v: 1, visitor: visitor !== null, storageMaxBytes: project.state.maxDocBytes, role, statsEvery: STATS_EVERY, identity: visitor?.signedIn ? "account" : "anonymous", saved };
    if (project.state.signIn === null) return json(res, 200, JSON.stringify(ping));
    const person = project.person(visitor);
    const pageRole = role === "owner" || person === null ? role : person.grants.role ?? "user";
    return json(res, 200, JSON.stringify({ ...ping, role: pageRole, signIn: true, user: person }));
  }
  if (rest === "_session") {
    if (caller?.owner !== true) return fail(res, refusal("STATE_OWNER_REQUIRED", STATE_TEXTS.ownerRequired));
    return json(res, 200, JSON.stringify({ role: "owner", expiresIn: 3600 }));
  }
  // A `signIn` page: the SDK opens the local picker and signs out here; the picker itself sets the cookie, so no code is exchanged.
  if (project.state.signIn !== null && (rest === "_account/start" && method === "POST" || rest === "_account" && method === "DELETE")) {
    if (caller === null) return fail(res, refusal("STATE_COOKIE_REQUIRED", STATE_TEXTS.unavailable));
    if (method === "POST") {
      const url = `http://${req.headers.host}${DEV_PATHS.signIn}?return=${encodeURIComponent(String(req.headers["x-bp-return"] ?? "/"))}`;
      return json(res, 200, JSON.stringify({ url, expiresIn: 1800 }));
    }
    setCookie(res, DEFAULT_VISITOR);
    res.writeHead(204, { "Cross-Origin-Resource-Policy": "same-origin" });
    res.end();
    return;
  }
  if (rest === "_users" || rest.startsWith("_users/")) return pageUsers(project, req, res, url, rest.slice("_users/".length), caller);
  // Without `signIn` a signed-in visitor comes only from the viewer's switch.
  if (rest === "_account" || rest.startsWith("_account/")) return fail(res, unavailable());
  const segments = rest.split("/");
  if (segments.some((s) => s.includes("%"))) return fail(res, invalid("request", "the path holds a percent sign"));
  const list = segments[0];
  if (list !== "_storage" && !LIST_RE.test(list)) return fail(res, invalid("list name", "use 1-32 lowercase letters, digits, - or _, starting with a letter"));
  const rule = ruleOf(project.state, list);
  if (segments.length === 1 && method === "GET") return listEntries(project, res, url, list, caller);
  if (segments.length === 2 && segments[1] === "_stats" && method === "GET") return stats(project, res, url, list, caller);
  if (segments[1] === "_files") return fail(res, refusal("STATE_FILES_OFF", STATE_TEXTS.filesOff));
  if (segments.length === 3 && segments[1] === "_id" && method === "DELETE") {
    if (role !== "owner") return fail(res, refusal("STATE_OWNER_REQUIRED", STATE_TEXTS.ownerRequired));
    if (!project.store.remove(list, (e) => e.id === segments[2])) return fail(res, refusal("STATE_NOT_FOUND", STATE_TEXTS.notFound));
    res.writeHead(204, { "Cross-Origin-Resource-Policy": "same-origin" });
    res.end();
    return;
  }
  if (segments.length !== 2) return fail(res, segments.length === 1 ? invalid("request", "an entry name is missing") : unavailable());
  const key = segments[1];
  if (!KEY_RE.test(key)) return fail(res, invalid("entry name", "use 1-128 letters, digits, '.', - or _, not starting with _"));
  if (method === "GET") {
    const writer = rule.write === "author" && project.mayRead(list, caller) ? null : caller?.id;
    if (writer === undefined) return fail(res, refusal("STATE_NOT_FOUND", STATE_TEXTS.notFound));
    const found = project.store.find(list, writer, key);
    if (found === undefined) return fail(res, refusal("STATE_NOT_FOUND", STATE_TEXTS.notFound));
    return json(res, 200, docJson(found, caller), { ETag: `"${found.version}"` });
  }
  if (method !== "PUT" && method !== "DELETE") return fail(res, unavailable());
  if (caller === null) return fail(res, refusal("STATE_COOKIE_REQUIRED", STATE_TEXTS.unavailable));
  if (method === "DELETE") {
    project.mayWrite(list, caller);
    if (!project.store.remove(list, (e) => e.visitor === caller.id && e.key === key)) return fail(res, refusal("STATE_NOT_FOUND", STATE_TEXTS.notFound));
    res.writeHead(204, { "Cross-Origin-Resource-Policy": "same-origin" });
    res.end();
    return;
  }
  // Server StateService.put: names, If-Match, the access decision, then the body.
  const ifMatch = ifMatchOf(req.headers["if-match"]);
  project.mayWrite(list, caller);
  const body = await readBody(req, project.state.maxDocBytes);
  if (body === "too_large") return fail(res, refusal("STATE_TOO_LARGE", STATE_TEXTS.tooLarge));
  const raw = parseBody(body);
  const saved = await project.save(list, key, raw, caller, ifMatch);
  saved.after.catch(() => undefined);
  const e = saved.entry;
  setCookie(res, cookie as string);
  return json(res, 200, JSON.stringify({ key: e.key, id: e.id, version: e.version, createdAt: instant(e.createdAt), updatedAt: instant(e.updatedAt) }), { ETag: `"${e.version}"` });
}

// People of the page for its owner signed in on it (server `_users` host routes): list, add, change, delete.
async function pageUsers(project: Project, req: IncomingMessage, res: ServerResponse, url: URL, id: string, caller: Who | null): Promise<void> {
  const { people } = project;
  const method = req.method ?? "GET";
  const known = url.pathname.endsWith("/_users") ? ["GET", "POST"] : ["PATCH", "DELETE"];
  if (people === null || !known.includes(method)) return fail(res, unavailable());
  if (caller === null) return fail(res, refusal("STATE_COOKIE_REQUIRED", STATE_TEXTS.unavailable));
  if (!caller.owner || project.person(caller) === null) return fail(res, refusal("STATE_OWNER_REQUIRED", STATE_TEXTS.ownerRequired));
  if (method === "GET") return json(res, 200, JSON.stringify(people.list(url.searchParams)));
  if (method === "DELETE") {
    people.remove(id);
    res.writeHead(204, { "Cross-Origin-Resource-Policy": "same-origin" });
    res.end();
    return;
  }
  const raw = await readBody(req, USERS_BODY_BYTES);
  if (raw === "too_large") return fail(res, refusal("STATE_TOO_LARGE", STATE_TEXTS.tooLarge));
  const body = usersBody(raw);
  return json(res, 200, JSON.stringify(method === "POST" ? people.add(body) : people.change(id, body)));
}

// Server StateOwnerUsers.tree: no body reads as no object, a byte order mark is skipped, texts are checked per field.
function usersBody(raw: Buffer): Json {
  if (raw.length === 0) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) as Json;
  } catch {
    throw invalid("request", "it is not valid JSON");
  }
}

// Server StateService.ifMatch: 3, "3", W/"3" or *; anything else 400.
function ifMatchOf(raw: string | string[] | undefined): number | "*" | null {
  if (raw === undefined) return null;
  const text = String(raw).trim();
  const tag = text.length > 2 && text.toUpperCase().startsWith("W/") ? text.slice(2) : text;
  if (tag === "*") return "*";
  const m = /^"?(\d{1,9})"?$/.exec(tag);
  if (m === null) throw invalid("request", "If-Match must be a version number");
  return Number(m[1]);
}

function listEntries(project: Project, res: ServerResponse, url: URL, list: string, caller: Who | null): void {
  const rule = ruleOf(project.state, list);
  const all = url.searchParams.get("scope")?.trim().toLowerCase() === "all";
  const owner = all && caller?.owner === true && list !== "_storage";
  const limit = limitOf(url.searchParams.get("limit"));
  const order = orderOf(url.searchParams.get("order"));
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null && cursor !== "" && !/^\d{1,9}$/.test(cursor)) throw invalid("request", "the cursor is not valid");
  const start = cursor === null || cursor === "" ? 0 : Number(cursor);
  const entries = project.store.lists.get(list) ?? [];
  const own = caller === null ? [] : entries.filter((e) => e.visitor === caller.id);
  const scoped = owner ? entries
    : !project.mayRead(list, caller) ? own
      : rule.write === "author" ? entries.filter((e) => e.visitor === null)
        : rule.mode === "shared" ? entries : own;
  const field = order.replace(/^-/, "");
  const key = (e: Entry): number => (field === "updatedAt" ? e.updatedAt : field === "index" ? (e.sortNum ?? Number.NEGATIVE_INFINITY) : e.createdAt);
  const sorted = [...scoped].sort((x, y) => key(x) - key(y) || x.seq - y.seq);
  if (order.startsWith("-")) sorted.reverse();
  const slice = sorted.slice(start, start + limit);
  let before = 0;
  const kept = slice.filter((e) => {
    const ok = before <= LIST_BYTE_CAP;
    before += Buffer.byteLength(e.raw, "utf8");
    return ok;
  });
  const next = kept.length < slice.length ? String(start + kept.length) : start + limit < sorted.length ? String(start + limit) : null;
  const writers = owner && project.people !== null ? project.writers() : null;
  const author = (e: Entry): string =>
    `,"visitor":${JSON.stringify(e.visitor?.slice(2, 8) ?? null)}${writers === null ? "" : `,"user":${JSON.stringify(writers.get(e.visitor ?? "") ?? null)}`}`;
  const items = kept.map((e) => docJson(e, caller, owner ? author(e) : "")).join(",");
  json(res, 200, `{"items":[${items}],"next":${JSON.stringify(next)}${all ? `,"role":"${caller?.owner ? "owner" : "visitor"}"` : ""}}`);
}

function stats(project: Project, res: ServerResponse, url: URL, list: string, caller: Who | null): void {
  const rule = ruleOf(project.state, list);
  const raw = url.searchParams.get("countBy")?.trim();
  const field = raw !== undefined && raw !== "" && (Object.hasOwn(rule.choices, raw) || !/^(null|undefined)$/i.test(raw)) ? raw : null;
  const choices = field === null ? null : rule.declared ? rule.choices[field] : undefined;
  if (field !== null && choices === undefined) throw invalid("request", "countBy works only on a field with declared choices");
  const scope = rule.declared && project.mayRead(list, caller) ? "all" : "own";
  const entries = (project.store.lists.get(list) ?? []).filter((e) => scope === "all" || (caller !== null && e.visitor === caller.id));
  if (field === null || choices === null || choices === undefined) return json(res, 200, JSON.stringify({ count: entries.length, scope }));
  const counts: Record<string, number> = {};
  for (const c of choices) counts[c] = 0;
  let other = 0;
  for (const e of entries) {
    const b = bucketOf(e.raw, field);
    if (b !== null && choices.includes(b)) counts[b]++;
    else other++;
  }
  counts.other = other;
  json(res, 200, JSON.stringify({ count: entries.length, scope, countBy: { field, counts } }));
}

async function lambdaCall(project: Project, req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  if (req.method === "OPTIONS") return fail(res, refusal("STATE_CROSS_ORIGIN", STATE_TEXTS.crossOrigin));
  if (req.method !== "POST") return fail(res, unavailable());
  if (crossOrigin(req)) return fail(res, refusal("STATE_CROSS_ORIGIN", STATE_TEXTS.crossOrigin));
  const name = /^\/_bp\/lambda\/v1\/([a-z][A-Za-z0-9_]{0,31})$/.exec(path)?.[1];
  if (name === undefined) return fail(res, unavailable());
  const caller = callerOf(project, req);
  if (caller === null) return fail(res, refusal("STATE_COOKIE_REQUIRED", STATE_TEXTS.unavailable));
  const body = await readBody(req, 16384);
  const answer = await project.call(name, body === "too_large" ? Buffer.alloc(16385) : body, caller);
  json(res, 200, JSON.stringify(answer), { "Content-Security-Policy": "sandbox; default-src 'none'" });
}

// Viewer JSON API: the same data the viewer shows, for curl-only assistants; `as` = a Visitor, else this browser's identity.
async function devApi(project: Project, req: IncomingMessage, res: ServerResponse, route: string): Promise<void> {
  const ok = (body: unknown): void => json(res, 200, JSON.stringify(body));
  const current = callerOf(project, req) ?? (identity(DEFAULT_VISITOR) as Who);
  if (req.method === "GET") {
    switch (route) {
      case "state":
        return ok({
          page: { url: project.pageUrl, kind: project.kind }, handlers: project.handlers, endpoints: project.endpoints, as: valueOf(current),
          ...(project.state.signIn === null ? {} : { signIn: project.state.signIn, users: project.users() }),
        });
      case "entries": {
        const writers = project.people === null ? null : project.writers();
        const shown = (e: Entry): object => (writers === null ? item(e) : { ...item(e), user: writers.get(e.visitor ?? "") ?? null });
        return ok(Object.fromEntries([...new Set([...project.state.rules.keys(), ...project.store.lists.keys()])].sort().map((l) => [l, (project.store.lists.get(l) ?? []).map(shown)])));
      }
      case "comments":
        return ok(project.store.liveComments());
      case "notices":
        return ok(project.store.notices);
      case "runs":
        return ok(project.runs());
      case "logs":
        return ok(project.runs().flatMap((r) => r.logs));
      case "site":
        return ok({ members: [...project.store.site].map(([path, b]) => ({ path, contentType: contentTypeOf(path), sizeBytes: b.byteLength })), excluded: project.excluded });
      default:
        return fail(res, unavailable());
    }
  }
  if (req.method !== "POST") return fail(res, unavailable());
  const raw = await readBody(req, 1048576);
  if (raw === "too_large") return fail(res, refusal("STATE_TOO_LARGE", STATE_TEXTS.tooLarge));
  let input: { [key: string]: Json } = {};
  try {
    input = raw.length === 0 ? {} : (JSON.parse(raw.toString("utf8")) as { [key: string]: Json });
  } catch {
    return fail(res, invalid("request", "it is not valid JSON"));
  }
  const as = input.as === undefined ? current : project.caller(input.as as Visitor);
  switch (route) {
    case "entry": {
      const key = typeof input.key === "string" && input.key !== "" ? input.key : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[b % 62]).join("");
      const saved = await project.save(String(input.list ?? ""), key, parseBody(Buffer.from(JSON.stringify(input.value ?? null), "utf8")), as);
      await saved.after;
      return ok({ id: saved.entry.id, key: saved.entry.key, version: saved.entry.version });
    }
    case "comment": {
      const { comment, after } = await project.comment(String(input.text ?? ""), as, typeof input.parentId === "string" && input.parentId !== "" ? input.parentId : null);
      await after;
      return ok(comment);
    }
    case "call":
      return ok(await project.call(String(input.name ?? ""), Buffer.from(JSON.stringify(input.body ?? null), "utf8"), as));
    case "as": {
      const v = input.visitor;
      if (typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.user === "string") {
        const user = valueOf(project.caller({ user: v.user }));
        setCookie(res, user);
        return ok({ as: user });
      }
      const value = typeof v === "string" || (typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.name === "string") ? identityValue(v as Visitor) : "";
      if (identity(value) === null) return fail(res, invalid("request", "visitor must be a name of 1-40 letters, digits, ., _ or -"));
      setCookie(res, value);
      return ok({ as: value });
    }
    // The picker's one call, a whole sign-in; a refusal leaves this browser as it was.
    case "sign-in": {
      const user = String(input.user ?? "");
      const person = await project.signIn(user, current);
      setCookie(res, valueOf(who({ user })));
      return ok({ user: person as unknown as Json, role: user === OWNER ? OWNER : (person.grants.role ?? "user") });
    }
    case "reset":
      project.store.reset();
      project.clearRuns();
      return ok({ reset: true });
    default:
      return fail(res, unavailable());
  }
}
