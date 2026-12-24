/// <reference types="node" />
// bp.* and fetch ops of one dev run: brewpage-app lambda/ops semantics (server wins), per-trigger allowlist and per-run caps.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Json, Trigger } from "./core.js";
import { ruleOf, type StateConfig } from "./state-config.js";
import { contentTypeOf as contentType, item, publicId, type Comment, type Entry, type NoticeChannel, type Store } from "./store.js";
import { DEV_TEXTS, OP_TEXTS, RUN_CAPS, SERVER_OP_TEXTS, STATE_TEXTS, fill, type OpCapKey } from "./texts.js";

export class OpError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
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

/** Read side of live mode (`dev --live`): the real publication's entries, comments and members; writes never reach it. */
export interface LiveSource {
  list(list: string): Promise<Entry[]>;
  comments(): Promise<Comment[]>;
  site(): Promise<Map<string, Buffer>>;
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
  live: LiveSource | null;
}

export interface CallRecord {
  op: string;
  args: Record<string, Json>;
  ok?: Json;
  error?: { code: string; message: string };
}

const CAP_OF: Record<string, OpCapKey> = {
  "data.set": "data",
  "data.create": "data",
  "data.add": "data",
  "data.remove": "data",
  "data.removeById": "data",
  "notify.owner": "notify",
  "site.write": "site",
  fetch: "fetch",
};
const READER_OPS =new Set(["data.get", "data.list", "data.count"]);
const WRITES = new Set([...Object.keys(CAP_OF).filter((op) => op !== "fetch"), "comments.reply", "comments.remove"]);
const callName = (op: string): string => (op === "fetch" ? "fetch" : `bp.${op}`);

