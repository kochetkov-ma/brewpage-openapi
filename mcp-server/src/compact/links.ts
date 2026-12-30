import { z } from "zod";
import type { CompactContext, FailureReason, PublicationKind, Refusal, Target, ToolAnswer } from "./context.js";
import { notDone } from "./guidance.js";

const KINDS: readonly PublicationKind[] = ["html", "site", "file", "json", "kv"];
const LINK_TEXT = "A BrewPage address as opened in a browser: subdomain, link name, brewpage.app/<ns>/<id>, or the owner's custom domain. " +
  "Use it instead of kind, namespace and id. Copy it whole; never split it. Unsure? get_guide topic=links.";
/** Owner tools are never called on a link alone. */
export const NO_PROOF_NO_CALL = "Without owner proof (connected owning account, ownerToken or manageUrl), do not call owner tools: ask the user for one.";
/** `link` of read_publication: reading needs only what a browser needs. */
export const readerLink = z.string().trim().min(1).max(2048).optional().describe(LINK_TEXT);
/** `link` of owner tools: it names the target; proof still comes from the account, ownerToken or manageUrl. */
export const ownerLink = z.string().trim().min(1).max(2048).optional().describe(`${LINK_TEXT} A link by itself never grants management. ${NO_PROOF_NO_CALL}`);
export const NAMESPACE_TEXT = "Namespace exactly as a receipt or list returned it: public for public pages, else the link-only word. " +
  "With a link send `link`, never rebuild namespace or id from it (get_guide topic=links)";
export const ID_TEXT = "Publication id exactly as a receipt or list returned it, never part of a host name; with a link send `link` (get_guide topic=links)";
/** `id` that also takes a secret's ref. */
export const ID_OR_REF_TEXT = "Publication id exactly as a receipt or list returned it, or a secret's 10-character ref; never part of a host name: " +
  "with a link send `link` (get_guide topic=links)";
/** Guide pointer every link and owner-proof refusal ends with. */
const LINKS_TOPIC = "Unsure? get_guide topic=links.";

export const LINK_MIXED: Refusal = { why: "`link` names the publication by itself.",
  next: `Send link alone (add password or owner proof when needed), or kind, namespace and id without link. ${LINKS_TOPIC}`, code: "link_mixed" };
export const LINK_IS_MANAGE: Refusal = { why: "This is a private management link.", next: "Send it as manageUrl alone.", code: "link_is_manage" };
const LINK_INVALID: Refusal = { why: "`link` is not a BrewPage publication address.",
  next: `Send the exact address the user opens in a browser, starting with https://. ${LINKS_TOPIC}`, code: "link_invalid" };
/** Why a miss never leads to another address. */
export const NO_GUESSING = "never guess another address: it may open someone else's page.";
/** Same text for a missing, hidden, deleted or protected publication: no existence oracle. */
export const READ_MISS: Refusal = { why: "This link does not open for reading: it may be mistyped, password-protected, hidden, deleted or expired.",
  next: "Re-check the exact link, add `password` if the page has one. If kind, namespace and id came from a link's host name, send the whole link as `link` " +
    `(get_guide topic=links). Tell the user the link does not open; ${NO_GUESSING}`, reason: "api_not_found", code: "read_miss" };
/** A secret link or kind secret beside `link`: secrets are named by ref, and opening their link spends a view. */
export const SECRET_BY_LINK: Refusal = { why: "A one-time secret is never named by a link: opening a secret link spends a view, and its content is never read here.",
  next: 'To check, change or delete your own secret, send {"kind":"secret","id":"<ref>"} with the ref from publish or list_publications, ' +
    "or its manage link alone as manageUrl.", code: "secret_by_link" };
export const PASSWORD_ASK: Refusal = { why: "This publication is password-protected.",
  next: "Ask the user for its password and send it as `password` with the same link.", code: "password_needed" };
/** Only the person holds the proof: a guided answer, never a tool error. */
export const OWNER_PROOF_NEEDED: Refusal = { why: "Reading needs only the link; this change needs owner proof.",
  next: `Ask the user for the owner token or the manage link (or to connect the owning account), then send it; do not retry without one. ${LINKS_TOPIC}`,
  reason: "owner_proof", code: "owner_proof_needed" };
/** Next step of an incomplete target. */
export const TARGET_NEXT = `Send the browser address as link, or kind, namespace and id exactly as the receipt returned them. ${LINKS_TOPIC}`;

/** `linkPassword`: the link's `?p=` reader password, if any. */
export interface ResolvedLink extends Target { link: string; passwordRequired: boolean; path?: string; linkPassword?: string }
interface LinkArgs { link?: string; kind?: string; namespace?: string; id?: string; manageUrl?: string }

/** Refusal when `link` comes with kind secret or another target field; a `kind` is compared once the link is resolved. */
export function linkConflict(args: LinkArgs): Refusal | undefined {
  if (args.link === undefined) return;
  if (args.kind === "secret") return SECRET_BY_LINK;
  if ([args.namespace, args.id, args.manageUrl].some((value) => value !== undefined)) return LINK_MIXED;
}

