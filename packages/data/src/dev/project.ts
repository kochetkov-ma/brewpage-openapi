/// <reference types="node" />
// One local project: lambda.js on the synced core, the store, and the server's save, comment and endpoint paths in their order.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadCore, type Done, type Json, type LogLine, type Outcome, type RunError, type RunLimits, type Trigger } from "./core.js";
import { createOps, cleanText, KEY_RE, LIST_RE, sharedRefuses, sortNumOf, kotlinTrim, type AccountPublication, type CallRecord, type FetchStubs, type LiveSource } from "./ops.js";
import { createRunner, type Runner } from "./runner.js";
import { reads, writeRefusal, type Person } from "./access.js";
import { parseStateConfig, ruleOf, SettingsError, type SignIn, type StateConfig } from "./state-config.js";
import { instant, publicId, readMembers, Store, type Comment, type Entry } from "./store.js";
import { BEFORE_WRITE_TEXTS, DEV_TEXTS, LAMBDA_TEXTS, OP_TEXTS, SIGN_IN_TEXTS, STATE_TEXTS, fill } from "./texts.js";
import { readUsers, type FakeUser, type User } from "./users.js";

/** A dev visitor: a name (stable `v_` id per name), a signed-in visitor, the page's owner ("owner"), or a user of a `signIn` page. */
export type Visitor = string | { name: string; signedIn?: boolean; owner?: boolean } | { user: string };

export interface Who {
  name: string;
  id: string;
  signedIn: boolean;
  owner: boolean;
  /** [name] is one of users.json; whether they are a user of the page now is `project.person`. */
  user: boolean;
}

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
  at: string;
}

/** Errors as the page SDK reports them (`code`), with the wire answer behind them (`status`, `serverCode`). */
export class DevError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
    readonly serverCode: string | null = null,
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "DevError";
  }
}

// state.js CODES (page SDK) plus the Brew Lambda codes of 02-api.
const SDK_CODES: Record<string, string> = {
  STATE_UNAVAILABLE: "unavailable",
  STATE_COOKIE_REQUIRED: "unavailable",
  STATE_CROSS_ORIGIN: "unavailable",
  STATE_MODE_FORBIDDEN: "mode_forbidden",
  STATE_RATE_LIMITED: "rate_limited",
  STATE_QUOTA: "quota",
  STATE_TOO_LARGE: "too_large",
  STATE_VALUE_REFUSED: "value_refused",
  STATE_INVALID: "invalid_argument",
  STATE_NOT_FOUND: "not_found",
  STATE_OWNER_REQUIRED: "not_owner",
  STATE_ACCOUNT_REQUIRED: "account_required",
  STATE_ROLE_REQUIRED: "role_required",
  STATE_SIGN_IN_REFUSED: "sign_in_refused",
  STATE_CONFLICT: "conflict",
  STATE_FILES_OFF: "files_off",
  STATE_REFUSED: "refused",
  LAMBDA_FAILED: "lambda_failed",
  LAMBDA_TIMEOUT: "timeout",
};

const STATUS: Record<string, number> = {
  STATE_UNAVAILABLE: 404, STATE_CROSS_ORIGIN: 403, STATE_INVALID: 400, STATE_NOT_FOUND: 404, STATE_MODE_FORBIDDEN: 403, STATE_CONFLICT: 409,
  STATE_RATE_LIMITED: 429, STATE_QUOTA: 413, STATE_TOO_LARGE: 413, STATE_VALUE_REFUSED: 422, STATE_COOKIE_REQUIRED: 403, STATE_OWNER_REQUIRED: 403,
  STATE_ACCOUNT_REQUIRED: 403, STATE_ROLE_REQUIRED: 403, STATE_SIGN_IN_REFUSED: 403, STATE_FILES_OFF: 403, STATE_REFUSED: 422, LAMBDA_FAILED: 502, LAMBDA_TIMEOUT: 504,
};