export const LIST_RE = /^[a-z][a-z0-9_-]{0,31}$/;
export const KEY_RE = /^(?!_)(?!\.{1,2}$)[A-Za-z0-9_.-]{1,128}$/;
const PUBLIC_ID = /^[A-Za-z0-9_-]{22}$/;
const VISITOR_ID = /^v_[0-9a-f]{16}$/;
const ORDERS = ["createdAt", "-createdAt", "updatedAt", "-updatedAt", "index", "-index"];
const MAX_DEPTH = 32;
const MAX_BASE64_RUN = 1024;
const DATA_URI = /(?<![a-z0-9+.-])data:(?:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?(?:;[a-z0-9!#$&^_.+=-]+)*,/i;
export const ANSWER_MAX = 1048576;
const ITEM_OVERHEAD = 512;
const FETCH_BODY_MAX = 65536;
const FETCH_TIMEOUT_MS = 5000;
const FETCH_REDIRECTS = 3;
const MAX_HEADERS = 64;
const DROPPED_HEADERS = /^(host|connection|transfer-encoding|te|upgrade|cookie|content-length|keep-alive|proxy-.*)$/i;
const SITE_EXTENSIONS = new Set(["json", "txt", "csv"]);
const SITE_PATH_CHARS = 380;
// brewpage.app's own hosts and every subdomain (server PlatformHosts): a fetch there is the page's own address.
const PLATFORM = /(^|\.)(brewpage\.app|brewdata\.app)$/;
// Kotlin `CommentService.cleanText`: C0/C1 controls except a line break, bidi overrides and isolates.
const COMMENT_DROPPED = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩]/g;
// Kotlin `String.trim()` (Char.isWhitespace): Java whitespace plus every space separator.
const KOTLIN_SPACE = "[\\t\\n\\u000B\\f\\r\\u001C-\\u001F\\p{Zs}\\p{Zl}\\p{Zp}]";
export const kotlinTrim = (s: string): string => s.replace(new RegExp(`^${KOTLIN_SPACE}+|${KOTLIN_SPACE}+$`, "gu"), "");

const utf8 = (s: string): number => Buffer.byteLength(s, "utf8");
const chars = (s: string): number => [...s].length;
const isObject = (v: Json | undefined): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);
const invalid = (call: string, what: string): OpError => new OpError("invalid_argument", fill(OP_TEXTS.option, { call, what }));
// What `JSON.stringify(arg ?? null)` shows in a refusal (server OpArgs.shown: cut at 200 characters).
const shown = (v: Json | undefined): string => {
  const text = JSON.stringify(v ?? null);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
};

/** Comment and notice text as the server keeps it: controls and bidi overrides out, trimmed, 1..max code points; else null. */
export function cleanText(raw: string, max: number): string | null {
  const text = kotlinTrim(raw.replace(/\r\n?/g, "\n").replace(COMMENT_DROPPED, ""));
  return text !== "" && chars(text) <= max ? text : null;
}

// Java `\R` (server LambdaNotifyOps.LINE_BREAK): each line break of a notice becomes one space.
const LINE_BREAK = /\r\n|[\n\u000B\f\r\u0085\u2028\u2029]/g;
const noticeText = (v: Json | undefined, max: number): string | null => (typeof v === "string" ? cleanText(v.replace(LINE_BREAK, " "), max) : null);

/** Server LambdaNoticeCheck.linkAllowed: this origin, no user part; spaces and controls are refused before `URL` drops them. */
function noticeLink(link: Json, origin: string): link is string {
  if (typeof link !== "string" || link.length > 2048 || /[\p{Z}\p{Cc}]/u.test(link) || !URL.canParse(link)) return false;
  const url = new URL(link);
  return url.username === "" && url.password === "" && url.origin === origin;
}

/** `channels` of bp.notify.owner without repeats (server LambdaNotifyOps.named); absent or null = null. */
function noticeChannels(v: Json | undefined): NoticeChannel[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || !v.every((c) => c === "telegram" || c === "email")) throw new OpError("invalid_argument", OP_TEXTS.notifyChannels);
  return [...new Set(v as NoticeChannel[])];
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
export function valueProblem(state: StateConfig, list: string, raw: string): "invalid" | "too_large" | "refused" | null {
  if (utf8(raw) > state.maxDocBytes) return "too_large";
  const value = JSON.parse(raw) as Json;
  if (depth(value) > MAX_DEPTH) return "invalid";
  if (ruleOf(state, list).mode === "shared" && sharedRefuses(value)) return "refused";
  return null;
}

/** Numeric `index` value of an entry (StateBody: a finite number, or a decimal string). */
export function sortNumOf(state: StateConfig, list: string, value: Json): number | null {
  const field = ruleOf(state, list).index;
  if (field === null || !isObject(value)) return null;
  const v = value[field];
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  return typeof v === "string" && /^-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$/.test(v) && Number.isFinite(Number(v)) ? Number(v) : null;
}

// Postgres numeric text of a JSON number (jsonb `->>`): the scale as written, exponents folded (1.50e1 -> 15.0, 1e2 -> 100).
function pgNumeric(src: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(src);
  if (m === null) return src;
  const [, sign, int, frac = "", exp] = m;
  let whole: string;
  let fraction: string;
  if (exp === undefined) {
    whole = int;
    fraction = frac;
  } else {
    const e = Number(exp);
    if (Math.abs(e) > 1000) return src;
    const digits = int + frac;
    const scale = frac.length - e;
    if (scale <= 0) {
      whole = digits + "0".repeat(-scale);
      fraction = "";
    } else {
      const padded = digits.padStart(scale + 1, "0");
      whole = padded.slice(0, padded.length - scale);
      fraction = padded.slice(padded.length - scale);
    }
  }
  whole = whole.replace(/^0+(?=\d)/, "");
  const zero = /^0*$/.test(whole + fraction);
  return (zero ? "" : sign) + whole + (fraction === "" ? "" : `.${fraction}`);
}

/** `value ->> field` of an entry's raw JSON text for countBy: strings as they are, numbers as written, booleans as text; else null. */
export function bucketOf(raw: string, field: string): string | null {
  const sources = new Map<object, Map<string, string>>();
  const root = JSON.parse(raw, function (this: unknown, key: string, value: unknown, context?: { source?: string }) {
    if (context?.source !== undefined && typeof this === "object" && this !== null && !Array.isArray(this)) {
      let m = sources.get(this);
      if (m === undefined) sources.set(this, (m = new Map()));
      m.set(key, context.source);
    }
    return value;
  } as (this: unknown, key: string, value: unknown) => unknown) as Json;
  if (!isObject(root) || !Object.hasOwn(root, field)) return null;
  const v = root[field];
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") return pgNumeric(sources.get(root as object)?.get(field) ?? String(v));
  return null;
}

// Postgres `COLLATE "C"`: byte order of the UTF-8 text.
const byteOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));

