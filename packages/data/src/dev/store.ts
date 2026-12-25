/// <reference types="node" />
// Dev store: Page data entries (raw JSON text as saved), comments, site members, notices; memory or `.brewpage/dev-state.json`.
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";
import type { Json } from "./core.js";

export interface Entry {
  id: string;
  key: string;
  raw: string;
  value: Json;
  /** Writer's `v_` id, null for author (owner and lambda) entries. */
  visitor: string | null;
  signedIn: boolean;
  createdAt: number;
  updatedAt: number;
  version: number;
  seq: number;
  sortNum: number | null;
}

export interface Comment {
  id: string;
  parentId: string | null;
  author: "visitor" | "member" | "owner";
  authorName: string | null;
  text: string;
  createdAt: string;
}

export type NoticeChannel = "telegram" | "email";

export interface Notice {
  title: string;
  text: string;
  link?: string;
  /** As the code gave it, without repeats; missing when left out or null, `[]` = the notice on the site only. */
  channels?: NoticeChannel[];
}

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".md": "text/markdown",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".xml": "application/xml",
  ".woff2": "font/woff2",
};
export const contentTypeOf = (path: string): string => TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";

/** Why a folder file is no member (05 L7): the code, the data settings, dev state, reserved _bp/, dot paths, node_modules. */
export function excludedReason(path: string): string | null {
  if (path === "lambda.js") return "server code, published as the lambda field";
  if (path === "state.json") return "Page data settings, published as the state field";
  if (path.startsWith("_bp/")) return "reserved path";
  if (path.split("/").some((p) => p === "node_modules")) return "node_modules";
  if (path.split("/").some((p) => p.startsWith("."))) return "dot path (local only)";
  return null;
}

/** Folder files that publish as members, with their bytes, and the files left out with why. */
export function readMembers(dir: string, signIn = false): { members: Map<string, Buffer>; excluded: { path: string; reason: string }[] } {
  const out = new Map<string, Buffer>();
  const excluded: { path: string; reason: string }[] = [];
  const walk = (at: string): void => {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const e of entries) {
      const full = join(at, e.name);
      const path = relative(dir, full).split(sep).join("/");
      // A page without `signIn` may have a users.json of its own.
      const reason = signIn && path === "users.json" ? "users of the local sign-in, never published" : excludedReason(path);
      if (reason !== null) {
        excluded.push({ path: e.isDirectory() ? `${path}/` : path, reason });
        continue;
      }
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.set(path, readFileSync(full));
    }
  };
  walk(dir);
  excluded.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { members: new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1))), excluded };
}

/** The server's instant text (Java `Instant.toString()` at millisecond precision): no fraction when it is zero. */
export const instant = (ms: number): string => new Date(ms).toISOString().replace(/\.000Z$/, "Z");
// Base64url ids of 22 characters, as the server's public entry and comment ids.
export const publicId = (): string => randomBytes(16).toString("base64url");

interface Saved {
  lists: Record<string, Entry[]>;
  comments: (Comment & { removed: boolean })[];
  notices: Notice[];
  site: Record<string, string>;
  seq: number;
  users?: Record<string, SignedUser>;
}

/** What changed of a fake user since users.json, by its name; an address the author added has a record of its own. */
export interface SignedUser {
  /** The key is an address added by the author, not a name of users.json. */
  email?: string;
  /** The `u_` id once it is no longer the first one: deleted, or taken over from an invitation. */
  id?: string;
  /** Invited, or deleted, by the author. */
  listed?: boolean;
  /** Only when the author or `onSignIn` gave or cleared one, else the role of users.json counts. */
  role?: string | null;
  blocked?: boolean;
  addedAt?: number;
  firstSignInAt?: number;
  /** Missing = not signed in here since they were added. */
  lastSignInAt?: number;
}

export class Store {
  lists = new Map<string, Entry[]>();
  comments: (Comment & { removed: boolean })[] = [];
  notices: Notice[] = [];
  site = new Map<string, Buffer>();
  users = new Map<string, SignedUser>();
  #seq = 0;
  #clock = 0;

  /** [file]: the dev-state file (null = memory); loaded once, written after every change. */
  constructor(
    readonly initialSite: Map<string, Buffer>,
    readonly file: string | null = null,
  ) {
    this.site = new Map(initialSite);
    if (file !== null) this.#load(file);
  }