/** A refusal with the server's code, status and text. */
export const refusal = (serverCode: string, message: string, retryAfter: number | null = null, status = STATUS[serverCode]): DevError =>
  new DevError(SDK_CODES[serverCode] ?? "error", message, status, serverCode, retryAfter);
const stateInvalid = (part: string, what: string): DevError => refusal("STATE_INVALID", fill(STATE_TEXTS.invalid, { part, what }));

/** Server text of each refused write. */
const TEXT_OF = { STATE_MODE_FORBIDDEN: STATE_TEXTS.modeForbidden, STATE_ACCOUNT_REQUIRED: STATE_TEXTS.accountRequired, STATE_ROLE_REQUIRED: STATE_TEXTS.roleRequired };
/** Server `StateException.off`: sign-in is closed. */
const signInClosed = (): DevError => refusal("STATE_UNAVAILABLE", STATE_TEXTS.unavailable, 300, 503);

const hex16 = (text: string): string => createHash("sha256").update(`brewpage-dev:${text}`).digest("hex").slice(0, 16);
const visitorId = (name: string): string => `v_${hex16(name)}`;

export function who(v: Visitor): Who {
  if (v === "owner") return { name: "owner", id: visitorId("owner"), signedIn: false, owner: true, user: false };
  if (typeof v === "string") return { name: v, id: visitorId(v), signedIn: false, owner: false, user: false };
  if ("user" in v) return { name: v.user, id: visitorId(`user:${v.user}`), signedIn: true, owner: false, user: true };
  return { name: v.name, id: visitorId(v.name), signedIn: v.signedIn === true, owner: v.owner === true, user: false };
}

// Keyed buckets of `app.lambda.buckets` (server LambdaBuckets): greedy refill, refusal = ms until one token.
class Buckets {
  #state = new Map<string, { tokens: number; at: number }>();
  take(key: string, capacity: number, windowMs: number): number | null {
    const now = Date.now();
    const s = this.#state.get(key) ?? { tokens: capacity, at: now };
    s.tokens = Math.min(capacity, s.tokens + ((now - s.at) * capacity) / windowMs);
    s.at = now;
    this.#state.set(key, s);
    if (s.tokens >= 1) {
      s.tokens -= 1;
      return null;
    }
    return Math.ceil(((1 - s.tokens) * windowMs) / capacity);
  }
}
const HOUR = 3_600_000;
const limited = (waitMs: number): DevError => refusal("STATE_RATE_LIMITED", STATE_TEXTS.rateLimited, Math.max(1, Math.ceil(waitMs / 1000)));

const ENDPOINT_NAME = /^[a-z][A-Za-z0-9_]{0,31}$/;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const ENDPOINT_INPUT_BYTES = 16384;
const REFUSE_MAX_CHARS = 200;
// Same set as the server `LambdaBeforeWrite.CONTROLS`: C0, DEL, C1, ALM, LRM, RLM, bidi embeddings and isolates.
const CONTROLS = /[\u0000-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const isObject = (v: Json | undefined): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);
const utf8 = (s: string): number => Buffer.byteLength(s, "utf8");

/** Owner `{refuse}` text (server `LambdaBeforeWrite.ownerText`): controls out, trimmed, 200 code points; blank -> [generic]. */
export const ownerText = (raw: string, generic: string = STATE_TEXTS.refusedGeneric): string =>
  [...kotlinTrim(raw.replace(CONTROLS, ""))].slice(0, REFUSE_MAX_CHARS).join("") || generic;

