/// <reference types="node" />
// bp.* and fetch ops of one dev run over the memory store: 02-api semantics, per-trigger allowlist and per-run caps.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Json, Trigger } from "./core.js";
import { contentTypeOf as contentType, item, publicId, type Store } from "./store.js";
import { STATE_TEXTS, OP_TEXTS, fill } from "./texts.js";

export class OpError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type CollectionRule = { mode: "private" | "shared"; write: "visitors" | "author" | "accounts" };
export interface StateConfig {
  rules: Map<string, CollectionRule>;
  maxDocBytes: number;
}

export interface FetchStub {
  status?: number;
  statusText?: string;
  headers?: Record<string, string> | [string, string][];
  body?: Json;
}
export type FetchStubs = Record<string, FetchStub | ((request: FetchRequest) => FetchStub | Promise<FetchStub>)>;
export interface FetchRequest {
  url: string;
  method: string;
  headers: [string, string][];
  body: string | null;
}

export interface AccountPublication {
  type: string;
  namespace: string;
  id: string;
  title?: string | null;
  url?: string;
  createdAt?: string;
  expiresAt?: string | null;
  contentType?: string;
  text?: string;
  data?: Record<string, Record<string, Json>>;
}

export interface OpContext {
  store: Store;
  state: StateConfig;
  kind: "html" | "site";
  pageUrl: string;
  fetchStubs: FetchStubs;
  network: boolean;
  accountRead: boolean;
  account: AccountPublication[];
}

export interface CallRecord {
  op: string;
  args: Record<string, Json>;
  ok?: Json;
  error?: { code: string; message: string };
}

// Per-run caps by trigger: backend `app.lambda.run.{async,before-write,endpoint}.{fetches,data-writes,notices,site-writes}`.
export const RUN_CAPS: Record<Trigger, Record<"fetch" | "data" | "notify" | "site", number>> = {
  entry: { fetch: 5, data: 10, notify: 3, site: 2 },
  comment: { fetch: 5, data: 10, notify: 3, site: 2 },
  before_write: { fetch: 0, data: 0, notify: 0, site: 0 },
  endpoint: { fetch: 3, data: 10, notify: 3, site: 2 },
};
const CAP_OF: Record<string, "fetch" | "data" | "notify" | "site"> = {
  "data.set": "data",
  "data.create": "data",
  "data.add": "data",
  "data.remove": "data",
  "data.removeById": "data",
  "notify.owner": "notify",
  "site.write": "site",
};
const BEFORE_WRITE_OPS = new Set(["data.get", "data.list", "data.count"]);
const CALL_NAMES: Record<string, string> = { fetch: "fetch" };
const callName = (op: string): string => CALL_NAMES[op] ?? `bp.${op}`;

