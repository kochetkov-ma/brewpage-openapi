/// <reference types="node" />
// brewpage-data/dev: run lambda.js locally as on the server (same engine wasm, runner core, outcomes, texts, limits).
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadCore, type Done, type Json, type LogLine, type Outcome, type RunError, type Trigger } from "./core.js";
import { createOps, KEY_RE, LIST_RE, ruleOf, valueProblem, type AccountPublication, type CallRecord, type CollectionRule, type FetchStubs, type StateConfig } from "./ops.js";
import { createRunner, type Runner } from "./runner.js";
import { item, readMembers, Store, type Comment, type Notice } from "./store.js";
import { STATE_TEXTS, OP_TEXTS } from "./texts.js";

export type { Json, LogLine, Outcome, RunError, Trigger } from "./core.js";
export type { AccountPublication, CallRecord, FetchRequest, FetchStub, FetchStubs } from "./ops.js";
export type { Comment, Notice } from "./store.js";

export interface DevOptions {
  /** Project folder: lambda.js, state.json and the page files (default "."). */
  dir?: string;
  /** lambda.js source instead of `<dir>/lambda.js`. */
  source?: string;
  /** state.json value instead of `<dir>/state.json` (absent = {}). */
  state?: Json;
  /** "site" when the folder has more than index.html, else "html"; bp.site.write needs a site. */
  kind?: "html" | "site";
  /** The page address handlers see in event.page.url (default http://localhost:8787/). */
  url?: string;
  /** Answers for absolute fetch() by exact URL; unlisted URLs fail unless `network` is true. */
  fetch?: FetchStubs;
  /** Let fetch() reach the real network for unlisted public https:// URLs (prod policy, from this machine). */
  network?: boolean;
  /** The owner setting "account read" (bp.account), off by default as on the server. */
  accountRead?: boolean;
  /** Publications of the owner's profile that bp.account sees. */
  account?: AccountPublication[];
}

/** A dev visitor: a name (stable `v_` id per name) or a signed-in visitor. */
export type Visitor = string | { name: string; signedIn?: boolean };

export interface Run {
  trigger: Trigger;
  handler: string;
  event: Json;
  outcome: Outcome;
  result: Json;
  error: RunError | null;
  logs: LogLine[];
  ticks: number;
  wallMs: number;
  calls: CallRecord[];
}

/** Errors as the page SDK reports them (`bp.StateError` codes). */
export class DevError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DevError";
  }
}

export interface Dev {
  /** A visitor save into `list` (beforeWrite, then the write, then onEntry); resolves after onEntry ended. */
  entry(list: string, value: Json, options?: { as?: Visitor; key?: string }): Promise<{ id: string; key: string; version: number }>;
  /** A visitor (or member) comment; resolves after onComment ended. */
  comment(text: string, options?: { as?: Visitor; parentId?: string; member?: boolean }): Promise<Comment>;
  /** The page's `await bp.lambda(name, body)`: the endpoint's answer, or a DevError as the page would get. */
  call(name: string, body?: Json, options?: { as?: Visitor }): Promise<Json>;
  data: { list(list: string): ReturnType<typeof item>[] };
  comments(): Comment[];
  site(): Record<string, string>;
  notices(): Notice[];
  runs(): Run[];
  logs(): LogLine[];
  /** Sets the default visitor of later calls. */
  as(visitor: Visitor): Dev;
  /** Empty store, comments, notices and runs; site files back to the folder's. */
  reset(): Promise<void>;
  close(): Promise<void>;
  readonly handlers: string[];
  readonly endpoints: string[];
}

const ENDPOINT_BODY_MAX = 16384;
const REFUSE_MAX_CHARS = 200;
const FAILED_TEXT = "The page's server code could not answer. Please try again.";
const TIMEOUT_TEXT = "The page's server code took too long to answer. Please try again.";
const CONTROLS = /[\u0000-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]/g;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

const random62 = (n: number): string => Array.from(randomBytes(n), (b) => ALPHABET[b % 62]).join("");
const isObject = (v: Json | undefined): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);
const visitorId = (name: string): string => "v_" + createHash("sha256").update(`brewpage-dev:${name}`).digest("hex").slice(0, 16);

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

