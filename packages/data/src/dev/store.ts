/// <reference types="node" />
// In-memory dev store: Page data entries, comments, site members, notices; the shape the server's owner routes answer.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import type { Json } from "./core.js";

export interface Entry {
  id: string;
  key: string;
  value: Json;
  visitor: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  seq: number;
}

export interface Comment {
  id: string;
  parentId: string | null;
  author: "visitor" | "member" | "owner";
  authorName: string | null;
  text: string;
  createdAt: string;
}

export interface Member {
  path: string;
  contentType: string;
  sizeBytes: number;
}

export interface Notice {
  title: string;
  text: string;
  link?: string;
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

// Never a member (05 L7): the code, the data settings, dev state, reserved _bp/, dot paths and node_modules.
const excluded = (path: string): boolean =>
  path === "lambda.js" || path === "state.json" || path.startsWith("_bp/") || path.split("/").some((p) => p.startsWith(".") || p === "node_modules");

/** Folder files that publish as members, with their bytes. */
export function readMembers(dir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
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
      if (excluded(path)) continue;
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.set(path, readFileSync(full));
    }
  };
  walk(dir);
  return new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1)));
}

const iso = (): string => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
// Base64url ids of 22 characters, as the server's public entry and comment ids.
export const publicId = (): string => randomBytes(16).toString("base64url");

export class Store {
  lists = new Map<string, Entry[]>();
  comments: (Comment & { removed: boolean })[] = [];
  notices: Notice[] = [];
  site = new Map<string, Buffer>();
  #seq = 0;

  constructor(readonly initialSite: Map<string, Buffer>) {
    this.site = new Map(initialSite);
  }

  reset(): void {
    this.lists.clear();
    this.comments = [];
    this.notices = [];
    this.site = new Map(this.initialSite);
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
  put(list: string, visitor: string | null, key: string, value: Json, insertOnly = false): { entry: Entry; created: boolean } | null {
    const found = this.find(list, visitor, key);
    if (found !== undefined) {
      if (insertOnly) return null;
      found.value = value;
      found.version++;
      found.updatedAt = iso();
      return { entry: found, created: false };
    }
    const now = iso();
    const entry: Entry = { id: publicId(), key, value, visitor, createdAt: now, updatedAt: now, version: 1, seq: ++this.#seq };
    this.entries(list).push(entry);
    return { entry, created: true };
  }

  remove(list: string, match: (e: Entry) => boolean): boolean {
    const l = this.lists.get(list);
    const i = l?.findIndex(match) ?? -1;
    if (l === undefined || i < 0) return false;
    l.splice(i, 1);
    return true;
  }

  addComment(c: Omit<Comment, "id" | "createdAt">): Comment {
    const comment = { ...c, id: publicId(), createdAt: iso(), removed: false };
    this.comments.push(comment);
    return view(comment);
  }

  liveComments(): Comment[] {
    return this.comments.filter((c) => !c.removed).map(view);
  }
}

const view = ({ removed: _removed, ...c }: Comment & { removed: boolean }): Comment => c;

/** The item shape of bp.data.list and createDev().data.list. */
export const item = (e: Entry): { id: string; key: string; value: Json; visitor: string | null; createdAt: string; updatedAt: string; version: number } => ({
  id: e.id,
  key: e.key,
  value: e.value,
  visitor: e.visitor,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
  version: e.version,
});