export const LIST_RE = /^[a-z][a-z0-9_-]{0,31}$/;
export const KEY_RE = /^(?!_)(?!\.{1,2}$)[A-Za-z0-9_.-]{1,128}$/;
const ORDERS = ["createdAt", "-createdAt", "updatedAt", "-updatedAt", "index", "-index"];
const MAX_DEPTH = 32;
const MAX_BASE64_RUN = 1024;
const DATA_URI = /(?<![a-z0-9+.-])data:(?:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?(?:;[a-z0-9!#$&^_.+=-]+)*,/i;
const ANSWER_MAX = 1048576;
const FETCH_BODY_MAX = 65536;
const FETCH_TIMEOUT_MS = 5000;
const FETCH_REDIRECTS = 3;
const DROPPED_HEADERS = /^(host|connection|transfer-encoding|te|upgrade|cookie|content-length|keep-alive|proxy-.*)$/i;
const SITE_WRITE_EXT = /\.(json|txt|csv)$/i;

const utf8 = (s: string): number => Buffer.byteLength(s, "utf8");
const chars = (s: string): number => [...s].length;
const keyOf = (args: Record<string, Json>, name: string): Json | undefined => (Object.hasOwn(args, name) ? args[name] : undefined);
const isObject = (v: Json | undefined): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);
const invalid = (call: string, what: string): OpError => new OpError("invalid_argument", fill(OP_TEXTS.option, { call, what }));

export function ruleOf(state: StateConfig, list: string): CollectionRule {
  return state.rules.get(list) ?? { mode: "private", write: "visitors" };
}

function depth(v: Json, d = 0): number {
  if (v === null || typeof v !== "object") return d;
  const kids = Array.isArray(v) ? v : Object.values(v);
  return kids.reduce<number>((m, k) => Math.max(m, depth(k, d + 1)), d + 1);
}

function longBase64Run(text: string): boolean {
  let run = 0;
  let padding = 0;
  for (const c of text) {
    if (/[A-Za-z0-9+/_-]/.test(c)) {
      if (padding > 0) {
        run = 0;
        padding = 0;
      }
      run++;
    } else if (c === "=" && run > 0 && padding < 2) {
      padding++;
      run++;
    } else {
      run = 0;
      padding = 0;
    }
    if (run > MAX_BASE64_RUN) return true;
  }
  return false;
}

/** Shared-list value check (brewpage-app StateValuePolicy): a base64 run over 1 KiB or a data: URI in any name or string. */
export function sharedRefuses(v: Json): boolean {
  if (typeof v === "string") return longBase64Run(v) || DATA_URI.test(v);
  if (v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some(sharedRefuses);
  return Object.entries(v).some(([k, x]) => sharedRefuses(k) || sharedRefuses(x));
}

/** Value rules every write meets: plain JSON, depth, the doc cap; shared lists also the value check. Returns the failed rule. */
export function valueProblem(state: StateConfig, list: string, value: Json | undefined): "invalid" | "too_large" | "refused" | null {
  if (value === undefined || depth(value) > MAX_DEPTH) return "invalid";
  if (utf8(JSON.stringify(value)) > state.maxDocBytes) return "too_large";
  if (ruleOf(state, list).mode === "shared" && sharedRefuses(value)) return "refused";
  return null;
}

function checkList(list: Json | undefined): string {
  if (typeof list !== "string" || !LIST_RE.test(list)) throw new OpError("invalid_argument", fill(OP_TEXTS.listName, { list: JSON.stringify(list ?? null) }));
  return list;
}

function checkKey(key: Json | undefined): string {
  if (typeof key !== "string" || !KEY_RE.test(key)) throw new OpError("invalid_argument", fill(OP_TEXTS.key, { key: JSON.stringify(key ?? null) }));
  return key;
}

function checkValue(ctx: OpContext, call: string, list: string, value: Json | undefined): Json {
  const problem = valueProblem(ctx.state, list, value);
  if (problem === "invalid") throw new OpError("invalid_argument", fill(OP_TEXTS.notJson, { call }));
  if (problem === "too_large") throw new OpError("too_large", STATE_TEXTS.tooLarge);
  if (problem === "refused") throw new OpError("refused", STATE_TEXTS.valueRefused);
  return value as Json;
}

function where(call: string, w: Json | undefined): [string, Json][] {
  if (w === undefined) return [];
  if (!isObject(w) || Object.keys(w).length > 3) throw invalid(call, "where must be an object of at most 3 fields");
  const pairs = Object.entries(w);
  if (pairs.some(([, v]) => !["string", "number", "boolean"].includes(typeof v))) throw invalid(call, "where values must be strings, numbers or booleans");
  return pairs;
}

function cursorOf(call: string, c: Json | undefined): number {
  if (c === undefined || c === null) return 0;
  if (typeof c !== "string" || !/^\d{1,9}$/.test(c)) throw invalid(call, "cursor must be the next value of the previous page");
  return Number(c);
}

function limitOf(call: string, l: Json | undefined, def: number, max: number): number {
  if (l === undefined) return def;
  if (!Number.isInteger(l) || (l as number) < 1 || (l as number) > max) throw invalid(call, `limit must be a whole number from 1 to ${max}`);
  return l as number;
}

function optionsOf(call: string, o: Json | undefined): { [key: string]: Json } {
  if (o === undefined || o === null) return {};
  if (!isObject(o)) throw invalid(call, "options must be an object");
  return o;
}

function filtered(ctx: OpContext, call: string, list: string, o: { [key: string]: Json }) {
  const pairs = where(call, o.where);
  const v = o.visitor;
  if (v !== undefined && !(v === "author" || (typeof v === "string" && /^v_[0-9a-f]{16}$/.test(v)))) throw invalid(call, 'visitor must be a v_ id or "author"');
  return ctx.store
    .entries(list)
    .filter((e) => v === undefined || e.visitor === (v === "author" ? null : v))
    .filter((e) => pairs.every(([k, x]) => isObject(e.value) && e.value[k] === x));
}

function page<T>(items: T[], start: number, limit: number): { items: T[]; next: string | null } {
  const slice = items.slice(start, start + limit);
  return { items: slice, next: start + limit < items.length ? String(start + limit) : null };
}

const randomKey = (): string => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => abc[b % 62]).join("");
};

// IPv4 literal ranges refused before connect (04-security F2, F3); dotted, integer, hex and octal forms all parse through URL.
const PRIVATE_V4: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24],
  [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];