  #load(file: string): void {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    const saved = JSON.parse(text) as Saved;
    this.lists = new Map(Object.entries(saved.lists ?? {}));
    this.comments = saved.comments ?? [];
    this.notices = saved.notices ?? [];
    for (const [path, body] of Object.entries(saved.site ?? {})) this.site.set(path, Buffer.from(body, "utf8"));
    this.users = new Map(Object.entries(saved.users ?? {}));
    this.#seq = saved.seq ?? 0;
  }

  /** Writes the dev-state file (data members written by bp.site.write only); no-op in memory. */
  save(): void {
    if (this.file === null) return;
    const written = [...this.site].filter(([p, b]) => !this.initialSite.get(p)?.equals(b));
    const saved: Saved = {
      lists: Object.fromEntries(this.lists),
      comments: this.comments,
      notices: this.notices,
      site: Object.fromEntries(written.map(([p, b]) => [p, b.toString("utf8")])),
      seq: this.#seq,
      users: Object.fromEntries(this.users),
    };
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(saved));
    renameSync(`${this.file}.tmp`, this.file);
  }

  /** Monotonic milliseconds: two writes in one millisecond still order by time. */
  now(): number {
    this.#clock = Math.max(Date.now(), this.#clock + 1);
    return this.#clock;
  }

  reset(): void {
    this.lists.clear();
    this.comments = [];
    this.notices = [];
    this.site = new Map(this.initialSite);
    this.users.clear();
    this.save();
  }

  /** Keeps a signed-in user and moves the guest's entries to them; one same list and key on both sides = nothing moves (server). */
  signIn(name: string, user: SignedUser, from: string | null, to: string): void {
    this.users.set(name, user);
    const all = [...this.lists].flatMap(([list, entries]) => entries.map((e) => ({ list, e })));
    const own = all.filter(({ e }) => from !== null && e.visitor === from);
    if (!own.some(({ list, e }) => this.find(list, to, e.key) !== undefined)) for (const { e } of own) Object.assign(e, { visitor: to, signedIn: true });
    this.save();
  }

  entries(list: string): Entry[] {
    let l = this.lists.get(list);
    if (l === undefined) this.lists.set(list, (l = []));
    return l;
  }

  find(list: string, visitor: string | null, key: string): Entry | undefined {
    return this.lists.get(list)?.find((e) => e.visitor === visitor && e.key === key);
  }

  /** Upsert by (list, visitor, key); `insertOnly` answers null when the key is taken. */
  put(
    list: string,
    writer: { visitor: string | null; signedIn: boolean },
    key: string,
    raw: string,
    sortNum: number | null = null,
    insertOnly = false,
  ): { entry: Entry; created: boolean } | null {
    const value = JSON.parse(raw) as Json;
    const found = this.find(list, writer.visitor, key);
    const now = this.now();
    if (found !== undefined) {
      if (insertOnly) return null;
      Object.assign(found, { raw, value, sortNum, version: found.version + 1, updatedAt: now });
      this.save();
      return { entry: found, created: false };
    }
    const entry: Entry = { id: publicId(), key, raw, value, visitor: writer.visitor, signedIn: writer.signedIn, createdAt: now, updatedAt: now, version: 1, seq: ++this.#seq, sortNum };
    this.entries(list).push(entry);
    this.save();
    return { entry, created: true };
  }

  remove(list: string, match: (e: Entry) => boolean): boolean {
    const l = this.lists.get(list);
    const i = l?.findIndex(match) ?? -1;
    if (l === undefined || i < 0) return false;
    l.splice(i, 1);
    this.save();
    return true;
  }

  addComment(c: Omit<Comment, "id" | "createdAt">): Comment {
    const comment = { ...c, id: publicId(), createdAt: instant(this.now()), removed: false };
    this.comments.push(comment);
    this.save();
    return view(comment);
  }

  removeComment(id: string): boolean {
    const found = this.comments.find((c) => c.id === id && !c.removed);
    if (found === undefined) return false;
    found.removed = true;
    this.save();
    return true;
  }

  /** Live comments in the server's reader order: newest thread first, replies oldest first. */
  liveComments(): Comment[] {
    const threadOf = (c: Comment): number => this.comments.findIndex((x) => x.id === (c.parentId ?? c.id));
    return this.comments
      .map((c, i) => ({ c, i, t: threadOf(c) }))
      .sort((a, b) => b.t - a.t || a.i - b.i)
      .filter(({ c }) => !c.removed)
      .map(({ c }) => view(c));
  }

  notice(n: Notice): void {
    this.notices.push(n);
    this.save();
  }

  writeSite(path: string, bytes: Buffer): void {
    this.site.set(path, bytes);
    this.save();
  }
}

const view = ({ removed: _removed, ...c }: Comment & { removed: boolean }): Comment => c;

export interface Item {
  id: string;
  key: string;
  value: Json;
  visitor: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** The item shape of bp.data.list and createDev().data.list (server LambdaDataOps). */
export const item = (e: Entry): Item => ({
  id: e.id,
  key: e.key,
  value: e.value,
  visitor: e.visitor,
  createdAt: instant(e.createdAt),
  updatedAt: instant(e.updatedAt),
  version: e.version,
});