// state.json as publish reads it: collections by name ("shared"/"private" or {mode, write}), maxDocBytes clamped.
function parseState(value: Json): StateConfig {
  const rules = new Map<string, CollectionRule>();
  const cfg = isObject(value) ? value : {};
  const cols = isObject(cfg.collections) ? cfg.collections : {};
  for (const [name, v] of Object.entries(cols)) {
    const r = typeof v === "string" ? { mode: v.toLowerCase() } : isObject(v) ? v : {};
    rules.set(name, {
      mode: r.mode === "shared" ? "shared" : "private",
      write: r.write === "author" ? "author" : r.write === "accounts" ? "accounts" : "visitors",
    });
  }
  const max = typeof cfg.maxDocBytes === "number" ? Math.min(65536, Math.max(1024, Math.floor(cfg.maxDocBytes))) : 16384;
  return { rules, maxDocBytes: max };
}

function checkMessage(result: Awaited<ReturnType<Runner["check"]>>): string | null {
  if ("syntaxError" in result) return `SyntaxError: ${result.syntaxError.message} (lambda.js:${result.syntaxError.line}:${result.syntaxError.column})`;
  if ("error" in result) return `${result.error.name}: ${result.error.message}`;
  return null;
}

// beforeWrite answer -> accepted value or the refusal text (02-api A7: throw, limit or bad return = generic refusal).
function decide(done: Done, value: Json): { value: Json } | { refuse: string } {
  if (done.outcome !== "ok") return { refuse: STATE_TEXTS.refusedGeneric };
  const r = done.result;
  if (r === null) return { value };
  if (isObject(r) && Object.keys(r).length === 1 && typeof r.refuse === "string") {
    const text = [...r.refuse.replace(CONTROLS, "").trim()].slice(0, REFUSE_MAX_CHARS).join("");
    return { refuse: text === "" ? STATE_TEXTS.refusedGeneric : text };
  }
  if (isObject(r) && Object.keys(r).length === 1 && Object.hasOwn(r, "value")) return { value: r.value };
  return { refuse: STATE_TEXTS.refusedGeneric };
}

