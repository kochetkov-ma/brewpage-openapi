// Host side of a run: pure primitives behind the guest globals, the D32 log ring and text cuts.
import { getRandomValues, randomUUID } from "node:crypto";
import TEXTS from "./texts.json" with { type: "json" };

// Op name -> positional parameter names; the guest sends args as {name: value}, the backend executes (B3).
export const OPS = Object.freeze({
  "data.get": ["list", "key"],
  "data.list": ["list", "options"],
  "data.count": ["list", "options"],
  "data.set": ["list", "key", "value"],
  "data.create": ["list", "key", "value"],
  "data.add": ["list", "value"],
  "data.remove": ["list", "key"],
  "data.removeById": ["list", "id"],
  "data.files": ["list", "options"],
  "comments.list": ["options"],
  "comments.reply": ["commentId", "text"],
  "comments.remove": ["commentId"],
  "notify.owner": ["message"],
  "site.list": [],
  "site.write": ["path", "text"],
  "account.list": ["options"],
  "account.read": ["ref"],
  "account.data.list": ["ref", "list", "options"],
  "account.data.get": ["ref", "list", "key"],
  "account.data.count": ["ref", "list", "options"],
  fetch: ["url", "method", "headers", "body", "redirect"],
});

export const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
export const utf8Bytes = (s) => Buffer.byteLength(s, "utf8");

const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]/g;

// One log line: tabs and newlines become spaces, other control and bidi characters go (D32, d4 T12).
export const cleanLine = (s) => s.toWellFormed().replace(/[\t\n\r]/g, " ").replace(CONTROLS, "");
// A block (stack): newlines kept, everything else as a line.
export const cleanBlock = (s) => s.toWellFormed().replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(CONTROLS, "");

// Longest prefix of whole code points within maxBytes of UTF-8.
export function prefixBytes(s, maxBytes) {
  if (utf8Bytes(s) <= maxBytes) return s;
  let out = "";
  let used = 0;
  for (const ch of s) {
    const n = utf8Bytes(ch);
    if (used + n > maxBytes) break;
    out += ch;
    used += n;
  }
  return out;
}

// Cut to maxBytes with the marker inside the budget.
export function cutBytes(s, maxBytes, forced = false) {
  if (!forced && utf8Bytes(s) <= maxBytes) return s;
  return prefixBytes(s, maxBytes - utf8Bytes(TEXTS.lineCut)) + TEXTS.lineCut;
}

const DROP_RESERVE = 64;

// Per-run log: lines cut at lineMaxBytes; after logMaxLines or logMaxBytes (stored as "level text\n") one drop marker.
export function createLog({ logMaxLines, logMaxBytes, lineMaxBytes }) {
  const lines = [];
  let bytes = 0;
  let dropped = 0;
  return {
    add(level, text) {
      if (dropped > 0) {
        dropped++;
        return;
      }
      const line = cutBytes(cleanLine(text), lineMaxBytes);
      const size = level.length + 1 + utf8Bytes(line) + 1;
      if (lines.length >= logMaxLines || bytes + size > logMaxBytes - DROP_RESERVE) {
        dropped = 1;
        return;
      }
      lines.push({ level, text: line });
      bytes += size;
    },
    lines() {
      return dropped > 0 ? [...lines, { level: "warn", text: fill(TEXTS.linesDropped, { count: dropped }) }] : [...lines];
    },
  };
}

// Owner frames only: prelude frames and the native frames that end the stack are platform code (d4 I17).
export function guestStack(stack) {
  const lines = stack.split("\n").filter((l) => l !== "" && !l.includes("prelude.js"));
  while (lines.length > 0 && lines.at(-1).endsWith("(native)")) lines.pop();
  return lines.length > 0 ? lines.join("\n") + "\n" : "";
}

// Error record within errorMaxBytes stored as "name: message\nstack"; the stack is cut first, then the message.
export function cutError({ name, message, stack }, errorMaxBytes) {
  const n = prefixBytes(cleanLine(name), 64);
  const m = cleanLine(message);
  const s = cleanBlock(guestStack(stack));
  const room = errorMaxBytes - utf8Bytes(n) - 3;
  if (utf8Bytes(m) + utf8Bytes(s) <= room) return { name: n, message: m, stack: s };
  if (utf8Bytes(m) <= room - utf8Bytes(TEXTS.lineCut)) {
    return { name: n, message: m, stack: cutBytes(s, room - utf8Bytes(m), true) };
  }
  return { name: n, message: cutBytes(m, room, true), stack: "" };
}

// Rewrites "X is not defined" for a known absent global into its named text (D4).
export function explainAbsent(record) {
  const m = record.name === "ReferenceError" && /^'?([A-Za-z_$][\w$]*)'? is not defined$/.exec(record.message);
  return m && Object.hasOwn(TEXTS.absent, m[1]) ? { ...record, message: TEXTS.absent[m[1]] } : record;
}