const v4Private = (ip: string): boolean => {
  const n = ip.split(".").reduce((a, p) => a * 256 + Number(p), 0);
  return PRIVATE_V4.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
};
// IPv6: only global unicast 2000::/3 outside documentation, 6to4, Teredo and NAT64 prefixes is public (F4).
const v6Private = (ip: string): boolean => {
  const h = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (h.startsWith("::ffff:") || h === "::1" || h === "::") return true;
  const first = parseInt(h.split(":")[0] || "0", 16);
  if (first < 0x2000 || first > 0x3fff) return true;
  return /^(2001:0?db8:|2001:0{0,4}:|2002:|3fff:)/.test(h);
};
export const privateAddress = (ip: string): boolean => (isIP(ip) === 4 ? v4Private(ip) : v6Private(ip));

function refusedTarget(url: URL, pageHost: string): string | null {
  const raw = url.href;
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return fill(OP_TEXTS.fetchRefused, { url: raw });
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const nonPublic = isIP(host) !== 0 ? privateAddress(host) : !host.includes(".") || /\.(localhost|local|internal|lan|home|corp|test|invalid)$/.test(host);
  if (nonPublic) return fill(OP_TEXTS.fetchRefused, { url: raw });
  return host === pageHost ? fill(OP_TEXTS.fetchOwnHost, { url: raw }) : null;
}

const headerPairs = (h: FetchStub["headers"]): [string, string][] =>
  h === undefined ? [] : (Array.isArray(h) ? h : Object.entries(h)).map(([k, v]) => [k.toLowerCase(), String(v)]);

function answer(status: number, statusText: string, headers: [string, string][], url: string, redirected: boolean, body: string): Json {
  if (utf8(body) > ANSWER_MAX) throw new OpError("too_large", fill(OP_TEXTS.answerTooLarge, { bytes: ANSWER_MAX }));
  return { status, statusText, headers, url, redirected, body };
}

async function stubAnswer(stub: FetchStub, url: string): Promise<Json> {
  const headers = headerPairs(stub.headers);
  let body = "";
  if (typeof stub.body === "string") body = stub.body;
  else if (stub.body !== undefined) {
    body = JSON.stringify(stub.body);
    if (!headers.some(([k]) => k === "content-type")) headers.push(["content-type", "application/json"]);
  }
  return answer(stub.status ?? 200, stub.statusText ?? "", headers, url, false, body);
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (reader === undefined) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > ANSWER_MAX) {
      await reader.cancel();
      throw new OpError("too_large", fill(OP_TEXTS.answerTooLarge, { bytes: ANSWER_MAX }));
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}

// Real network (opt-in): every hop re-checked, names resolved and refused when any address is private (F5, F7).
async function networkFetch(req: FetchRequest, redirect: string, pageHost: string): Promise<Json> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let url = new URL(req.url);
  let method = req.method;
  let body = req.body;
  for (let hop = 0; ; hop++) {
    const refusal = refusedTarget(url, pageHost);
    if (refusal !== null) throw new OpError("not_allowed", refusal);
    if (isIP(url.hostname.replace(/^\[|\]$/g, "")) === 0) {
      const addresses = await lookup(url.hostname, { all: true }).catch((e: Error) => {
        throw new OpError("unavailable", fill(OP_TEXTS.fetchNetwork, { url: url.href, reason: e.message }));
      });
      if (addresses.some((a) => privateAddress(a.address))) throw new OpError("not_allowed", fill(OP_TEXTS.fetchRefused, { url: url.href }));
    }
    let res: Response;
    try {
      res = await fetch(url, { method, headers: req.headers, body, redirect: "manual", signal });
    } catch (e) {
      if ((e as Error).name === "TimeoutError") throw new OpError("timeout", fill(OP_TEXTS.fetchTimeout, { url: req.url }));
      throw new OpError("unavailable", fill(OP_TEXTS.fetchNetwork, { url: url.href, reason: (e as Error).message }));
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location !== null && redirect !== "manual") {
      await res.body?.cancel();
      if (redirect === "error") throw new OpError("not_allowed", fill(OP_TEXTS.fetchRedirects, { url: req.url }));
      if (hop >= FETCH_REDIRECTS) throw new OpError("not_allowed", fill(OP_TEXTS.fetchRedirects, { url: req.url }));
      url = new URL(location, url);
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
        method = "GET";
        body = null;
      }
      continue;
    }
    const text = await readCapped(res);
    return answer(res.status, res.statusText, [...res.headers], url.href, hop > 0, text);
  }
}