/** Starts a local Brew Lambda for one project folder: memory store, captured notices, no port. */
export async function createDev(options: DevOptions = {}): Promise<Dev> {
  const dir = resolve(options.dir ?? ".");
  const source = options.source ?? readText(join(dir, "lambda.js"));
  if (source === null) throw new DevError("invalid_argument", `No lambda.js in ${dir}.`);
  const stateText = options.state === undefined ? readText(join(dir, "state.json")) : null;
  let stateValue: Json = options.state ?? {};
  if (stateText !== null) {
    try {
      stateValue = JSON.parse(stateText) as Json;
    } catch (e) {
      throw new DevError("invalid_argument", `state.json is not JSON: ${(e as Error).message}`);
    }
  }
  const core = await loadCore();
  const runner = await createRunner();
  const checked = await runner.check(source);
  const problem = checkMessage(checked);
  if (problem !== null || !("exports" in checked)) {
    runner.close();
    throw new DevError("invalid_argument", problem ?? "lambda.js could not be checked.");
  }
  const { handlers, endpoints } = checked.exports;
  const members = readMembers(dir);
  const kind = options.kind ?? ([...members.keys()].some((p) => p !== "index.html") ? "site" : "html");
  const pageUrl = options.url ?? "http://localhost:8787/";
  const page = { type: kind, id: "localdev01", url: pageUrl };
  const store = new Store(members);
  const ctx = {
    store,
    state: parseState(stateValue),
    kind,
    pageUrl,
    fetchStubs: options.fetch ?? {},
    network: options.network === true,
    accountRead: options.accountRead === true,
    account: options.account ?? [],
  } as const;
  let runs: Run[] = [];
  let current: Visitor = "visitor-1";

  const visitorOf = (v: Visitor = current): { id: string; signedIn: boolean; role: null } =>
    typeof v === "string" ? { id: visitorId(v), signedIn: false, role: null } : { id: visitorId(v.name), signedIn: v.signedIn === true, role: null };

  const run = async (trigger: Trigger, handler: string, event: Json): Promise<Run> => {
    const calls: CallRecord[] = [];
    const request = { source, trigger, event, limits: core.limitsFor(trigger), ...(trigger === "endpoint" ? { entry: handler } : {}) };
    const done = await runner.run(request, createOps(ctx, trigger, handler, calls));
    const record: Run = { trigger, handler, event, outcome: done.outcome, result: done.result, error: done.error, logs: done.logs, ticks: done.usage.ticks, wallMs: done.usage.wallMs, calls };
    runs.push(record);
    return record;
  };

  const dev: Dev = {
    handlers,
    endpoints,
    async entry(list, value, opts = {}) {
      const visitor = visitorOf(opts.as);
      if (!LIST_RE.test(list)) throw new DevError("invalid_argument", STATE_TEXTS.invalid.replace("{part}", "list name").replace("{what}", JSON.stringify(list)));
      if (opts.key !== undefined && !KEY_RE.test(opts.key)) throw new DevError("invalid_argument", STATE_TEXTS.invalid.replace("{part}", "entry name").replace("{what}", JSON.stringify(opts.key)));
      const rule = ruleOf(ctx.state, list);
      if (rule.write === "author") throw new DevError("mode_forbidden", STATE_TEXTS.modeForbidden);
      if (rule.write === "accounts" && !visitor.signedIn) throw new DevError("account_required", STATE_TEXTS.accountRequired);
      const visitorProblem = (v: Json): void => {
        const p = valueProblem(ctx.state, list, v);
        if (p === "invalid") throw new DevError("invalid_argument", STATE_TEXTS.invalid.replace("{part}", "request").replace("{what}", "the value is not plain JSON"));
        if (p === "too_large") throw new DevError("too_large", STATE_TEXTS.tooLarge);
        if (p === "refused") throw new DevError("value_refused", STATE_TEXTS.valueRefused);
      };
      visitorProblem(value);
      const key = opts.key ?? random62(16);
      let saved = value;
      if (handlers.includes("beforeWrite")) {
        const event = { type: "write", collection: list, key, op: opts.key === undefined ? "add" : "set", value, visitor, page };
        const r = await run("before_write", "beforeWrite", event);
        const decision = decide({ outcome: r.outcome, result: r.result } as Done, value);
        if ("refuse" in decision) throw new DevError("refused", decision.refuse);
        saved = decision.value;
        visitorProblem(saved);
      }
      const put = store.put(list, visitor.id, key, saved);
      if (put === null) throw new DevError("unavailable", STATE_TEXTS.unavailable);
      const { entry, created } = put;
      if (handlers.includes("onEntry")) {
        const e = { id: entry.id, key: entry.key, value: entry.value, version: entry.version, createdAt: entry.createdAt, updatedAt: entry.updatedAt };
        await run("entry", "onEntry", { type: "entry", id: "ev_" + random62(16), collection: list, op: created ? "created" : "updated", entry: e, visitor, page });
      }
      return { id: entry.id, key: entry.key, version: entry.version };
    },
    async comment(text, opts = {}) {
      const body = typeof text === "string" ? text.trim() : "";
      if (body === "" || [...body].length > 2000) throw new DevError("invalid_argument", OP_TEXTS.commentText);
      const parentId = opts.parentId ?? null;
      if (parentId !== null) {
        const parent = store.comments.find((c) => c.id === parentId && !c.removed);
        if (parent === undefined) throw new DevError("invalid_argument", OP_TEXTS.commentParent);
        if (parent.parentId !== null) throw new DevError("invalid_argument", OP_TEXTS.commentThread);
      }
      if (store.liveComments().length >= 500) throw new DevError("quota", OP_TEXTS.commentsFull);
      const member = opts.member === true || (typeof opts.as === "object" && opts.as.signedIn === true);
      const comment = store.addComment({ parentId, author: member ? "member" : "visitor", authorName: null, text: body });
      if (handlers.includes("onComment")) {
        await run("comment", "onComment", { type: "comment", id: "ev_" + random62(16), comment: { ...comment }, visitor: { id: null, signedIn: member, role: null }, page });
      }
      return comment;
    },
    async call(name, body = null, opts = {}) {
      if (!endpoints.includes(name)) throw new DevError("unavailable", STATE_TEXTS.unavailable);
      const text = JSON.stringify(body);
      if (text === undefined) throw new DevError("invalid_argument", STATE_TEXTS.invalid.replace("{part}", "request").replace("{what}", "the body is not JSON"));
      if (Buffer.byteLength(text, "utf8") > ENDPOINT_BODY_MAX) throw new DevError("too_large", STATE_TEXTS.tooLarge);
      const r = await run("endpoint", name, { body: JSON.parse(text) as Json, visitor: visitorOf(opts.as), page });
      if (r.outcome === "ok") return r.result;
      throw r.outcome === "wall" ? new DevError("timeout", TIMEOUT_TEXT) : new DevError("lambda_failed", FAILED_TEXT);
    },
    data: {
      list: (list) => [...(store.lists.get(list) ?? [])].sort((a, b) => a.seq - b.seq).map(item),
    },
    comments: () => store.liveComments(),
    site: () => Object.fromEntries([...store.site].map(([p, b]) => [p, b.toString("utf8")])),
    notices: () => store.notices.map((n) => ({ ...n })),
    runs: () => [...runs],
    logs: () => runs.flatMap((r) => r.logs),
    as(visitor) {
      current = visitor;
      return dev;
    },
    async reset() {
      store.reset();
      runs = [];
    },
    async close() {
      runner.close();
    },
  };
  return dev;
}
