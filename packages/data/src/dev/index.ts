/// <reference types="node" />
// brewpage-data/dev: run lambda.js locally as on the server (same engine wasm, runner core, outcomes, texts, limits).
import { randomBytes } from "node:crypto";
import type { Json, LogLine } from "./core.js";
import type { AccountPublication, FetchStubs, LiveSource } from "./ops.js";
import { createProject, DevError, parseBody, who, type Run, type Visitor } from "./project.js";
import { startServer, type DevServer } from "./server.js";
import { item, type Comment, type Item, type Notice } from "./store.js";

export type { Json, LogLine, Outcome, RunError, Trigger } from "./core.js";
export type { AccountPublication, CallRecord, FetchRequest, FetchStub, FetchStubs } from "./ops.js";
export type { Comment, Item, Notice, NoticeChannel } from "./store.js";
export type { DevServer } from "./server.js";
export { DevError, type Run, type Visitor } from "./project.js";

export interface DevOptions {
  /** Project folder: lambda.js, state.json and the page files (default "."). */
  dir?: string;
  /** lambda.js source instead of `<dir>/lambda.js`. */
  source?: string;
  /** state.json value instead of `<dir>/state.json` (absent = {}). */
  state?: Json;
  /** "site" when the folder has more than index.html, else "html"; bp.site.write needs a site. */
  kind?: "html" | "site";
  /** The page address handlers see in event.page.url (default http://localhost:8787/; listen() sets its own). */
  url?: string;
  /** Answers for absolute fetch() by exact URL; unlisted URLs fail unless `network` is true. */
  fetch?: FetchStubs;
  /** Let fetch() reach the real network for unlisted public https:// URLs (prod policy, from this machine). */
  network?: boolean;
  /** The owner setting "account read" (bp.account), off by default as on the server. */
  accountRead?: boolean;
  /** Publications of the owner's profile that bp.account sees. */
  account?: AccountPublication[];
  /** File-backed store (the CLI uses `.brewpage/dev-state.json`); default memory. */
  stateFile?: string | null;
  /** Live mode: bp.data, bp.comments and bp.site read the real page; every write is refused. */
  live?: LiveSource | null;
  /** Each finished run, as the terminal and the viewer show it. */
  onRun?: (run: Run) => void;
}

export interface Dev {
  /** A visitor save into `list` (beforeWrite, then the write, then onEntry); resolves after onEntry ended. */
  entry(list: string, value: Json, options?: { as?: Visitor; key?: string }): Promise<{ id: string; key: string; version: number }>;
  /** A visitor (or member) comment; resolves after onComment ended. */
  comment(text: string, options?: { as?: Visitor; parentId?: string; member?: boolean }): Promise<Comment>;
  /** The page's `await bp.lambda(name, body)`: the endpoint's answer, or a DevError as the page would get. */
  call(name: string, body?: Json, options?: { as?: Visitor }): Promise<Json>;
  data: { list(list: string): Item[] };
  comments(): Comment[];
  site(): Record<string, string>;
  notices(): Notice[];
  runs(): Run[];
  logs(): LogLine[];
  /** Sets the default visitor of later calls. */
  as(visitor: Visitor): Dev;
  /** Empty store, comments, notices and runs; site files back to the folder's. */
  reset(): Promise<void>;
  /** Serves the page, the visitor API, endpoints and the viewer on localhost (0 = any free port). */
  listen(port?: number): Promise<DevServer>;
  close(): Promise<void>;
  readonly handlers: string[];
  readonly endpoints: string[];
  /** What BrewPage would ignore or not run as here: unknown state.json keys, onComment without visitor comments. */
  readonly warnings: string[];
}

const COMMENTS_NOTE = "onComment: on BrewPage it runs only where visitors can comment (public pages, else turn comments on: " +
  "manage page Comments or MCP publication_settings comments); here comments are always on.";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const random62 = (n: number): string => Array.from(randomBytes(n), (b) => ALPHABET[b % 62]).join("");

/** Starts a local Brew Lambda for one project folder: memory store, captured notices, no port unless listen() is called. */
export async function createDev(options: DevOptions = {}): Promise<Dev> {
  const project = await createProject(options);
  let current: Visitor = "visitor-1";
  let server: DevServer | null = null;

  const dev: Dev = {
    handlers: project.handlers,
    endpoints: project.endpoints,
    warnings: [...project.state.ignored.map((n) => `notice state-config-ignored: ${n}`), ...(project.handlers.includes("onComment") ? [COMMENTS_NOTE] : [])],
    async entry(list, value, opts = {}) {
      const text = JSON.stringify(value);
      if (text === undefined) throw new DevError("invalid_argument", "The request has a mistake: it is not valid JSON. Nothing was changed.", 400, "STATE_INVALID");
      const saved = await project.save(list, opts.key ?? random62(16), parseBody(Buffer.from(text, "utf8")), who(opts.as ?? current));
      await saved.after;
      return { id: saved.entry.id, key: saved.entry.key, version: saved.entry.version };
    },
    async comment(text, opts = {}) {
      const base = who(opts.as ?? current);
      const { comment, after } = await project.comment(text, opts.member === true ? { ...base, signedIn: true } : base, opts.parentId ?? null);
      await after;
      return comment;
    },
    async call(name, body = null, opts = {}) {
      return project.call(name, Buffer.from(JSON.stringify(body) ?? "null", "utf8"), who(opts.as ?? current));
    },
    data: {
      list: (list) => [...(project.store.lists.get(list) ?? [])].sort((a, b) => a.seq - b.seq).map(item),
    },
    comments: () => project.store.liveComments(),
    site: () => Object.fromEntries([...project.store.site].map(([p, b]) => [p, b.toString("utf8")])),
    notices: () => structuredClone(project.store.notices),
    runs: () => [...project.runs()],
    logs: () => project.runs().flatMap((r) => r.logs),
    as(visitor) {
      current = visitor;
      return dev;
    },
    async reset() {
      project.store.reset();
      project.clearRuns();
    },
    async listen(port = 0) {
      server ??= await startServer(project, { port });
      return server;
    },
    async close() {
      await server?.close();
      project.close();
    },
  };
  return dev;
}