/** Visitor body rules of the server `StateBody.parse`: the text of one JSON value, else STATE_INVALID naming the mistake. */
export function parseBody(bytes: Buffer): string {
  if (bytes.length === 0) throw stateInvalid("request", "it is empty");
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) throw stateInvalid("request", "it starts with a byte order mark");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw stateInvalid("request", "it is not UTF-8 text");
  }
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    throw stateInvalid("request", "it is not valid JSON");
  }
  const clean = (s: string): boolean => !s.includes("\u0000") && !LONE_SURROGATE.test(s);
  const walk = (v: Json, d: number): void => {
    if (typeof v === "string" && !clean(v)) throw stateInvalid("request", "a text holds a \\u0000 or an unpaired surrogate");
    if (v === null || typeof v !== "object") return;
    if (d + 1 > 32) throw stateInvalid("request", "it is nested deeper than 32 levels");
    for (const [k, x] of Array.isArray(v) ? v.entries() : Object.entries(v)) {
      if (typeof k === "string" && !clean(k)) throw stateInvalid("request", "a text holds a \\u0000 or an unpaired surrogate");
      walk(x, d + 1);
    }
  };
  walk(value, 0);
  return text;
}

function position(line: number | null, column: number | null): string {
  if (line === null) return "";
  return column === null ? ` line ${line}` : ` line ${line}, column ${column}`;
}
const cut = (text: string): string => {
  const kept = [...text].filter((c) => c >= " ").join("");
  return kept.length <= 300 ? kept : `${kept.slice(0, 300)}...`;
};

export interface ProjectOptions {
  dir?: string;
  source?: string;
  state?: Json;
  users?: FakeUser[];
  kind?: "html" | "site";
  url?: string;
  fetch?: FetchStubs;
  network?: boolean;
  accountRead?: boolean;
  account?: AccountPublication[];
  stateFile?: string | null;
  live?: LiveSource | null;
  onRun?: (run: Run) => void;
  /** Test seam: per-trigger limit overrides over the server's (a raised wallMs keeps a CPU-cap run off the wall race). */
  limits?: Partial<Record<Trigger, Partial<RunLimits>>>;
}

/** The written entry of a save; [after] settles once onEntry ended (the page never waits for it). */
export interface Saved {
  entry: Entry;
  created: boolean;
  after: Promise<void>;
}

export type Project = Awaited<ReturnType<typeof createProject>>;

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function loadUsers(dir: string, given: FakeUser[] | undefined, signIn: SignIn): User[] {
  const text = given === undefined ? readText(join(dir, "users.json")) : null;
  let value: Json | null = (given as Json | undefined) ?? null;
  try {
    if (text !== null) value = JSON.parse(text) as Json;
  } catch (e) {
    throw new DevError("invalid_argument", fill(DEV_TEXTS.usersNotJson, { reason: (e as Error).message }));
  }
  try {
    return readUsers(value, signIn);
  } catch (e) {
    throw new DevError("invalid_argument", (e as Error).message);
  }
}