function checkList(list: Json | undefined): string {
  if (typeof list !== "string" || !LIST_RE.test(list)) throw new OpError("invalid_argument", fill(OP_TEXTS.listName, { list: shown(list) }));
  return list;
}

function checkKey(key: Json | undefined): string {
  if (typeof key !== "string" || !KEY_RE.test(key)) throw new OpError("invalid_argument", fill(OP_TEXTS.key, { key: shown(key) }));
  return key;
}

function valueText(call: string, args: Record<string, Json>): string {
  if (!Object.hasOwn(args, "value")) throw new OpError("invalid_argument", fill(OP_TEXTS.notJson, { call }));
  return JSON.stringify(args.value);
}

// Server: the store's own refusals come from the write itself, after the per-run cap was spent.
function checkValue(ctx: OpContext, call: string, list: string, raw: string): string {
  const problem = valueProblem(ctx.state, list, raw);
  if (problem === "invalid") throw new OpError("invalid_argument", fill(OP_TEXTS.notJson, { call }));
  if (problem === "too_large") throw new OpError("too_large", STATE_TEXTS.tooLarge);
  if (problem === "refused") throw new OpError("refused", STATE_TEXTS.valueRefused);
  return raw;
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
  if (typeof c !== "string" || !/^\d{1,9}$/.test(c)) throw invalid(call, SERVER_OP_TEXTS.cursor);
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

function filtered(rows: Entry[], call: string, o: { [key: string]: Json }): Entry[] {
  const pairs = where(call, o.where);
  const v = o.visitor;
  if (v !== undefined && !(v === "author" || (typeof v === "string" && VISITOR_ID.test(v)))) throw invalid(call, 'visitor must be a v_ id or "author"');
  return rows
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

// Server order (LambdaFetchOps, then the egress SELF check): https on 443 without credentials, BrewPage's own hosts,
// the public-address guard, then the page's own host. [raw] = the URL as the code sent it, as the server's texts show it.
function refusedTarget(url: URL, raw: string, pageHost: string): OpError | null {
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return new OpError("not_allowed", fill(OP_TEXTS.fetchRefused, { url: raw }));
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (PLATFORM.test(host)) return new OpError("not_allowed", fill(OP_TEXTS.fetchOwnHost, { url: raw }));
  const nonPublic = isIP(host) !== 0 ? privateAddress(host) : !host.includes(".") || /\.(localhost|local|internal|lan|home|corp|test|invalid)$/.test(host);
  if (nonPublic) return new OpError("not_allowed", fill(OP_TEXTS.fetchRefused, { url: raw }));
  return host === pageHost ? new OpError("not_allowed", fill(OP_TEXTS.fetchOwnHost, { url: raw })) : null;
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
    const refusal = refusedTarget(url, url.href, pageHost);
    if (refusal !== null) throw refusal;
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
      if (redirect === "error" || hop >= FETCH_REDIRECTS) throw new OpError("not_allowed", fill(OP_TEXTS.fetchRedirects, { url: req.url }));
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

// Server `dataMemberPath`: separators unified, empty and "." segments dropped; a whole ".." segment, controls, length, extension, _bp/ and lambda.js refused.
function dataMemberPath(raw: string): string | null {
  const path = raw.replace(/\\/g, "/").split("/").filter((s) => s !== "" && s.trim() !== ".").join("/");
  const name = path.split("/").at(-1) ?? "";
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  const allowed = path !== "" && !path.split("/").some((s) => s.trim().toLowerCase().replaceAll("%2e", ".") === "..") && !/[\u0000-\u001F]/.test(path)
    && chars(path) <= SITE_PATH_CHARS && SITE_EXTENSIONS.has(ext) && !path.toLowerCase().startsWith("_bp/") && name.toLowerCase() !== "lambda.js";
  return allowed ? path : null;
}

/** One run's op executor; every call (answer or error) is appended to `calls`. */
export function createOps(ctx: OpContext, trigger: Trigger, handler: string, calls: CallRecord[]): (op: string, args: Record<string, Json>) => Promise<Json> {
  const used: Record<OpCapKey, number> = { fetch: 0, data: 0, notify: 0, site: 0 };
  const caps = RUN_CAPS[trigger];
  const page_ = new URL(ctx.pageUrl);
  const liveLists = new Map<string, Promise<Entry[]>>();
  let liveComments: Promise<Comment[]> | null = null;
  let liveSite: Promise<Map<string, Buffer>> | null = null;
  const rows = async (list: string): Promise<Entry[]> => {
    if (ctx.live === null) return ctx.store.entries(list);
    let p = liveLists.get(list);
    if (p === undefined) liveLists.set(list, (p = ctx.live.list(list)));
    return p;
  };
  const comments = async (): Promise<Comment[]> => (ctx.live === null ? ctx.store.liveComments() : (liveComments ??= ctx.live.comments()));
  const site = async (): Promise<Map<string, Buffer>> => (ctx.live === null ? ctx.store.site : (liveSite ??= ctx.live.site()));

  // Server LambdaRuntime.admit: allowlist, then the op's own checks, then the per-run cap right before the effect.
  const spend = (op: string): void => {
    const cap = CAP_OF[op];
    if (cap === undefined) return;
    if (used[cap] >= caps[cap]) throw new OpError("quota", fill(OP_TEXTS.perRun, { op: callName(op), max: caps[cap], handler }));
    used[cap]++;
  };
  const readOnly = (op: string): void => {
    if (ctx.live !== null && WRITES.has(op)) throw new OpError("not_allowed", fill(DEV_TEXTS.liveReadOnly, { op: callName(op) }));
  };

  const run = async (op: string, a: Record<string, Json>): Promise<Json> => {
    if ((trigger === "before_write" || trigger === "sign_in") && !READER_OPS.has(op)) throw new OpError("not_allowed", fill(trigger === "sign_in" ? OP_TEXTS.onSignIn : OP_TEXTS.beforeWrite, { op: callName(op) }));
    const call = callName(op);
    switch (op) {
      case "data.get": {
        const list = checkList(a.list);
        const key = checkKey(a.key);
        return (await rows(list)).find((e) => e.visitor === null && e.key === key)?.value ?? null;
      }
      case "data.list": {
        const list = checkList(a.list);
        const o = optionsOf(call, a.options);
        const order = o.order ?? "createdAt";
        if (typeof order !== "string" || !ORDERS.includes(order)) throw invalid(call, `order must be one of ${ORDERS.join(", ")}`);
        const limit = limitOf(call, o.limit, 20, 100);
        const start = cursorOf(call, o.cursor);
        const field = order.replace(/^-/, "");
        const key = (e: Entry): number => (field === "updatedAt" ? e.updatedAt : field === "index" ? (e.sortNum ?? Number.NEGATIVE_INFINITY) : e.createdAt);
        const sorted = filtered(await rows(list), call, o).sort((x, y) => key(x) - key(y) || x.seq - y.seq);
        if (order.startsWith("-")) sorted.reverse();
        // Values of one page stay under one op answer (server: host answer cap minus 512 bytes per item).
        const out = page(sorted, start, limit);
        const cap = ANSWER_MAX - limit * ITEM_OVERHEAD;
        let before = 0;
        const kept = out.items.filter((e) => {
          const ok = before <= cap;
          before += utf8(e.raw);
          return ok;
        });
        return { items: kept.map(item), next: kept.length < out.items.length ? String(start + kept.length) : out.next } as unknown as Json;
      }
      case "data.count": {
        const list = checkList(a.list);
        const o = optionsOf(call, a.options);
        if (o.countBy !== undefined && (typeof o.countBy !== "string" || o.countBy === "")) throw invalid(call, "countBy must be a top-level field name");
        const hits = filtered(await rows(list), call, o);
        if (o.countBy === undefined) return { count: hits.length };
        const field = o.countBy as string;
        const counts = new Map<string, number>();
        for (const e of hits) {
          const b = bucketOf(e.raw, field);
          if (b !== null) counts.set(b, (counts.get(b) ?? 0) + 1);
        }
        const ranked = [...counts].sort((x, y) => y[1] - x[1] || byteOrder(x[0], y[0]));
        const by: Record<string, number> = {};
        for (const [k, n] of ranked.slice(0, 50)) by[k] = n;
        const rest = ranked.slice(50).reduce((s, [, n]) => s + n, 0);
        if (rest > 0) by.other = (by.other ?? 0) + rest;
        return { count: hits.length, by };
      }
      case "data.set":
      case "data.create": {
        const list = checkList(a.list);
        const key = checkKey(a.key);
        const raw = valueText(call, a);
        readOnly(op);
        spend(op);
        checkValue(ctx, call, list, raw);
        const put = ctx.store.put(list, { visitor: null, signedIn: false }, key, raw, sortNumOf(ctx.state, list, JSON.parse(raw) as Json), op === "data.create");
        return put === null ? null : { id: put.entry.id, key, version: put.entry.version };
      }
      case "data.add": {
        const list = checkList(a.list);
        const raw = valueText(call, a);
        readOnly(op);
        spend(op);
        checkValue(ctx, call, list, raw);
        const put = ctx.store.put(list, { visitor: null, signedIn: false }, randomKey(), raw, sortNumOf(ctx.state, list, JSON.parse(raw) as Json), true);
        return put === null ? null : { id: put.entry.id, key: put.entry.key, version: put.entry.version };
      }
      case "data.remove": {
        const list = checkList(a.list);
        const key = checkKey(a.key);
        readOnly(op);
        spend(op);
        return ctx.store.remove(list, (e) => e.visitor === null && e.key === key);
      }
      case "data.removeById": {
        const list = checkList(a.list);
        if (typeof a.id !== "string" || !PUBLIC_ID.test(a.id)) throw invalid(call, "id must be an entry id from bp.data.list");
        const id = a.id;
        readOnly(op);
        spend(op);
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
        const limit = limitOf(call, o.limit, 20, 50);
        if (o.cursor !== undefined && o.cursor !== null && typeof o.cursor !== "string") throw invalid(call, SERVER_OP_TEXTS.cursor);
        return page(await comments(), cursorOf(call, o.cursor), limit) as unknown as Json;
      }
      case "comments.reply": {
        const text = typeof a.text === "string" ? cleanText(a.text, 2000) : null;
        if (text === null) throw new OpError("invalid_argument", OP_TEXTS.commentText);
        // `reply(null, text)` = a new top-level comment (02-api).
        const parentId = a.commentId === undefined || a.commentId === null ? null : a.commentId;
        if (parentId !== null && typeof parentId !== "string") throw new OpError("not_found", OP_TEXTS.commentParent);
        readOnly(op);
        if (ctx.store.liveComments().length >= 500) throw new OpError("quota", OP_TEXTS.commentsFull);
        if (parentId !== null) {
          const parent = ctx.store.comments.find((c) => c.id === parentId && !c.removed);
          if (parent === undefined) throw new OpError("not_found", OP_TEXTS.commentParent);
          if (parent.parentId !== null) throw new OpError("invalid_argument", OP_TEXTS.commentThread);
        }
        return { id: ctx.store.addComment({ parentId, author: "owner", authorName: null, text }).id };
      }
      case "comments.remove": {
        readOnly(op);
        return typeof a.commentId === "string" && PUBLIC_ID.test(a.commentId) && ctx.store.removeComment(a.commentId);
      }
      case "notify.owner": {
        const m = a.message;
        if (!isObject(m)) throw new OpError("invalid_argument", OP_TEXTS.notifyFields);
        const channels = noticeChannels(m.channels);
        const title = noticeText(m.title, 80);
        const text = noticeText(m.text, 500);
        if (title === null || text === null) throw new OpError("invalid_argument", OP_TEXTS.notifyFields);
        const link = m.link;
        if (link !== undefined && !noticeLink(link, page_.origin)) throw new OpError("invalid_argument", OP_TEXTS.notifyLink);
        spend(op);
        ctx.store.notice({ title, text, ...(link === undefined ? {} : { link }), ...(channels === null ? {} : { channels }) });
        return { sent: true };
      }
      case "site.list": {
        const all = [...(await site())];
        const members = ctx.kind === "html" ? all.filter(([p]) => p === "index.html") : all;
        return members.map(([path, bytes]) => ({ path, contentType: contentType(path), sizeBytes: bytes.byteLength }));
      }
      case "site.write": {
        if (ctx.kind !== "site") throw new OpError("not_allowed", OP_TEXTS.siteOnly);
        const raw = a.path;
        const name = typeof raw === "string" ? (raw.split("/").at(-1) ?? "") : "";
        const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
        const plausible = typeof raw === "string" && SITE_EXTENSIONS.has(ext) && !raw.toLowerCase().startsWith("_bp/") && name.toLowerCase() !== "lambda.js";
        if (!plausible) throw new OpError("not_allowed", fill(OP_TEXTS.sitePath, { path: shown(raw) }));
        if (typeof a.text !== "string") throw new OpError("invalid_argument", OP_TEXTS.siteText);
        if (utf8(a.text) > ANSWER_MAX) throw new OpError("too_large", OP_TEXTS.siteText);
        readOnly(op);
        spend(op);
        const path = dataMemberPath(raw as string);
        if (path === null) throw new OpError("not_allowed", fill(OP_TEXTS.sitePath, { path: shown(raw) }));
        const bytes = Buffer.from(a.text, "utf8");
        ctx.store.writeSite(path, bytes);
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
        throw new OpError("not_allowed", `${call} is not available.`);
    }
  };

  const fetchOp = async (a: Record<string, Json>): Promise<Json> => {
    if (typeof a.url !== "string") throw new OpError("not_allowed", fill(OP_TEXTS.fetchRefused, { url: shown(a.url) }));
    const rawUrl = a.url;
    // Relative = own resource read from the members, no network, never charged (02-api Standard JS).
    if (!/^[a-z][a-z0-9+.-]*:/i.test(rawUrl)) {
      const resolved = new URL(rawUrl, "https://own.invalid/");
      const segments = resolved.pathname.split("/").slice(1).map((s) => decodeURIComponent(s));
      const own = new URL(resolved.pathname, ctx.pageUrl).href;
      const path = resolved.host === "own.invalid" && !segments.some((s) => s === "." || s === ".." || s.includes("/") || s.includes("\\")) ? segments.join("/") : null;
      const target = path === null || path.split("/").at(-1)?.toLowerCase() === "lambda.js" ? undefined : path === "" ? "index.html" : path;
      const members = await site();
      const bytes = target === undefined || (ctx.kind === "html" && target !== "index.html") ? undefined : members.get(target);
      if (bytes === undefined) return answer(404, "Not Found", [], own, false, "");
      return answer(200, "OK", [["content-type", contentType(target as string)]], own, false, bytes.toString("utf8"));
    }
    if (!URL.canParse(rawUrl)) throw new OpError("not_allowed", fill(OP_TEXTS.fetchRefused, { url: rawUrl }));
    const url = new URL(rawUrl);
    const refusal = refusedTarget(url, rawUrl, page_.hostname);
    if (refusal !== null) throw refusal;
    const method = typeof a.method === "string" ? a.method : "GET";
    const headers = a.headers;
    if (headers !== undefined && headers !== null && !(Array.isArray(headers) && headers.length <= MAX_HEADERS && headers.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string"))) {
      throw invalid("fetch", SERVER_OP_TEXTS.headers);
    }
    const body = typeof a.body === "string" ? a.body : null;
    if (body !== null && utf8(body) > FETCH_BODY_MAX) throw new OpError("too_large", fill(OP_TEXTS.argsTooLarge, { bytes: FETCH_BODY_MAX }));
    const redirect = a.redirect === undefined || a.redirect === null ? "follow" : a.redirect;
    if (redirect !== "follow" && redirect !== "manual" && redirect !== "error") throw invalid("fetch", SERVER_OP_TEXTS.redirect);
    spend("fetch");
    const req: FetchRequest = { url: url.href, method, headers: ((headers ?? []) as [string, string][]).filter(([k]) => !DROPPED_HEADERS.test(k)), body };
    const stub = ctx.fetchStubs[url.href] ?? ctx.fetchStubs[rawUrl];
    if (stub !== undefined) return stubAnswer(typeof stub === "function" ? await stub(req) : stub, url.href);
    if (!ctx.network) throw new OpError("unavailable", fill(OP_TEXTS.fetchNoStub, { url: url.href }));
    return networkFetch(req, redirect, page_.hostname);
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
    if (o.type !== undefined && o.type !== null && !(typeof o.type === "string" && ["html", "site", "file", "json", "kv"].includes(o.type))) {
      throw invalid(call, SERVER_OP_TEXTS.accountType);
    }
    if (o.cursor !== undefined && o.cursor !== null && typeof o.cursor !== "string") throw invalid(call, SERVER_OP_TEXTS.cursor);
    const all = ctx.account.filter((p) => o.type === undefined || o.type === null || p.type === o.type);
    const items = all.map((p) => ({ type: p.type, namespace: p.namespace, id: p.id, title: p.title ?? null, url: p.url ?? `https://brewpage.app/${p.namespace}/${p.id}`, createdAt: p.createdAt ?? null, expiresAt: p.expiresAt ?? null }));
    return page(items, cursorOf(call, o.cursor), 24) as unknown as Json;
  }
  const ref = a.ref;
  const pub = isObject(ref) ? ctx.account.find((p) => p.type === ref.type && p.namespace === ref.namespace && p.id === ref.id) : undefined;
  if (pub === undefined) throw new OpError("not_found", OP_TEXTS.accountRef);
  if (op === "account.read") {
    // A KV store has no document to read (server LambdaContentReads.document).
    if (pub.type === "kv") throw new OpError("not_found", OP_TEXTS.accountRef);
    const text = pub.text ?? "";
    if (utf8(text) > ANSWER_MAX) throw new OpError("too_large", fill(OP_TEXTS.answerTooLarge, { bytes: ANSWER_MAX }));
    return { type: pub.type, contentType: pub.contentType ?? "text/html", text };
  }
  if (pub.type !== "html" && pub.type !== "site") throw new OpError("not_found", OP_TEXTS.accountRef);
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