/** One run's op executor; every call (answer or error) is appended to `calls`. */
export function createOps(ctx: OpContext, trigger: Trigger, handler: string, calls: CallRecord[]): (op: string, args: Record<string, Json>) => Promise<Json> {
  const used = { fetch: 0, data: 0, notify: 0, site: 0 };
  const caps = RUN_CAPS[trigger];
  const page_ = new URL(ctx.pageUrl);
  const charge = (cap: keyof typeof used, name: string): void => {
    if (used[cap] >= caps[cap]) throw new OpError("quota", fill(OP_TEXTS.perRun, { op: name, max: caps[cap], handler }));
    used[cap]++;
  };

  const run = async (op: string, a: Record<string, Json>): Promise<Json> => {
    if (trigger === "before_write" && !BEFORE_WRITE_OPS.has(op)) throw new OpError("not_allowed", fill(OP_TEXTS.beforeWrite, { op: callName(op) }));
    const call = callName(op);
    // A capped call counts once its arguments passed, right before its effect.
    const spend = (): void => charge(CAP_OF[op], call);
    switch (op) {
      case "data.get": {
        const list = checkList(a.list);
        return ctx.store.find(list, null, checkKey(a.key))?.value ?? null;
      }
      case "data.list": {
        const list = checkList(a.list);
        const o = optionsOf(call, a.options);
        const order = o.order ?? "createdAt";
        if (typeof order !== "string" || !ORDERS.includes(order)) throw invalid(call, `order must be one of ${ORDERS.join(", ")}`);
        const limit = limitOf(call, o.limit, 20, 100);
        const start = cursorOf(call, o.cursor);
        const field = order.replace(/^-/, "") === "updatedAt" ? "updatedAt" : "createdAt";
        const sorted = filtered(ctx, call, list, o).sort((x, y) => (x[field] < y[field] ? -1 : x[field] > y[field] ? 1 : x.seq - y.seq));
        if (order.startsWith("-")) sorted.reverse();
        // One page holds at most 1 MiB of values; the rest moves to the next page.
        const out = page(sorted.map(item), start, limit);
        let bytes = 0;
        const kept = out.items.filter((i) => (bytes += utf8(JSON.stringify(i.value))) <= ANSWER_MAX);
        return { items: kept, next: kept.length < out.items.length ? String(start + kept.length) : out.next };
      }
      case "data.count": {
        const list = checkList(a.list);
        const o = optionsOf(call, a.options);
        const rows = filtered(ctx, call, list, o);
        if (o.countBy === undefined) return { count: rows.length };
        if (typeof o.countBy !== "string" || o.countBy === "") throw invalid(call, "countBy must be a top-level field name");
        const field = o.countBy;
        const counts = new Map<string, number>();
        for (const r of rows) {
          const v = isObject(r.value) ? r.value[field] : undefined;
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
        }
        const by: Record<string, number> = {};
        const ranked = [...counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
        for (const [k, n] of ranked.slice(0, 50)) by[k] = n;
        const rest = ranked.slice(50).reduce((s, [, n]) => s + n, 0);
        if (rest > 0) by.other = (by.other ?? 0) + rest;
        return { count: rows.length, by };
      }
      case "data.set":
      case "data.create": {
        const list = checkList(a.list);
        const key = checkKey(a.key);
        const value = checkValue(ctx, call, list, keyOf(a, "value"));
        spend();
        const put = ctx.store.put(list, null, key, value, op === "data.create");
        return put === null ? null : { id: put.entry.id, key, version: put.entry.version };
      }
      case "data.add": {
        const list = checkList(a.list);
        const value = checkValue(ctx, call, list, keyOf(a, "value"));
        spend();
        const put = ctx.store.put(list, null, randomKey(), value, true);
        return put === null ? null : { id: put.entry.id, key: put.entry.key, version: put.entry.version };
      }
      case "data.remove": {
        const list = checkList(a.list);
        const key = checkKey(a.key);
        spend();
        return ctx.store.remove(list, (e) => e.visitor === null && e.key === key);
      }
      case "data.removeById": {
        const list = checkList(a.list);
        if (typeof a.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(a.id)) throw invalid(call, "id must be an entry id from bp.data.list");
        const id = a.id;
        spend();
        return ctx.store.remove(list, (e) => e.id === id);
      }
      case "data.files": {
        checkList(a.list);
        const o = optionsOf(call, a.options);
        limitOf(call, o.limit, 20, 100);
        cursorOf(call, o.cursor);
        return { items: [], next: null };
      }
      case "comments.list": {
        const o = optionsOf(call, a.options);
        return page(ctx.store.liveComments(), cursorOf(call, o.cursor), limitOf(call, o.limit, 20, 50)) as unknown as Json;
      }
      case "comments.reply": {
        const parentId = a.commentId ?? null;
        const text = typeof a.text === "string" ? a.text.trim() : "";
        if (text === "" || chars(text) > 2000) throw new OpError("invalid_argument", OP_TEXTS.commentText);
        if (parentId !== null) {
          const parent = ctx.store.comments.find((c) => c.id === parentId);
          if (parent === undefined || parent.removed) throw new OpError("not_found", OP_TEXTS.commentParent);
          if (parent.parentId !== null) throw new OpError("invalid_argument", OP_TEXTS.commentThread);
        }
        if (ctx.store.liveComments().length >= 500) throw new OpError("quota", OP_TEXTS.commentsFull);
        return { id: ctx.store.addComment({ parentId: parentId as string | null, author: "owner", authorName: null, text }).id };
      }
      case "comments.remove": {
        const found = ctx.store.comments.find((c) => c.id === a.commentId && !c.removed);
        if (found === undefined) return false;
        found.removed = true;
        return true;
      }
      case "notify.owner": {
        const m = a.message;
        if (!isObject(m)) throw new OpError("invalid_argument", OP_TEXTS.notifyFields);
        if (Object.hasOwn(m, "channels")) throw new OpError("invalid_argument", OP_TEXTS.notifyChannels);
        const { title, text, link } = m;
        if (typeof title !== "string" || typeof text !== "string" || chars(title) < 1 || chars(title) > 80 || chars(text) < 1 || chars(text) > 500) {
          throw new OpError("invalid_argument", OP_TEXTS.notifyFields);
        }
        if (link !== undefined && !(typeof link === "string" && URL.canParse(link) && new URL(link).origin === page_.origin)) {
          throw new OpError("invalid_argument", OP_TEXTS.notifyLink);
        }
        spend();
        ctx.store.notices.push(link === undefined ? { title, text } : { title, text, link: link as string });
        return { sent: true };
      }
      case "site.list": {
        const members = ctx.kind === "html" ? [...ctx.store.site].filter(([p]) => p === "index.html") : [...ctx.store.site];
        return members.map(([path, bytes]) => ({ path, contentType: contentType(path), sizeBytes: bytes.byteLength }));
      }
      case "site.write": {
        if (ctx.kind !== "site") throw new OpError("not_allowed", OP_TEXTS.siteOnly);
        const path = a.path;
        const base = typeof path === "string" ? path.split("/").at(-1) : "";
        if (typeof path !== "string" || !SITE_WRITE_EXT.test(path) || path.startsWith("/") || path.startsWith("_bp/") || base === "lambda.js" || path.split("/").some((p) => p === "" || p === "." || p === ".." || p.startsWith("."))) {
          throw new OpError("not_allowed", fill(OP_TEXTS.sitePath, { path: JSON.stringify(path ?? null) }));
        }
        if (typeof a.text !== "string") throw new OpError("invalid_argument", OP_TEXTS.siteText);
        if (utf8(a.text) > ANSWER_MAX) throw new OpError("too_large", OP_TEXTS.siteText);
        const bytes = Buffer.from(a.text, "utf8");
        spend();
        ctx.store.site.set(path, bytes);
        return { path, sizeBytes: bytes.byteLength };
      }
      case "account.list":
      case "account.read":
      case "account.data.list":
      case "account.data.get":
      case "account.data.count":
        return account(ctx, op, a, call);
      case "fetch":
        return fetchOp(a);
      default:
        throw new OpError("invalid_argument", `${call} is not a Brew Lambda call.`);
    }
  };

  const fetchOp = async (a: Record<string, Json>): Promise<Json> => {
    const req: FetchRequest = {
      url: String(a.url),
      method: typeof a.method === "string" ? a.method : "GET",
      headers: (Array.isArray(a.headers) ? (a.headers as [string, string][]) : []).filter(([k]) => !DROPPED_HEADERS.test(k)),
      body: typeof a.body === "string" ? a.body : null,
    };
    const redirect = typeof a.redirect === "string" ? a.redirect : "follow";
    // Relative = own resource read from the published members, no network (02-api Standard JS).
    if (!/^[a-z][a-z0-9+.-]*:/i.test(req.url)) {
      const url = new URL(req.url, ctx.pageUrl);
      const path = decodeURIComponent(url.pathname.slice(new URL(ctx.pageUrl).pathname.length)) || "index.html";
      const bytes = ctx.kind === "html" && path !== "index.html" ? undefined : ctx.store.site.get(path);
      if (bytes === undefined) return answer(404, "Not Found", [], url.href, false, "");
      return answer(200, "OK", [["content-type", contentType(path)]], url.href, false, bytes.toString("utf8"));
    }
    if (!URL.canParse(req.url)) throw new OpError("not_allowed", fill(OP_TEXTS.fetchRefused, { url: req.url }));
    const url = new URL(req.url);
    const refusal = refusedTarget(url, page_.hostname);
    if (refusal !== null) throw new OpError("not_allowed", refusal);
    if (req.body !== null && utf8(req.body) > FETCH_BODY_MAX) throw new OpError("too_large", fill(OP_TEXTS.argsTooLarge, { bytes: FETCH_BODY_MAX }));
    charge("fetch", "fetch");
    const stub = ctx.fetchStubs[url.href] ?? ctx.fetchStubs[req.url];
    if (stub !== undefined) return stubAnswer(typeof stub === "function" ? await stub({ ...req, url: url.href }) : stub, url.href);
    if (!ctx.network) throw new OpError("unavailable", fill(OP_TEXTS.fetchNoStub, { url: url.href }));
    return networkFetch({ ...req, url: url.href }, redirect, page_.hostname);
  };

  return async (op, args) => {
    const record: CallRecord = { op, args };
    calls.push(record);
    try {
      record.ok = await run(op, args);
      return record.ok;
    } catch (e) {
      const err = e instanceof OpError ? e : new OpError("unavailable", String((e as Error)?.message ?? e));
      record.error = { code: err.code, message: err.message };
      throw err;
    }
  };
}

function account(ctx: OpContext, op: string, a: Record<string, Json>, call: string): Json {
  if (!ctx.accountRead) throw new OpError("not_granted", OP_TEXTS.accountGrant);
  if (op === "account.list") {
    const o = optionsOf(call, a.options);
    const all = ctx.account.filter((p) => o.type === undefined || p.type === o.type);
    const items = all.map((p) => ({ type: p.type, namespace: p.namespace, id: p.id, title: p.title ?? null, url: p.url ?? `https://brewpage.app/${p.namespace}/${p.id}`, createdAt: p.createdAt ?? null, expiresAt: p.expiresAt ?? null }));
    return page(items, cursorOf(call, o.cursor), 24) as unknown as Json;
  }
  const ref = a.ref;
  const pub = isObject(ref) ? ctx.account.find((p) => p.type === ref.type && p.namespace === ref.namespace && p.id === ref.id) : undefined;
  if (pub === undefined) throw new OpError("not_found", OP_TEXTS.accountRef);
  if (op === "account.read") {
    const text = pub.text ?? "";
    if (utf8(text) > ANSWER_MAX) throw new OpError("too_large", fill(OP_TEXTS.answerTooLarge, { bytes: ANSWER_MAX }));
    return { type: pub.type, contentType: pub.contentType ?? "text/html", text };
  }
  const list = checkList(a.list);
  const rows = Object.entries(pub.data?.[list] ?? {});
  if (op === "account.data.get") {
    const key = checkKey(a.key);
    return rows.find(([k]) => k === key)?.[1] ?? null;
  }
  const o = optionsOf(call, a.options);
  const pairs = where(call, o.where);
  const hit = rows.filter(([, v]) => pairs.every(([k, x]) => isObject(v) && v[k] === x));
  if (op === "account.data.count") return { count: hit.length };
  const items = hit.map(([key, value]) => ({ id: publicId(), key, value, visitor: null, createdAt: null, updatedAt: null, version: 1 }));
  return page(items, cursorOf(call, o.cursor), limitOf(call, o.limit, 20, 100)) as unknown as Json;
}