/** Refusal when a `kind` beside `link` is not what the link opens. */
export const linkKindConflict = (sent: string | undefined, { kind }: ResolvedLink): Refusal | undefined =>
  sent === undefined || sent === kind ? undefined : LINK_MIXED;

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// As the backend resolver: `scheme://` is absolute, `host:port/...` is scheme-less, any other `scheme:` is no link.
const ABSOLUTE = /^[a-z][a-z0-9+.-]*:\/\//i;
const OTHER_SCHEME = /^[a-z][a-z0-9+.-]*:(?![0-9])/i;
const hostname = (origin: string) => URL.canParse(origin) ? new URL(origin).hostname : "";

/** The http(s) URL of a supplied address; a bare host gets https://. Manage and secret shapes count only on BrewPage's own hosts. */
function parsedLink(ctx: CompactContext, input: string): URL | Refusal {
  const text = ABSOLUTE.test(input) ? input : input.startsWith("//") ? `https:${input}` : OTHER_SCHEME.test(input) ? undefined : `https://${input}`;
  if (text === undefined || !URL.canParse(text)) return LINK_INVALID;
  const url = new URL(text);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || !url.hostname.includes(".")) return LINK_INVALID;
  const apex = hostname(ctx.publicOrigin);
  const onApex = url.hostname === apex || url.hostname === `www.${apex}`;
  if (onApex && (url.pathname === "/manage" || url.pathname.startsWith("/manage/") || /^#k=/.test(url.hash))) return LINK_IS_MANAGE;
  if (url.hostname === hostname(ctx.accountOrigin) && url.pathname.startsWith("/p/")) return LINK_IS_MANAGE;
  if (onApex && url.pathname.startsWith("/secret/")) return SECRET_BY_LINK;
  return url;
}

/** Failure class of an API status. */
export function statusReason(status: number): FailureReason {
  if (status === 401 || status === 403) return "api_auth";
  if (status === 404) return "api_not_found";
  if (status === 429) return "api_429";
  return status >= 500 ? "api_5xx" : "api_4xx";
}

/** Refusal of a `link` sent without owner proof: a management link is that proof under the wrong name. */
export function unprovedLink(ctx: CompactContext, link: string, ownerRefusal: Refusal): Refusal {
  return parsedLink(ctx, link) === LINK_IS_MANAGE ? LINK_IS_MANAGE : ownerRefusal;
}

/** Resolves a browser address with the anonymous resolver (no owner proof); `miss` = it does not open. */
export async function resolveLink(ctx: CompactContext, input: string): Promise<{ resolved: ResolvedLink } | { refusal: Refusal } | { miss: true }> {
  const url = parsedLink(ctx, input);
  if (!(url instanceof URL)) return { refusal: url };
  // The resolver reads host and path only: query and fragment (passwords, keys) never leave this server.
  const answer = await ctx.api("GET", ctx.withQuery(ctx.apiPath("links", "resolve"), [["url", `${url.origin}${url.pathname}`]]));
  const data = record(answer.data);
  if (answer.status === 404 && data.code === "PUBLICATION_UNAVAILABLE") return { miss: true };
  if (answer.status === 400 && data.code === "LINK_IS_MANAGE") return { refusal: LINK_IS_MANAGE };
  if (answer.status === 400 && data.code === "LINK_INVALID") return { refusal: LINK_INVALID };
  if (!answer.ok) {
    const retry = answer.headers.get("Retry-After");
    return { refusal: { why: `BrewPage could not resolve this link right now (${answer.status}${typeof data.code === "string" ? ` ${data.code}` : ""}).`,
      next: retry ? `Retry after ${retry} seconds.` : "Retry once later; if it repeats, send the receipt's kind, namespace and id.",
      // A 404 without PUBLICATION_UNAVAILABLE is no miss: the resolver itself failed, so it counts as an API fault and stays a tool error.
      reason: answer.status === 404 ? "api_4xx" : statusReason(answer.status), code: "link_resolve_failed" } };
  }
  const { kind, namespace, id, link, passwordRequired, path } = data;
  if (!KINDS.includes(kind as PublicationKind) || typeof namespace !== "string" || !/^[a-z0-9-]{1,32}$/.test(namespace) ||
    typeof id !== "string" || !/^[A-Za-z0-9]{10}$/.test(id) || typeof link !== "string" || !/^https?:\/\//i.test(link) ||
    typeof passwordRequired !== "boolean" || (path !== null && path !== undefined && typeof path !== "string")) {
    return { refusal: { why: "BrewPage returned an invalid link resolution.", next: "Retry once; if it repeats, send the receipt's kind, namespace and id.",
      reason: "other", code: "link_resolve_invalid" } };
  }
  const linkPassword = url.searchParams.get("p") || undefined;
  return { resolved: { kind: kind as PublicationKind, namespace, id, link, passwordRequired, ...(typeof path === "string" && path ? { path } : {}),
    ...(linkPassword ? { linkPassword } : {}) } };
}

/** Miss answer shared by link and target reads: guided, as no other argument opens it. */
export function readMiss(ctx: CompactContext, operation: string): ToolAnswer {
  ctx.report("api_not_found", { refusal: READ_MISS.code });
  return notDone(`Failed to ${operation}: ${READ_MISS.why}\nNext: ${READ_MISS.next}`, "not_found", `${READ_MISS.why} ${READ_MISS.next}`);
}
