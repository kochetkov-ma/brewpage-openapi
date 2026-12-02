/// <reference types="node" />
// `dev --live <link>`: bp.data, bp.comments and bp.site read the real publication with existing owner proof; nothing is written.
import { accountBase, baseUrl, CliError, EXIT, ownerToken, readReceipts, receiptsPath, refused, send } from "./api.js";
import type { Json } from "./core.js";
import type { LiveSource } from "./ops.js";
import { readPublished } from "./publish.js";
import type { Comment, Entry } from "./store.js";

const MAX_PAGES = 20;
const sameLink = (a: string, b: string): boolean => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

/** The publication behind [link]: this folder's `.brewpage/publish.json`, else the newest receipt with that link. */
export async function resolveLive(link: string, dir: string, env: NodeJS.ProcessEnv, tokenFile?: string) {
  const published = readPublished(dir);
  const receipts = await readReceipts(receiptsPath(env));
  const receipt = receipts.filter((r) => sameLink(r.link, link)).at(-1);
  const target = published !== null && sameLink(published.link, link) ? { type: published.type, namespace: published.namespace, id: published.id } : receipt !== undefined ? { type: null, namespace: receipt.namespace, id: receipt.id } : null;
  if (target === null) throw new CliError(EXIT.USAGE, `Live mode needs a page you published: ${link} is not in .brewpage/publish.json or the receipts file ${receiptsPath(env)}.`);
  const token = (await ownerToken(env, tokenFile)) ?? receipt?.ownerToken ?? null;
  if (token === null) throw new CliError(EXIT.USAGE, "Live mode needs owner proof: set BREWPAGE_OWNER_TOKEN, or publish the page with brewpage-data publish first.");
  return { ...target, token };
}

/** Read side of the real publication; every answer is fetched again per run (a run sees one snapshot). */
export function liveSource(target: { type: "html" | "site" | null; namespace: string; id: string; token: string }, env: NodeJS.ProcessEnv): LiveSource {
  const base = baseUrl(env.BREWPAGE_URL);
  const owner = { "X-Owner-Token": target.token };
  const at = `${encodeURIComponent(target.namespace)}/${encodeURIComponent(target.id)}`;
  const get = async (url: string, headers: Record<string, string> = {}): Promise<Response> => {
    const res = await send(url, { method: "GET", headers });
    if (!res.ok) throw await refused(res);
    return res;
  };
  return {
    async list(list) {
      const out: Entry[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < MAX_PAGES; i++) {
        const q = new URLSearchParams({ order: "createdAt", limit: "500", ...(cursor === null ? {} : { cursor }) });
        const res = await fetchList(get, `${base}/api/${at}/state/${encodeURIComponent(list)}?${q}`, owner);
        if (res === null) return out;
        for (const e of res.items) {
          const t = (s: string): number => Date.parse(s);
          // The owner route names a visitor by a 6-hex alias, never the run's v_ id; author entries are null on both.
          out.push({ id: e.id, key: e.key, raw: JSON.stringify(e.value), value: e.value, visitor: e.visitor === null ? null : `v_${e.visitor}`, signedIn: false, createdAt: t(e.createdAt), updatedAt: t(e.updatedAt), version: e.version, seq: out.length + 1, sortNum: null });
        }
        cursor = res.next;
        if (cursor === null) return out;
      }
      return out;
    },
    async comments() {
      const out: Comment[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < MAX_PAGES; i++) {
        const q = new URLSearchParams({ limit: "50", ...(cursor === null ? {} : { cursor }) });
        const page = (await (await get(`${accountBase(base)}/api/account/comments/${at}?${q}`)).json()) as { items: (Comment & { deleted?: boolean })[]; next: string | null };
        for (const c of page.items) if (c.deleted !== true) out.push({ id: c.id, parentId: c.parentId, author: c.author, authorName: c.authorName, text: c.text, createdAt: c.createdAt });
        cursor = page.next;
        if (cursor === null) break;
      }
      return out;
    },
    async site() {
      const members = new Map<string, Buffer>();
      // A receipt does not say html or site: the HTML source route answers only for a page.
      if (target.type !== "site") {
        const res = await send(`${base}/api/html/${at}/source`, { method: "GET", headers: owner });
        if (res.ok) {
          members.set("index.html", Buffer.from(((await res.json()) as { content: string }).content, "utf8"));
          return members;
        }
        if (target.type === "html") throw await refused(res);
        await res.body?.cancel();
      }
      const info = (await (await get(`${base}/api/sites/${at}`, owner)).json()) as { files: { path: string }[] };
      for (const f of info.files) {
        const res = await get(`${base}/api/sites/${at}/files/${f.path.split("/").map(encodeURIComponent).join("/")}`);
        members.set(f.path, Buffer.from(await res.arrayBuffer()));
      }
      return members;
    },
  };
}

// A list the page never declared answers an empty page; a 404 (no Page data yet) reads as no entries.
async function fetchList(get: (url: string, headers?: Record<string, string>) => Promise<Response>, url: string, headers: Record<string, string>) {
  try {
    return (await (await get(url, headers)).json()) as { items: { id: string; key: string; value: Json; visitor: string | null; createdAt: string; updatedAt: string; version: number }[]; next: string | null };
  } catch (e) {
    if (e instanceof CliError && e.exitCode === EXIT.REFUSED && /STATE_UNAVAILABLE/.test(e.message)) return null;
    throw e;
  }
}