// Intl formatters: config-keyed and bounded, so a guest loop of constructions cannot grow host memory.
const INTL_CACHE_MAX = 64;
const intlCache = new Map();
const INTL_KINDS = new Set(["DateTimeFormat", "NumberFormat"]);
const INTL_METHODS = new Set(["format", "formatToParts", "resolvedOptions"]);

function formatter(cfg) {
  const hit = intlCache.get(cfg);
  if (hit !== undefined) return hit;
  const [kind, locales, options] = JSON.parse(cfg);
  if (!INTL_KINDS.has(kind)) throw new TypeError("unknown Intl kind");
  const opts = options === null ? {} : { ...options };
  if (kind === "DateTimeFormat" && opts.timeZone === undefined) opts.timeZone = "UTC";
  const f = new Intl[kind](locales === null ? "en-US" : locales, opts);
  if (intlCache.size >= INTL_CACHE_MAX) intlCache.delete(intlCache.keys().next().value);
  intlCache.set(cfg, f);
  return f;
}

function intlArg(kind, json) {
  const v = JSON.parse(json);
  if (kind === "DateTimeFormat") {
    if (v === null) throw new RangeError("Invalid time value");
    return v;
  }
  if (Object.hasOwn(v, "b")) return BigInt(v.b);
  return Object.hasOwn(v, "s") ? v.s : v.n;
}

const URL_PARTS = ["href", "origin", "protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash"];
const URL_SETTABLE = new Set(URL_PARTS.filter((p) => p !== "origin"));
const urlParts = (u) => JSON.stringify(Object.fromEntries(URL_PARTS.map((p) => [p, u[p]])));

// Guest-callable primitives; `run` supplies log, op, ready and refused (index.mjs).
export function installHost(ctx, run, limits) {
  const str = (h) => ctx.getString(h);
  const jstr = (h) => JSON.parse(ctx.getString(h));
  const host = ctx.newObject();
  const fn = (name, impl) => ctx.setProp(host, name, ctx.newFunction(name, impl));
  ctx.setProp(host, "texts", ctx.newString(JSON.stringify(TEXTS)));
  ctx.setProp(host, "ops", ctx.newString(JSON.stringify(OPS)));
  ctx.setProp(host, "lineMax", ctx.newNumber(limits.lineMaxBytes));
  fn("random", (n) => {
    const size = ctx.getNumber(n);
    if (!Number.isInteger(size) || size < 0 || size > 65536) throw new RangeError("bad entropy size");
    return ctx.newArrayBuffer(getRandomValues(new Uint8Array(size)).buffer);
  });
  fn("uuid", () => ctx.newString(randomUUID()));
  fn("utf8", (s) => ctx.newArrayBuffer(new TextEncoder().encode(jstr(s)).buffer));
  fn("decoder", (label, fatal, ignoreBOM) => ctx.newString(new TextDecoder(jstr(label), { fatal: ctx.dump(fatal) === true, ignoreBOM: ctx.dump(ignoreBOM) === true }).encoding));
  fn("decode", (enc, fatal, ignoreBOM, buf) => {
    const bytes = ctx.getArrayBuffer(buf);
    const copy = bytes.value.slice();
    bytes.dispose();
    const text = new TextDecoder(jstr(enc), { fatal: ctx.dump(fatal) === true, ignoreBOM: ctx.dump(ignoreBOM) === true }).decode(copy);
    return ctx.newString(JSON.stringify(text));
  });
  fn("url", (input, base) => ctx.newString(urlParts(new URL(jstr(input), ctx.typeof(base) === "string" ? jstr(base) : undefined))));
  fn("urlSet", (href, prop, v) => {
    const p = jstr(prop);
    if (!URL_SETTABLE.has(p)) throw new TypeError("bad URL property");
    const u = new URL(jstr(href));
    u[p] = jstr(v);
    return ctx.newString(urlParts(u));
  });
  fn("qsParse", (s) => ctx.newString(JSON.stringify([...new URLSearchParams(jstr(s))])));
  fn("qsString", (json) => ctx.newString(new URLSearchParams(JSON.parse(str(json))).toString()));
  fn("intl", (cfg) => {
    formatter(str(cfg));
  });
  fn("intlCall", (cfg, method, arg) => {
    const c = str(cfg);
    const m = str(method);
    if (!INTL_METHODS.has(m)) throw new TypeError("bad Intl method");
    const f = formatter(c);
    const out = m === "resolvedOptions" ? f.resolvedOptions() : f[m](intlArg(JSON.parse(c)[0], str(arg)));
    return ctx.newString(JSON.stringify(out));
  });
  fn("log", (level, text) => run.log(jstr(level), jstr(text)));
  fn("op", (name, args) => run.op(str(name), str(args)));
  fn("ready", () => run.ready());
  fn("refused", (api) => run.refused(str(api)));
  ctx.setProp(ctx.global, "__bp_host", host);
}