/** Checks lambda.js and state.json as publish does, then serves saves, comments and endpoint calls over one store. */
export async function createProject(options: ProjectOptions = {}) {
  const dir = resolve(options.dir ?? ".");
  const source = options.source ?? readText(join(dir, "lambda.js"));
  if (source === null) throw new DevError("invalid_argument", fill(DEV_TEXTS.noLambda, { dir }));
  let stateValue: Json = options.state ?? {};
  if (options.state === undefined) {
    const stateText = readText(join(dir, "state.json"));
    try {
      if (stateText !== null) stateValue = JSON.parse(stateText) as Json;
    } catch (e) {
      throw new DevError("invalid_argument", fill(DEV_TEXTS.stateNotJson, { reason: (e as Error).message }));
    }
  }
  let state: StateConfig;
  try {
    state = parseStateConfig(stateValue);
  } catch (e) {
    if (e instanceof SettingsError) throw new DevError("invalid_argument", e.message, 400, "STATE_INVALID");
    throw e;
  }
  const users = state.signIn === null ? [] : loadUsers(dir, options.users, state.signIn);
  const core = await loadCore();
  const bytes = utf8(source);
  if (bytes > core.LIMITS.sourceMaxBytes) {
    const max = core.LIMITS.sourceMaxBytes;
    const kb = max % 1024 === 0 ? `${max / 1024} KB` : `${(max / 1024).toFixed(1)} KB`;
    throw new DevError("too_large", fill(LAMBDA_TEXTS.tooLarge, { bytes: bytes.toLocaleString("en-US"), max: max.toLocaleString("en-US"), kb }), 413, "LAMBDA_TOO_LARGE");
  }
  const runner: Runner = await createRunner();
  const checked = await runner.check(source);
  if ("syntaxError" in checked) {
    runner.close();
    const s = checked.syntaxError;
    throw new DevError("invalid_argument", fill(LAMBDA_TEXTS.syntax, { position: position(s.line, s.column), message: cut(s.message) }), 400, "LAMBDA_INVALID");
  }
  if ("error" in checked) {
    runner.close();
    const e = checked.error;
    throw new DevError("invalid_argument", fill(LAMBDA_TEXTS.refused, { position: position(e.line, e.column), message: cut(e.message) }), 400, "LAMBDA_INVALID");
  }
  const { handlers, endpoints } = checked.exports;
  const { members, excluded } = readMembers(dir, state.signIn !== null);
  const kind = options.kind ?? ([...members.keys()].some((p) => p !== "index.html") ? "site" : "html");
  let pageUrl = options.url ?? "http://localhost:8787/";
  const store = new Store(members, options.stateFile ?? null);
  const ctx = {
    store,
    state,
    kind,
    get pageUrl() {
      return pageUrl;
    },
    fetchStubs: options.fetch ?? {},
    network: options.network === true,
    accountRead: options.accountRead === true,
    account: options.account ?? [],
    live: options.live ?? null,
  };
  const buckets = new Buckets();
  let runs: Run[] = [];
  const page = (): Json => ({ type: kind, id: "localdev01", url: pageUrl });
  const guestJson = (w: { id: string | null; signedIn: boolean }): Json => ({ id: w.id, signedIn: w.signedIn, role: null });
  // A role missing from signIn.roles counts as none.
  const personNamed = (name: string, role: string | null): Person => ({ id: `u_${hex16(name)}`, name, role: role !== null && state.signIn?.roles.includes(role) ? role : null });
  // The role without the handler: the author's for a listed user, `newRole` for one who joins alone.
  const givenRole = (u: User): string | null => (u.listed ? u.role : (state.signIn?.newRole ?? null));
  const person = (w: Who | null): Person | null => {
    const row = w?.user ? store.users.get(w.name) : undefined;
    const user = users.find((u) => u.name === w?.name);
    return row === undefined || user === undefined ? null : personNamed(user.name, row.role === undefined ? givenRole(user) : row.role);
  };
  // On a `signIn` page `signedIn` is true only for a user of the page (server LambdaEventJson.Visitor).
  const visitorJson = (w: Who): Json => {
    if (state.signIn === null) return guestJson(w);
    const p = person(w);
    return { id: w.id, signedIn: p !== null, user: p?.id ?? null, role: p?.role ?? null, name: p?.name ?? null };
  };
  const userNamed = (name: string): User => {
    if (state.signIn === null) throw new DevError("invalid_argument", DEV_TEXTS.noSignIn, 400, "STATE_INVALID");
    const user = users.find((u) => u.name === name);
    if (user === undefined) throw new DevError("invalid_argument", fill(DEV_TEXTS.noUser, { name, names: users.map((u) => u.name).join(", ") }), 400, "STATE_INVALID");
    return user;
  };

  const run = async (trigger: Trigger, handler: string, event: Json): Promise<Run> => {
    const calls: CallRecord[] = [];
    const request = { source, trigger, event, limits: { ...core.limitsFor(trigger), ...options.limits?.[trigger] }, ...(trigger === "endpoint" ? { entry: handler } : {}) };
    const done: Done = await runner.run(request, createOps(ctx, trigger, handler, calls));
    const record: Run = {
      trigger, handler, event, outcome: done.outcome, result: done.result, error: done.error, logs: done.logs,
      ticks: done.usage.ticks, wallMs: done.usage.wallMs, calls, at: instant(Date.now()),
    };
    runs.push(record);
    return record;
  };
  // Runs are reported once final (a beforeWrite record may still be rewritten by the save's decision).
  const emit = (record: Run): Run => {
    options.onRun?.(record);
    return record;
  };
  const eventId = (): string => "ev_" + Array.from(randomBytes(16), (b) => ALPHABET[b % 62]).join("");

  // Hourly run share of a visitor-triggered run (server LambdaBuckets.share, D47 20/h + 40/h): the visitor first, then the address.
  const share = (w: Who | null): number | null => {
    if (w !== null) {
      const wait = buckets.take(`run-visitor:${w.id}`, 20, HOUR);
      if (wait !== null) return wait;
    }
    return buckets.take("run-ip", 40, HOUR);
  };

  // Server StateBody.read then parse: the doc cap first, then a STATE_INVALID mistake, then the shared-list value check.
  const checkSaved = (list: string, raw: string): void => {
    if (utf8(raw) > state.maxDocBytes) throw refusal("STATE_TOO_LARGE", STATE_TEXTS.tooLarge);
    parseBody(Buffer.from(raw, "utf8"));
    if (ruleOf(state, list).mode === "shared" && sharedRefuses(JSON.parse(raw) as Json)) throw refusal("STATE_VALUE_REFUSED", STATE_TEXTS.valueRefused);
  };

  // beforeWrite answer (server LambdaBeforeWrite): nothing = accept, {refuse} = owner text, {value} = replacement, else generic.
  const beforeWrite = async (list: string, key: string, raw: string, w: Who): Promise<string> => {
    const wait = share(w);
    if (wait !== null) throw limited(wait);
    const value = JSON.parse(raw) as Json;
    const event = { type: "write", collection: list, key, op: "set", value, visitor: visitorJson(w), page: page() };
    const r = await run("before_write", "beforeWrite", event);
    try {
      return decide(list, raw, r);
    } finally {
      emit(r);
    }
  };

  const decide = (list: string, raw: string, r: Run): string => {
    if (r.outcome !== "ok") throw refusal("STATE_REFUSED", STATE_TEXTS.refusedGeneric);
    const answer = r.result;
    if (answer === null) return raw;
    if (isObject(answer) && Object.keys(answer).length === 1 && typeof answer.refuse === "string") {
      const text = ownerText(answer.refuse);
      // As LambdaBeforeWrite: outcome stays ok, the error `Refused: <text>` tells it from an accepted save in the run history.
      r.error = { name: "Refused", message: text, stack: "" };
      throw refusal("STATE_REFUSED", text);
    }
    if (isObject(answer) && Object.keys(answer).length === 1 && Object.hasOwn(answer, "value")) {
      const replaced = JSON.stringify(answer.value);
      try {
        checkSaved(list, replaced);
      } catch (e) {
        r.outcome = "threw";
        r.result = null;
        r.error = { name: "TypeError", message: BEFORE_WRITE_TEXTS.unsavable + (e as Error).message, stack: "" };
        throw e;
      }
      return replaced;
    }
    r.outcome = "threw";
    r.result = null;
    r.error = { name: "TypeError", message: BEFORE_WRITE_TEXTS.badReturn, stack: "" };
    throw refusal("STATE_REFUSED", STATE_TEXTS.refusedGeneric);
  };

  // onSignIn answer (server LambdaSignIn): undefined = the role stays, a role or null = set or cleared; all else closes the sign-in.
  const askSignIn = async (user: User, w: Who, joined: boolean): Promise<string | null | undefined> => {
    if (share(joined ? w : null) !== null) throw signInClosed();
    const known = personNamed(user.name, person(w)?.role ?? (joined ? null : givenRole(user)));
    const visitor = { id: joined ? w.id : null, signedIn: true, user: joined || user.listed ? known.id : null, role: known.role, name: known.name };
    const r = await run("sign_in", "onSignIn", { type: "sign_in", page: page(), visitor });
    try {
      return signInAnswer(r);
    } finally {
      emit(r);
    }
  };

  const signInAnswer = (r: Run): string | null | undefined => {
    if (r.outcome !== "ok") throw signInClosed();
    const answer = r.result;
    if (answer === null) return undefined;
    if (isObject(answer)) {
      const keys = Object.keys(answer);
      if (keys.length === 0) return undefined;
      if (keys.length === 1 && typeof answer.refuse === "string") {
        const text = ownerText(answer.refuse, STATE_TEXTS.signInRefused);
        r.error = { name: "Refused", message: text, stack: "" };
        throw refusal("STATE_SIGN_IN_REFUSED", text);
      }
      const { role } = answer;
      if (keys.length === 1 && (role === null || (typeof role === "string" && state.signIn?.roles.includes(role)))) return role;
    }
    r.outcome = "threw";
    r.result = null;
    r.error = { name: "TypeError", message: SIGN_IN_TEXTS.badReturn, stack: "" };
    throw signInClosed();
  };

  return {
    dir,
    source,
    state,
    users,
    person,

    /** The caller of an API or viewer request; `{user}` is a user of the page at once, without `who` and `onSignIn`. */
    caller(v: Visitor): Who {
      const w = who(v);
      if (w.user && !store.users.has(userNamed(w.name).name)) store.signIn(w.name, {}, null, w.id);
      return w;
    },

    /** One sign-in in the server's order: `who`, `onSignIn`, then the user is kept and the guest's entries become theirs. */
    async signIn(name: string, from: Who | null): Promise<Person> {
      const user = userNamed(name);
      const w = who({ user: name });
      const joined = store.users.has(name);
      if (state.signIn?.who === "list" && !user.listed && !joined) throw refusal("STATE_SIGN_IN_REFUSED", STATE_TEXTS.signInRefused);
      const role = handlers.includes("onSignIn") ? await askSignIn(user, w, joined) : undefined;
      const guest = from !== null && !from.signedIn && !from.owner ? from.id : null;
      store.signIn(name, role === undefined ? (store.users.get(name) ?? {}) : { role }, guest, w.id);
      return person(w) as Person;
    },

    kind,
    store,
    handlers,
    endpoints,
    excluded,
    get pageUrl() {
      return pageUrl;
    },
    set pageUrl(url: string) {
      pageUrl = url;
    },
    runs: () => runs,
    clearRuns: () => {
      runs = [];
    },
    close: () => runner.close(),

    /** Whether [w] sees more than own entries of [list]. */
    mayRead: (list: string, w: Who | null): boolean => reads(state, ruleOf(state, list), w, person(w)),

    /** Throws the server's refusal when [w] may not save into or delete from [list]. */
    mayWrite(list: string, w: Who): void {
      const code = writeRefusal(state, ruleOf(state, list), w, person(w));
      if (code !== null) throw refusal(code, TEXT_OF[code]);
    },

    /** A visitor save in the server's order (StateService.put): names, access, body, beforeWrite, write; onEntry after it. */
    async save(list: string, key: string, raw: string, w: Who, ifMatch: number | "*" | null = null): Promise<Saved> {
      if (list !== "_storage" && !LIST_RE.test(list)) throw stateInvalid("list name", "use 1-32 lowercase letters, digits, - or _, starting with a letter");
      if (!KEY_RE.test(key)) throw stateInvalid("entry name", "use 1-128 letters, digits, '.', - or _, not starting with _");
      const rule = ruleOf(state, list);
      this.mayWrite(list, w);
      checkSaved(list, raw);
      let saved = raw;
      // The server never asks the owner role on a save: the owner's own saves run both handlers too.
      if (handlers.includes("beforeWrite")) saved = await beforeWrite(list, key, raw, w);
      const found = store.find(list, w.id, key);
      if (ifMatch !== null && (found === undefined || (ifMatch !== "*" && found.version !== ifMatch))) throw refusal("STATE_CONFLICT", STATE_TEXTS.conflict);
      const value = JSON.parse(saved) as Json;
      const put = store.put(list, { visitor: w.id, signedIn: w.signedIn }, key, saved, sortNumOf(state, list, value));
      if (put === null) throw refusal("STATE_CONFLICT", STATE_TEXTS.conflict);
      const { entry, created } = put;
      let after = Promise.resolve();
      if (handlers.includes("onEntry") && share(w) === null) {
        const e = { id: entry.id, key: entry.key, value: entry.value, version: entry.version, createdAt: instant(entry.createdAt), updatedAt: instant(entry.updatedAt) };
        const event = { type: "entry", id: eventId(), collection: list, op: created ? "created" : "updated", entry: e, visitor: visitorJson(w), page: page() };
        after = run("entry", "onEntry", event).then((r) => void emit(r));
      }
      return { entry, created, after };
    },

    /** A visitor or member comment (CommentService.post); owner comments fire no onComment. */
    async comment(text: string, w: Who, parentId: string | null = null): Promise<{ comment: Comment; after: Promise<void> }> {
      const body = typeof text === "string" ? cleanText(text, 2000) : null;
      if (body === null) throw new DevError("invalid_argument", OP_TEXTS.commentText, 400, "COMMENT_INVALID");
      if (parentId !== null) {
        const parent = store.comments.find((c) => c.id === parentId && !c.removed);
        if (parent === undefined) throw new DevError("invalid_argument", OP_TEXTS.commentParent, 400, "COMMENT_INVALID");
        if (parent.parentId !== null) throw new DevError("invalid_argument", OP_TEXTS.commentThread, 400, "COMMENT_INVALID");
      }
      if (store.liveComments().length >= 500) throw new DevError("quota", OP_TEXTS.commentsFull, 409, "COMMENT_LIMIT");
      const author = w.owner ? "owner" : w.signedIn ? "member" : "visitor";
      const comment = store.addComment({ parentId, author, authorName: null, text: body });
      let after = Promise.resolve();
      if (author !== "owner" && handlers.includes("onComment") && share(null) === null) {
        const event = { type: "comment", id: eventId(), comment: { ...comment } as unknown as Json, visitor: guestJson({ id: null, signedIn: author === "member" }), page: page() };
        after = run("comment", "onComment", event).then((r) => void emit(r));
      }
      return { comment, after };
    },

    /** `POST /_bp/lambda/v1/{name}` (server LambdaHostHandler): buckets, endpoint, body, one run, the answer or a refusal. */
    async call(name: string, body: Buffer | null, w: Who): Promise<Json> {
      if (!ENDPOINT_NAME.test(name)) throw refusal("STATE_UNAVAILABLE", STATE_TEXTS.unavailable);
      const ran = share(w);
      if (ran !== null) throw limited(ran);
      if (!endpoints.includes(name)) throw refusal("STATE_UNAVAILABLE", STATE_TEXTS.unavailable);
      if (body !== null && body.length > ENDPOINT_INPUT_BYTES) throw refusal("STATE_TOO_LARGE", STATE_TEXTS.tooLarge);
      const input = body === null || body.length === 0 ? null : (JSON.parse(parseBody(body)) as Json);
      const r = emit(await run("endpoint", name, { body: input, visitor: visitorJson(w), page: page() }));
      if (r.outcome === "ok") return r.result;
      if (r.outcome === "wall" || r.outcome === "cpu") throw refusal("LAMBDA_TIMEOUT", LAMBDA_TEXTS.timeout);
      throw refusal("LAMBDA_FAILED", LAMBDA_TEXTS.failed);
    },
  };
}
