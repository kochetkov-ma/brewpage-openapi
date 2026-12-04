import { z } from "zod";
import type { CompactContext, PublicationKind, Refusal, Target, ToolAnswer } from "./context.js";

const KINDS: readonly PublicationKind[] = ["html", "site", "file", "json", "kv"];
const LINK_TEXT = "A BrewPage address as opened in a browser: subdomain, link name, brewpage.app/<ns>/<id>, or the owner's custom domain. " +
  "Use it instead of kind, namespace and id. Copy it whole; never split it. Unsure? get_guide topic=links.";
/** `link` of read_publication: reading needs only what a browser needs. */
export const readerLink = z.string().trim().min(1).max(2048).optional().describe(LINK_TEXT);
/** `link` of owner tools: it names the target; proof still comes from the account, ownerToken or manageUrl. */
export const ownerLink = z.string().trim().min(1).max(2048).optional().describe(`${LINK_TEXT} A link by itself never grants management.`);
export const NAMESPACE_TEXT = "Namespace exactly as a receipt or list returned it: public for public pages, else the link-only word. " +
  "With a link send `link`, never rebuild namespace or id from it (get_guide topic=links)";
export const ID_TEXT = "Publication id exactly as a receipt or list returned it, never part of a host name; with a link send `link` (get_guide topic=links)";
/** `id` that also takes a secret's ref. */
export const ID_OR_REF_TEXT = "Publication id exactly as a receipt or list returned it, or a secret's 10-character ref; never part of a host name: " +
  "with a link send `link` (get_guide topic=links)";
/** Guide pointer every link and owner-proof refusal ends with. */
const LINKS_TOPIC = "Unsure? get_guide topic=links.";

export const LINK_MIXED: Refusal = { why: "`link` names the publication by itself.",
  next: `Send link alone (add password or owner proof when needed), or kind, namespace and id without link. ${LINKS_TOPIC}` };
export const LINK_IS_MANAGE: Refusal = { why: "This is a private management link.", next: "Send it as manageUrl alone." };
const LINK_INVALID: Refusal = { why: "`link` is not a BrewPage publication address.",
  next: `Send the exact address the user opens in a browser, starting with https://. ${LINKS_TOPIC}` };
/** Same text for a missing, hidden, deleted or protected publication: no existence oracle. */
export const READ_MISS: Refusal = { why: "This link does not open for reading: it may be mistyped, password-protected, hidden, deleted or expired.",
  next: "Re-check the exact link, add `password` if the page has one. If kind, namespace and id came from a link's host name, send the whole link as `link` " +
    "(get_guide topic=links). Tell the user the link does not open; do not retry with guessed ids." };
export const PASSWORD_ASK: Refusal = { why: "This publication is password-protected.",
  next: "Ask the user for its password and send it as `password` with the same link." };
export const OWNER_PROOF_NEEDED: Refusal = { why: "Reading needs only the link; this change needs owner proof.",
  next: `Connect the owning account, or send ownerToken, or the manageUrl alone. ${LINKS_TOPIC}` };
/** Next step of an incomplete target. */
export const TARGET_NEXT = `Send the browser address as link, or kind, namespace and id exactly as the receipt returned them. ${LINKS_TOPIC}`;

export interface ResolvedLink extends Target { link: string; passwordRequired: boolean; path?: string }
interface LinkArgs { link?: string; kind?: string; namespace?: string; id?: string; manageUrl?: string }

/** Refusal when `link` comes with another target field. */
export function linkConflict(args: LinkArgs): Refusal | undefined {
  if (args.link === undefined) return;
  if ([args.kind, args.namespace, args.id, args.manageUrl].some((value) => value !== undefined)) return LINK_MIXED;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** The http(s) URL of a supplied address; a bare host gets https://. */
function parsedLink(ctx: CompactContext, input: string): URL | Refusal {
  const text = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  if (!URL.canParse(text)) return LINK_INVALID;
  const url = new URL(text);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || !url.hostname.includes(".")) return LINK_INVALID;
  const accountHost = URL.canParse(ctx.accountOrigin) ? new URL(ctx.accountOrigin).host : "";
  if (url.pathname.startsWith("/manage/") || /^#k=/.test(url.hash) || (url.host === accountHost && url.pathname.startsWith("/p/"))) return LINK_IS_MANAGE;
  return url;
}

/** Resolves a browser address with the anonymous resolver (no owner proof); `miss` = it does not open. */
export async function resolveLink(ctx: CompactContext, input: string): Promise<{ resolved: ResolvedLink } | { refusal: Refusal } | { miss: true }> {
  const url = parsedLink(ctx, input);
  if (!(url instanceof URL)) return { refusal: url };
  const answer = await ctx.api("GET", ctx.withQuery(ctx.apiPath("links", "resolve"), [["url", url.href]]));
  const data = record(answer.data);
  if (answer.status === 404 || answer.status === 410) return { miss: true };
  if (answer.status === 400 && data.code === "LINK_IS_MANAGE") return { refusal: LINK_IS_MANAGE };
  if (answer.status === 400 && data.code === "LINK_INVALID") return { refusal: LINK_INVALID };
  if (!answer.ok) {
    const retry = answer.headers.get("Retry-After");
    return { refusal: { why: `BrewPage could not resolve the link (${answer.status}${typeof data.code === "string" ? ` ${data.code}` : ""}).`,
      next: retry ? `Retry after ${retry} seconds.` : "Retry once later; if it repeats, send the receipt's kind, namespace and id." } };
  }
  const { kind, namespace, id, link, passwordRequired, path } = data;
  if (!KINDS.includes(kind as PublicationKind) || typeof namespace !== "string" || !/^[a-z0-9-]{1,32}$/.test(namespace) ||
    typeof id !== "string" || !/^[A-Za-z0-9]{10}$/.test(id) || typeof link !== "string" || !/^https?:\/\//i.test(link) ||
    typeof passwordRequired !== "boolean" || (path !== null && path !== undefined && typeof path !== "string")) {
    return { refusal: { why: "BrewPage returned an invalid link resolution.", next: "Retry once; if it repeats, send the receipt's kind, namespace and id." } };
  }
  return { resolved: { kind: kind as PublicationKind, namespace, id, link, passwordRequired, ...(typeof path === "string" && path ? { path } : {}) } };
}

/** Miss answer shared by link and target reads. */
export function readMiss(ctx: CompactContext, operation: string): ToolAnswer {
  return ctx.text(`Failed to ${operation}: ${READ_MISS.why}\nNext: ${READ_MISS.next}`, true);
}
