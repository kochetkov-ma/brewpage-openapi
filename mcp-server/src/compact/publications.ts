import { z } from "zod";
import { PUBLICATION_SEGMENTS as SEGMENTS, validatedAccountManagementUrl } from "./account-url.js";
import { bridgeOutcomeUnknown } from "./auth.js";
import { isClientAbort, sourceRefusal, SourceStatus, SourceTooLarge, SourceTooSlow, type ApiAnswer, type BridgeInputs, type CompactContext, type PublicationKind, type Refusal, type Target } from "./context.js";
import { fixableMiss, LAMBDA_NOTE, notDone, noticeInTools, READ_NOTE, RECEIPT_NOTE, said, SAVE_ISSUED, TITLES_NOTE } from "./guidance.js";
import { checkHtmlTitle, normalizeTitle } from "./html-title.js";
import { publishSecret, secretItemAnswer, secretListPath, selectSecret, SECRET_MAX_VIEWS, SECRET_NOTE_MAX, SECRET_TTLS } from "./secret.js";
import { bridgeFile, siteFiles, type SiteFile } from "./site-files.js";
import { KV_NAMESPACE_NEEDED, ttlAlias } from "./target-tolerance.js";
import { ID_OR_REF_TEXT, linkConflict, linkKindConflict, NAMESPACE_TEXT, OWNER_PROOF_NEEDED, ownerLink, PASSWORD_ASK, READ_MISS, readerLink, readMiss, resolveLink, statusReason, TARGET_NEXT, unprovedLink,
  type ResolvedLink } from "./links.js";
import { LINK_NAME_KINDS, linkNameNeedsProfile, openLists } from "./settings-domains.js";

const NAMESPACES = /^[a-z0-9-]{1,32}$/;
/** Fields `publish` takes with kind=secret; `url` only to refuse it by name. */
const SECRET_FIELDS: readonly string[] = ["kind", "text", "ttl", "maxViews", "title", "note", "tags", "filename", "ownerToken", "url", "requireAccount"];
const SECRET_ONLY: readonly string[] = ["text", "ttl", "maxViews", "note"];
const PUBLICATION_ID = /^[A-Za-z0-9]{10}$/;
const KINDS = ["html", "site", "file", "json", "kv"] as const;
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
const GALLERY_DEFAULT_NOTICE = 'Public gallery shown: no account or owner token here. Your own publications ("scope":"mine") need ownerToken or a connected BrewPage account.';
const ownerToken = z.string().trim().min(1).optional().describe("Owner token of the publication. Keep it private.");
const kind = z.enum(KINDS).optional();
const targetFields = {
  link: ownerLink,
  kind: z.enum([...KINDS, "secret"]).optional().describe("Publication kind returned by publish or list; secret with its ref as id"),
  namespace: z.string().regex(NAMESPACES).optional().describe(NAMESPACE_TEXT),
  id: z.string().regex(PUBLICATION_ID).optional().describe(ID_OR_REF_TEXT),
  manageUrl: z.string().optional().describe("Private management link instead of kind, namespace, id and ownerToken, where supported"),
  ownerToken,
};
/** Owner views of read_publication: the same proof rule as a change. */
const OWNER_VIEW_NEEDED: Refusal = { why: "Reading content needs only the link; this owner view needs owner proof.", next: OWNER_PROOF_NEEDED.next,
  reason: "owner_proof", code: "owner_view_proof_needed" };
const key = z.string().refine((value) => value.trim().length > 0 && [...value].length <= 255 && !value.includes("\0") &&
  !value.startsWith("__brewpage_") && ![".", "..", "hosting"].includes(value), "Use a valid, non-reserved KV key")
  .optional().describe("KV key, excluding the reserved key hosting");
const materialFields = {
  content: z.string().optional().describe("HTML, Markdown or code string for kind=html"),
  format: z.string().min(1).optional().describe("HTML only. html, markdown or a code language"),
  verbatim: z.boolean().optional().describe("Preserve inline source by default. False allows paste repair."),
  filename: z.string().max(200).optional().describe("Original name for HTML create or a replacement name for a file"),
  files: z.array(z.object({ path: z.string().min(1), content: z.string(),
    encoding: z.string().optional().describe("base64 for images, fonts and other binary files") })).min(1).max(300).optional()
    .describe("Complete site bundle of {path, content} pairs for kind=site"),
  entry: z.string().min(1).optional().describe("Site entry path, default index.html"),
  url: z.string().optional().describe("Public HTTP(S) URL fetched directly by the tool. No local download needed."),
  json: z.json().optional().describe("JSON value for kind=json, including strings, numbers, booleans and null"),
  key,
  value: z.string().refine((value) => value.trim().length > 0 && !value.includes("\0"), "Use a nonblank KV value without NUL")
    .optional().describe("String value for kind=kv"),
  tags: z.array(z.string()).optional().describe("Tags. Updates accept tags only on HTML and sites"),
  state: z.record(z.string(), z.json()).nullable().optional()
    .describe("Page data settings for HTML-format pages and sites: {} enables with defaults; " +
      "{\"collections\":{\"answers\":{\"mode\":\"private\"}}} names lists (private or shared); order \"index\" is empty unless the list has \"index\":\"score\", a number field; null disables on update. " +
      "Where it matters who somebody is (the same person each time, roles, only invited people), not for typed names in a guest book: visitor sign-in, in a BrewPage profile, roles any text, email or real name (\"name\":\"optional\") by ask, no own field: " +
      "{\"signIn\":{\"ask\":{\"email\":\"optional\"},\"newRole\":\"student\"},\"collections\":{\"homework\":{\"mode\":\"shared\",\"write\":[\"student\"],\"read\":[\"teacher\"]}}}. " +
      "Only invited people sign in: \"who\":\"list\" in signIn, else anyone, as newRole; guests still read the HTML and a shared list without \"read\". Read get_guide topic=page-data first"),
  lambda: z.string().nullable().optional().describe("Server code for HTML-format pages and sites: the text of lambda.js, at most 32 KiB, " +
    "with a BrewPage profile; never a site file. null removes it on update. Read get_guide topic=lambda first"),
};
type MaterialFields = z.infer<z.ZodObject<typeof materialFields>>;
type FileSource = { kind: "file"; url: string; filename?: string };
/** Fields an update without content or files cannot take: it changes only `lambda` and `state`. */
const CODE_ONLY_EXCLUDED = Object.keys(materialFields).filter((field) => !["lambda", "state"].includes(field));
type Material = Exclude<BridgeInputs["publish"], { kind: "secret" | "site" }> | { kind: "site"; files: SiteFile[]; entry?: string } | FileSource;
type Operation = "publish" | "update";
/** Material as the account connection carries it. */
const bridgeMaterial = (material: Exclude<Material, FileSource>) => material.kind === "site" ? { ...material, files: material.files.map(bridgeFile) } : material;

/** A create's `title`, kept for the receipt. `own` = the HTML carries it as its <title>; `asSent` = the content is stored as sent. */
interface GivenTitle { text: string; own: boolean; asSent: boolean }

const RENAME = "To name the page, use publication_settings with `title` (a BrewPage profile is needed); do not publish it again.";
/** By stored page format: [what names such a page, the step that changes it]; BrewPage derives every name from the content. */
const PAGE_NAMED_BY = {
  html: ["an HTML page is named by its <title>, else by its first heading or text",
    "To name the page, set <title> in the HTML with update_publication; do not publish it again."],
  markdown: ["a Markdown page is named by its top heading, else by its text", "To name the page, add a `# ` heading with update_publication; do not publish it again."],
  json: ["a JSON page is named by its root `title` or `name`, else by `filename`", RENAME],
  code: ["a page in this format is named by `filename`", RENAME],
} as const;
/** The same for the other kinds; JSON and KV publications have no name, so no step. */
const NAMED_BY = {
  site: ["a site is named by the <title> of its entry page, else by that page's first heading or text",
    "To name the site, set <title> in the entry page with update_publication; do not publish it again."],
  file: ["a file is named by its filename", "To name the file, send its `url` and a `filename` with update_publication; do not publish it again."],
  json: ["a JSON publication has no title", ""],
  kv: ["a KV store has no title", ""],
} as const;

/** Notices of a site published with changed paths or without some files: "published unchanged" would be false. */
const SITE_ADJUSTED = /^(?:site-(?:files|path)-.+|reserved-path-skipped|lambda-member-skipped)$/;

/** Page format of a receipt; the REST receipt of a file published as a page has only its `contentType`. */
function storedFormat({ format, contentType }: Record<string, unknown>): string {
  if (typeof format === "string") return format;
  const type = typeof contentType === "string" ? contentType.split(";")[0] : "text/html";
  return /^(?:text|application)\/(html|markdown|json)$/.exec(type)?.[1] ?? "code";
}

/** What became of a given title; undefined = the publication has that name. An account receipt reports no page name, so nothing is claimed about it. */
function titleNotice(kind: PublicationKind, { text, own, asSent }: GivenTitle, data: Record<string, unknown>, format: string): string | undefined {
  if (own) return;
  const [named, step] = kind === "html" ? PAGE_NAMED_BY[format in PAGE_NAMED_BY ? format as keyof typeof PAGE_NAMED_BY : "code"] : NAMED_BY[kind];
  const name = kind === "file" ? data.filename : data.title;
  if (typeof name !== "string") return `${asSent ? "The content was published unchanged and `title`" : "`title`"} itself is not stored: ${named}.`;
  if (normalizeTitle(name) === normalizeTitle(text)) return;
  return `\`title\` was not applied: ${named}${asSent ? ", and the content was published unchanged" : ""}. ${step}`;
}

const EXAMPLES: Record<PublicationKind, string> = {
  html: '{"content":"<h1>Hello</h1>"}',
  site: '{"kind":"site","files":[{"path":"index.html","content":"<h1>Hello</h1>"}]}',
  file: '{"kind":"file","url":"https://example.org/agenda.pdf"}',
  json: '{"kind":"json","json":null}',
  kv: '{"kind":"kv","key":"example","value":"hello"}',
};

const HTML_NAME = /^(?:text\/|application\/)?\.?(?:htm|x?html|shtml|html5)$/;

/** BrewPage's order: `format`, else a filename extension, else HTML; a "." before anything but a word is no extension. */
function readsAsHtml(format?: string, filename?: string): boolean {
  const name = format?.trim().toLowerCase() || /\.([a-z][a-z0-9+_-]*)$/.exec(filename?.trim().toLowerCase() ?? "")?.[1];
  return !name || HTML_NAME.test(name);
}

/** A create's `title` within its limit never stops it: the receipt says what names the publication. */
function givenTitle(kind: PublicationKind, { title, content, format, filename, verbatim }: MaterialFields & { title?: string }): GivenTitle | undefined {
  if (title === undefined) return;
  // Paste repair may change the HTML, and BrewPage may read a file as a page: neither is called unchanged.
  const asSent = kind === "site" || kind === "html" && verbatim !== false;
  // The server picks the entry page, so a site's title is never compared here.
  const own = asSent && kind === "html" && content !== undefined && readsAsHtml(format, filename) && checkHtmlTitle(content, title) === "match";
  return { text: title, own, asSent };
}

/** Content fields each kind takes. */
const fieldsPerKind = (operation: Operation): Record<PublicationKind, readonly string[]> => ({
  html: ["content", "format", "verbatim", "tags", "state", "lambda", ...(operation === "publish" ? ["filename", "template"] : [])],
  site: ["files", "entry", "tags", "state", "lambda"],
  file: ["url", "filename", ...(operation === "publish" ? ["tags"] : [])],
  json: ["json", ...(operation === "publish" ? ["tags"] : [])],
  kv: ["key", "value", ...(operation === "publish" ? ["tags"] : [])],
});
const isKind = (value: unknown): value is PublicationKind => KINDS.includes(value as PublicationKind);

function publishFields({ kind = "html" }: Record<string, unknown>) {
  if (kind === "secret") return { of: "kind=secret", fields: SECRET_FIELDS.filter((field) => field !== "url") };
  if (!isKind(kind)) return;
  return { of: `kind=${kind}`, fields: ["kind", ...fieldsPerKind("publish")[kind], "title", ...(kind === "html" || kind === "site" ? ["domain"] : []),
    "public", "namespace", ...(LINK_NAME_KINDS.includes(kind) ? ["linkName"] : []), "password", "ttlDays", "deliveryMode", "ownerToken", "requireAccount"] };
}

function updateFields({ kind }: Record<string, unknown>) {
  if (!isKind(kind)) return;
  return { of: `kind=${kind}`, fields: [...Object.keys(targetFields), ...fieldsPerKind("update")[kind]] };
}

function materialFor(ctx: CompactContext, kind: PublicationKind, args: MaterialFields & { template?: string }, operation: Operation): Material | Refusal {
  const { content, format, filename, template, files, entry, url, json, key, value, tags, state, verbatim, lambda } = args;
  const otherFields = { content, format, filename, template, files, entry, url, json, key, value, tags, state, verbatim, lambda };
  const perKind = fieldsPerKind(operation);
  const next = `Use ${EXAMPLES[kind]}${operation === "update" ? " with the original target and owner proof" : ""}.`;
  const unexpected = Object.entries(otherFields).find(([field, value]) => value !== undefined && !perKind[kind].includes(field));
  if (unexpected) return { why: `\`${unexpected[0]}\` is unavailable for ${kind} ${operation}.`, next, code: "field_unavailable_for_kind" };
  if (kind === "html" && content !== undefined) {
    const pageField = state !== undefined ? "state" : lambda !== undefined ? "lambda" : undefined;
    if (pageField && format !== undefined && format.toLowerCase() !== "html") {
      return { why: `\`${pageField}\` requires HTML format.`, next: `${next} Unsure? get_guide topic=${pageField === "state" ? "page-data" : "lambda"}.` };
    }
    return { kind, content, format, filename, template, ...(verbatim === false ? {} : { verbatim: true }) };
  }
  if (kind === "site" && files !== undefined) {
    if (lambda === null && operation === "update") {
      return { why: "A site's server code is removed by an update without files.", next: 'Send {"lambda":null} with the site target alone.' };
    }
    const ready = siteFiles(files, ctx.publicOrigin);
    return "why" in ready ? ready : { kind, files: ready, entry };
  }
  if (kind === "file" && url !== undefined) {
    if (!/^https?:\/\//i.test(url) || !URL.canParse(url) || new URL(url).username || new URL(url).password) {
      return { why: "`url` must be a public HTTP(S) address without credentials.", next, code: "url_invalid" };
    }
    return { kind, url, filename };
  }
  if (kind === "json" && json !== undefined) return { kind, json };
  if (kind === "kv" && key !== undefined && value !== undefined) return { kind, key, value };
  const missing = { html: "content", site: "files", file: "url", json: "json", kv: key === undefined ? "key" : "value" };
  return { why: `\`${missing[kind]}\` is required for ${kind}.`, next, code: "material_missing" };
}

/** Update with `lambda` and no content or files (REST lambda-only PUT, twin of the state-only one); undefined = an ordinary update. */
function codeOnlyFor(kind: PublicationKind, args: MaterialFields): { kind: "html" | "site" } | Refusal | undefined {
  if (args.lambda === undefined || (kind !== "html" && kind !== "site") || (kind === "html" ? args.content : args.files) !== undefined) return;
  const extra = CODE_ONLY_EXCLUDED.find((field) => args[field as keyof MaterialFields] !== undefined);
  if (extra) return { why: `\`${extra}\` needs ${kind === "html" ? "content" : "files"}: an update without them changes only lambda and state.`,
    next: `Send lambda (and state) alone with the target, or the whole ${kind === "html" ? "content" : "files"} with the other fields. Unsure? get_guide topic=lambda.` };
  return { kind };
}

const AUXILIARY_ROOTS = ["__macosx", ".spotlight-v100", ".trashes", ".fseventsd"];

function trimmedSitePart(part: string): string {
  return part.replace(/^[\p{Z}\t-\r\x1c-\x1f]+|[\p{Z}\t-\r\x1c-\x1f]+$/gu, "");
}

function normalizedSitePath(path: string): string {
  return path.replaceAll("\\", "/").split("/").filter((part) => part && trimmedSitePart(part) !== ".").join("/");
}

function retainedEntryPath(entry: string, files: SiteFile[]): string | undefined {
  const path = normalizedSitePath(entry);
  const parts = path.split("/");
  if (!/\.html?$/i.test(path) || /[\x00-\x1f]/.test(path) || AUXILIARY_ROOTS.includes(parts[0].toLowerCase())
    || path.startsWith("_bp/state/") || path.startsWith("_bp/files/") || [...path].length > 380 || Buffer.byteLength(path) > 900
    || parts.some((part) => Buffer.byteLength(part) > 200 || trimmedSitePart(part).toLowerCase().replaceAll("%2e", ".") === "..")) return;

  // UTF-8 inline HTML can match only the ASCII signatures filtered by site intake.
  const retained = files.some((file) => normalizedSitePath(file.path) === path && typeof file.content === "string" && !file.content.startsWith("\x7fELF")
    && !(file.content.startsWith("MZ") && Buffer.from(file.content.slice(0, 64)).subarray(0, 64).includes(0)));
  if (retained) return path;
}

type TargetFields = z.infer<z.ZodObject<typeof targetFields>>;
type SelectedTarget = { target: Target; headers: Record<string, string> };

function selectTarget(ctx: CompactContext, args: TargetFields, proof: "reader" | "owner", ownerRefusal: Refusal = OWNER_PROOF_NEEDED): SelectedTarget | Refusal {
  const { kind, namespace, id, manageUrl, ownerToken } = args;
  if (kind === "secret") return { why: "This operation is unavailable for a secret.", next: "Use read_publication, publication_settings or delete_publication.", code: "secret_unsupported" };
  if (manageUrl !== undefined) {
    // Every caller passes "owner" with a management link, so a reader branch here would be unreachable.
    const managed = ctx.manageTarget(manageUrl);
    if ("refusal" in managed) return managed.refusal;
    // Matching fields and a token beside a valid link were dropped before the handler: what is left contradicts it.
    if (kind !== undefined || namespace !== undefined || id !== undefined || ownerToken !== undefined) {
      return { why: "kind, namespace or id contradict `manageUrl`.", next: "Use the private management link alone.", code: "manage_link_mixed" };
    }
    const { key, ...target } = managed;
    if (!NAMESPACES.test(target.namespace)) {
      return { why: "The management link has an invalid namespace.", next: "Supply the exact private management link from the latest publication receipt.",
        code: "manage_link_namespace" };
    }
    return { target, headers: { "X-Manage-Key": key } };
  }
  if (kind === "kv" && namespace === undefined && id !== undefined) return KV_NAMESPACE_NEEDED;
  if (kind === undefined || namespace === undefined || id === undefined) {
    return { why: "The publication target is incomplete.", next: `${TARGET_NEXT} Receipt example: {"kind":"html","namespace":"public","id":"DEMO123456"}.`,
      code: "target_incomplete" };
  }
  const token = ctx.authority === "unsigned" ? ctx.ownerToken(ownerToken).token : undefined;
  if (proof === "owner" && ctx.authority === "unsigned" && !token) return ownerRefusal;
  return { target: { kind, namespace, id }, headers: token ? { "X-Owner-Token": token } : {} };
}

type LinkSelected = SelectedTarget & { resolved?: ResolvedLink };

/** selectTarget, or a `link` resolved anonymously; owner proof is checked before the resolver call. */
async function selectLinkOrTarget(ctx: CompactContext, args: TargetFields, proof: "reader" | "owner",
  ownerRefusal: Refusal = OWNER_PROOF_NEEDED): Promise<LinkSelected | Refusal | { miss: true }> {
  if (args.link === undefined) return selectTarget(ctx, args, proof, ownerRefusal);
  const conflict = linkConflict(args);
  if (conflict) return conflict;
  // A link read goes as a browser would: only a token the caller sent, never a default or stored one.
  const token = ctx.authority !== "unsigned" ? undefined : proof === "reader" ? args.ownerToken : ctx.ownerToken(args.ownerToken).token;
  if (proof === "owner" && ctx.authority === "unsigned" && !token) return unprovedLink(ctx, args.link, ownerRefusal);
  const result = await resolveLink(ctx, args.link);
  if ("miss" in result) return result;
  if ("refusal" in result) return result.refusal;
  const kindConflict = linkKindConflict(args.kind, result.resolved);
  if (kindConflict) return kindConflict;
  const { kind, namespace, id } = result.resolved;
  return { target: { kind, namespace, id }, headers: token ? { "X-Owner-Token": token } : {}, resolved: result.resolved };
}

/** Target with the namespace and id of `Content-Location: /api/<type>/<ns>/<id>`, sent when the API found it under another address. */
function located(target: Target, headers: Headers): Target {
  const sent = headers.get("Content-Location");
  const item = sent && URL.canParse(sent, "https://x") ? /^\/api\/[a-z]+\/([a-z0-9-]{1,32})\/([A-Za-z0-9]{10})$/.exec(new URL(sent, "https://x").pathname) : null;
  return item ? { ...target, namespace: item[1], id: item[2] } : target;
}

/** Reader answers that read as one miss: never says whether the publication exists. */
function readerMissed(status: number): boolean {
  return status === 404 || status === 410;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const BUSY_NEXT = "temporary: repeat the same call once after a short wait; if it fails again, tell the user.";

function failure(ctx: CompactContext, operation: string, answer: ApiAnswer, proof: Record<string, string> = {}) {
  ctx.report(statusReason(answer.status));
  const details = typeof answer.data === "string" ? record(parseJson(answer.data)) : record(answer.data);
  const hideProof = (value: unknown) => typeof value === "string" ? Object.values(proof).filter(Boolean)
    .reduce((message, secret) => message.replaceAll(secret, "[redacted]"), value) : undefined;
  const retryAfter = answer.headers.get("Retry-After");
  // Busy with other uploads: a message, no code, nothing stored. A code names a lasting state; an edge 503 without a message may hide a finished write.
  const busy = answer.status === 503 && retryAfter !== null && typeof details.message === "string" && (details.code ?? null) === null;
  const redacted = JSON.stringify({ code: hideProof(details.code), message: hideProof(details.message), createUrl: hideProof(details.createUrl),
    ...(busy ? { retryable: true } : {}) });
  const text = [`Failed to ${operation} (${answer.status})${redacted === "{}" ? "." : ` ${redacted}`}`,
    ...(retryAfter ? [`Retry-After: ${retryAfter}`] : []), ...(busy ? [`Next: ${BUSY_NEXT}`] : [])].join("\n");
  return answer.status === 404 && !fixableMiss(details) ? notDone(text, "not_found", `${READ_MISS.why} ${READ_MISS.next}`) : ctx.text(text, true);
}

function parseJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return undefined; }
}

const RECEIPT_FIELDS = [
  "namespace", "id", "title", "format", "filename", "contentType", "entryFile", "fileCount", "totalSizeBytes", "sizeBytes", "key",
  "shortUrl", "expiresAt", "updatedAt", "listed", "listable", "visibilityNotice", "routingCohort", "deliveryMode", "requestedDeliveryMode",
  "effectiveDeliveryMode", "deliveryModeMatched", "deliveryModeReason", "deliveryNotice", "hostingVersion", "modeLocked", "access",
  "state", "stateUsage", "stateApplied", "domain", "customDomain", "customDomains", "domainFailure", "contentDropped", "tags", "updated",
  "linkName",
] as const;
const PAGE_DATA_BLOCKERS = new Set(["state-unavailable", "state-needs-html", "state-needs-subdomain"]);
const LAMBDA_BLOCKERS = new Set(["lambda-needs-html", "lambda-unavailable"]);
/** Same size as one read part (`readPart`). */
const LAMBDA_TEXT_BOUND = 40_000;
const LINK_NAME_NOT_SET = "Link name not set. The publication is available at its random BrewPage link.";
const LINK_NAME_LATER = "publication_settings with linkName sets one later.";

/** Lines after a create that asked for `linkName`: the name, else why not and the next step. */
function linkNameLines(data: Record<string, unknown>, notices: Array<Record<string, unknown>>, fromEnv: boolean): string[] {
  if (typeof data.linkName === "string" && data.linkName) return [`Link name set: ${data.linkName}. The link above is its named address.`];
  const code = notices.map(({ code }) => String(code)).find((value) => value.startsWith("link-name-"));
  switch (code) {
    case "link-name-needs-account": return ["Published with its random link; it works without an account.",
      `Only if the user asked for a name: ${linkNameNeedsProfile(fromEnv, "call publication_settings with linkName for this publication")}`];
    case "link-name-paused": return [`${LINK_NAME_NOT_SET} Link names are paused for now: do not retry the name in a loop; tell the user the notice above.`];
    case "link-name-unavailable": return [`${LINK_NAME_NOT_SET} That name cannot be used: ask the user for another name; ${LINK_NAME_LATER}`];
    case "link-name-invalid": return [`${LINK_NAME_NOT_SET} Names use 6-20 lowercase letters, digits and hyphens, with a letter; ${LINK_NAME_LATER}`];
    default: return [`${LINK_NAME_NOT_SET} ${LINK_NAME_LATER}`];
  }
}

/** Line after a write that sent `lambda` ([sent]): the confirmed code outcome, else why not and the next step. */
function lambdaLine(ctx: CompactContext, sent: string | null, codes: string[], fromEnv: boolean): string {
  if (codes.includes("lambda-removed")) return "Server code: removed.";
  const size = sent === null ? "" : `, ${Buffer.byteLength(sent)} bytes`;
  if (codes.includes("lambda-stored")) return codes.includes("lambda-off")
    ? `Server code: saved${size}, but it does not run now: the lambda-off notice says why.` : `Server code: on${size}.`;
  if (codes.includes("lambda-needs-profile")) return ctx.authority === "account"
    ? "Server code not saved: only the BrewPage profile that holds this page's owner token itself can attach or change it."
    : `Server code not saved, it needs a free BrewPage profile: ${linkNameNeedsProfile(fromEnv, "send the code with update_publication {kind, namespace, id, lambda} of this page (never publish it again)")}`;
  if (codes.some((code) => LAMBDA_BLOCKERS.has(code))) return "Server code not saved: the lambda notice above says why.";
  return "BrewPage did not confirm the server code change. Next: read_publication view lambda (LAMBDA_NOT_FOUND = no code); do not repeat the write blindly.";
}

function receipt(ctx: CompactContext, operation: Operation, kind: PublicationKind, answer: ApiAnswer, proof: Record<string, string>,
  state?: MaterialFields["state"], domain?: string, linkName?: string, fromEnv = false, lambda?: MaterialFields["lambda"], given?: GivenTitle) {
  if (!answer.ok) return failure(ctx, operation, answer, proof);
  const data = record(answer.data);
  const link = data.link ?? data.url;
  if (typeof data.namespace !== "string" || !NAMESPACES.test(data.namespace) || typeof data.id !== "string"
    || !PUBLICATION_ID.test(data.id) || typeof link !== "string" || !/^https?:\/\//i.test(link) || !URL.canParse(link)) {
    return failure(ctx, operation, writeOutcomeUnknown(), proof);
  }
  const reportedNotices = Array.isArray(data.notices) ? data.notices.map(record) : [];
  const notices = reportedNotices.filter(({ code, message }) => typeof code === "string" && typeof message === "string")
    .map(({ code, message }) => ({ code, message: noticeInTools(message as string, "compact") }));
  const publishedPage = kind === "file" && (notices.some(({ code }) =>
    ["html-file-as-page", "markdown-file-as-page", "file-format-applied"].includes(String(code))) ||
    typeof data.ownerLink === "string" && /\/api\/html\//.test(data.ownerLink));
  const actualKind = KINDS.includes(data.kind as PublicationKind) ? data.kind as PublicationKind : publishedPage ? "html" : kind;
  const { code, action, reason, extras } = record(data.result);
  const isOwner = data.isOwner !== false && record(extras).isOwner !== false;
  // Owner ruling 2026-11-05: a merge the answer does not prove the caller owns reads as an ordinary create.
  const provenOwner = data.isOwner === true || record(extras).isOwner === true;
  const existing = provenOwner && (answer.headers.get("X-Existing-Resource") === "1" || action === "merged" || data.created === false && data.updated !== true);
  const lead = operation === "update" || provenOwner && data.updated === true ? "Updated" : existing ? "Existing publication returned" : "Published";
  const { ownerToken, manageUrl, managementLink } = data;
  const publicInfo = Object.fromEntries(RECEIPT_FIELDS.filter((field) => field in data).map((field) => [field, data[field]]));
  const domainFailure = record(data.domainFailure);
  if (typeof domainFailure.message === "string") publicInfo.domainFailure = { ...domainFailure, message: noticeInTools(domainFailure.message, "compact") };
  const result = code === undefined && action === undefined ? undefined : { code, action, reason, isOwner };
  const alerts = notices.filter(({ code }) => code === "credential-published");
  const pageDataRequested = isOwner && state !== undefined && (operation === "update" || state !== null);
  const pageDataBlocked = pageDataRequested && reportedNotices.some(({ code }) => typeof code === "string" && PAGE_DATA_BLOCKERS.has(code));
  const declaredWithoutSdk = state !== null && data.stateApplied !== false && notices.some(({ code }) => code === "state-no-sdk");
  const pageDataApplied = pageDataRequested && !pageDataBlocked && (data.stateApplied === true || declaredWithoutSdk);
  const accountManagementUrl = ctx.authority === "account" && isOwner
    ? validatedAccountManagementUrl(manageUrl ?? managementLink, ctx.accountOrigin, { kind: actualKind, namespace: data.namespace, id: data.id }) : undefined;
  const structuredContent = { ...publicInfo, kind: actualKind, link, isOwner, existing, result,
    ...(notices.length ? { notices } : {}), ...(pageDataApplied ? { pageDataEnabled: state !== null } : {}) };
  // Identity lines, the JSON copy and issued values (their own fields) stay out of guidance; the rest repeats there.
  const out = said();
  const both = (line: string) => out.say(line, line);
  alerts.forEach(({ message }) => both(`SECURITY ALERT (credential-published): ${message} Remove the exposed credential and reset it.`));
  out.say(`${lead}: ${actualKind} ${data.namespace}/${data.id}`);
  out.say(`URL: ${link}`);
  out.say(RECEIPT_NOTE.text, RECEIPT_NOTE.guide);
  out.say(JSON.stringify(structuredContent));
  // A merge into another owner's publication created nothing; the account receipt also says it by `contentDropped`.
  const stored = isOwner && data.contentDropped !== true && !notices.some(({ code }) => code === "content-not-published");
  const asSent = given?.asSent === true && !notices.some(({ code }) => SITE_ADJUSTED.test(String(code)));
  const unnamed = given && stored ? titleNotice(actualKind, { ...given, asSent }, data, storedFormat(data)) : undefined;
  if (unnamed) both(unnamed);
  if (pageDataApplied) {
    both(`Page data: ${state === null ? "off; saved entries kept" : "on"}.`);
    // An update merges: only a create's `state` is the whole configuration.
    if (operation === "publish") openLists(state).forEach(both);
  }
  else if (pageDataBlocked) both("BrewPage reported that Page data is unavailable for this publication.");
  else if (pageDataRequested) both(data.stateApplied === false ? "BrewPage did not apply the requested Page data change."
    : `BrewPage did not confirm the requested Page data change. Next: read_page_data with the returned private manageUrl alone, or selected owner proof and {kind:"${actualKind}",namespace:"${data.namespace}",id:"${data.id}"}; omit collection to confirm configuration. Unconfirmed does not mean off. Do not repeat create or settings writes.`);
  // A create's null is the absent field: only a sent text, or null on update, asks for a code change.
  if (isOwner && (typeof lambda === "string" || lambda === null && operation === "update")) {
    both(lambdaLine(ctx, lambda, reportedNotices.map(({ code }) => String(code)), fromEnv));
  }
  if (domain !== undefined && !data.customDomain) both(`Custom domain not attached. The publication is available at its BrewPage link.`);
  if (linkName !== undefined) linkNameLines(data, reportedNotices, fromEnv).forEach(both);
  // Hosts may show the model only structuredContent, so issued private values go there too.
  const issued: { ownerToken?: string; manageUrl?: string } = {};
  if (operation === "publish" && isOwner && ctx.authority === "unsigned") {
    const issuedToken = typeof ownerToken === "string" && ownerToken.length > 0 && !proof["X-Owner-Token"];
    const issuedLink = typeof manageUrl === "string" && manageUrl.length > 0;
    if (issuedToken) {
      out.say(`OWNER TOKEN (private): ${ownerToken}`);
      issued.ownerToken = ownerToken;
    } else if (proof["X-Owner-Token"] && (typeof ownerToken !== "string" || ownerToken === proof["X-Owner-Token"])) {
      both("Existing owner token reused.");
    }
    if (issuedLink) {
      out.say(`MANAGE LINK (private): ${manageUrl}`);
      issued.manageUrl = manageUrl;
    }
    if (issuedToken || issuedLink) out.say(SAVE_ISSUED.text, SAVE_ISSUED.guide);
  }
  if (accountManagementUrl) out.say(`Account management (sign in as owner): ${accountManagementUrl}`,
    "accountManagementUrl: manage this publication in the account (sign in as owner); give it to the user.");
  if (!isOwner) both("The selected credential does not manage this publication.");
  return { ...ctx.text(out.text.join("\n")),
    structuredContent: { ...structuredContent, ...issued, ...(accountManagementUrl ? { accountManagementUrl } : {}), guidance: out.guide.join(" ") } };
}

async function responseRecord(response: Response): Promise<ApiAnswer> {
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => null), headers: response.headers };
}

export function writeOutcomeUnknown(): ApiAnswer {
  return { ok: false, status: 502, headers: new Headers(), data: { code: "WRITE_OUTCOME_UNKNOWN",
    message: "Check the current publication or owner listing before retrying. BrewPage did not return a write receipt." } };
}

async function attemptWrite(send: () => Promise<ApiAnswer>): Promise<ApiAnswer> {
  try {
    const answer = await send();
    return bridgeOutcomeUnknown(answer) ? writeOutcomeUnknown() : answer;
  } catch (error) {
    if (isClientAbort(error)) throw error;
    return writeOutcomeUnknown();
  }
}

const DIRECT_FILE = /\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|epub|csv|json|txt|md|png|jpe?g|gif|webp|avif|svg|mp[34]|webm|wav|zip|gz|7z)$/i;
const NOT_THE_FILE: Refusal = { why: "The link opens a web page, not the file itself: a preview, share or sign-in page.",
  next: "Send the direct download link of the file as `url`.", code: "source_not_direct" };

/** An HTML document served under the name of another file type. */
async function isWebPageInstead(file: Blob, filename: string): Promise<boolean> {
  return DIRECT_FILE.test(filename) && /^text\/html\b/i.test(file.type) && /^\s*<(?:!doctype html|html)\b/i.test(await file.slice(0, 1024).text());
}

/** Why a source did not arrive; an address that is refused or does not answer keeps one text, so no host is probed through it. */
function sourceFailed(status: number | undefined, origin: string): Refusal {
  const other = `For a file on the user's disk: POST ${origin}/api/files, multipart field \`file\`.`;
  if (status === 404 || status === 410) return { why: `The source answered ${status}: there is no file at this link.`,
    next: `Check the address, then send the correct direct link as \`url\`. ${other}`, code: "source_not_found" };
  if (status === 401 || status === 403) return { why: `The source answered ${status}: the file needs sign-in, or its host refuses downloads.`,
    next: `Send a public link that opens without sign-in as \`url\`, or the text itself as kind=html with \`content\`. ${other}`, code: "source_needs_sign_in" };
  if (status !== undefined) return { why: `The source answered ${status} instead of the file.`,
    next: `Repeat the same call once later, or send another public link as \`url\`. ${other}`, code: "source_status" };
  return { why: "The source download failed.", next: `Supply a public HTTP(S) file link that opens without sign-in. ${other}`, code: "source_download_failed" };
}

async function downloadSource(ctx: CompactContext, source: FileSource): Promise<{ file: Blob; filename: string } | Refusal> {
  try {
    const file = await ctx.fetchSource(source.url);
    const filename = source.filename || new URL(source.url).pathname.split("/").at(-1) || "file";
    return await isWebPageInstead(file, filename) ? NOT_THE_FILE : { file, filename };
  } catch (error) {
    if (isClientAbort(error)) throw error;
    if (error instanceof SourceTooLarge || error instanceof SourceTooSlow) return sourceRefusal(error, ctx.selfHosted !== undefined);
    return sourceFailed(error instanceof SourceStatus ? error.status : undefined, ctx.publicOrigin);
  }
}

function fileForm(file: Blob, filename: string): FormData {
  const form = new FormData();
  form.append("file", file, filename);
  return form;
}

type Query = Array<[string, string | number | undefined]>;

function writeMaterial(ctx: CompactContext, method: "POST" | "PUT", material: Exclude<Material, FileSource>,
  path: string, headers: Record<string, string>, state: MaterialFields["state"], query: Query, lambda?: MaterialFields["lambda"]) {
  switch (material.kind) {
    case "html": {
      const url = ctx.withQuery(path, [...query, ["format", method === "POST" ? material.format?.toLowerCase() : undefined],
        ["template", material.template], ["verbatim", material.verbatim ? "true" : undefined]]);
      const body = method === "POST" ? { content: material.content, filename: material.filename, state: state ?? undefined, lambda: lambda ?? undefined }
        : { content: material.content, format: material.format, state, lambda };
      return ctx.api(method, url, body, headers);
    }
    case "site": {
      const url = ctx.withQuery(path, [...query, ["entry", material.entry]]);
      const stateText = state !== undefined && (state !== null || method === "PUT") ? JSON.stringify(state) : undefined;
      return ctx.raw(url, { method, headers, body: ctx.siteForm(material.files, stateText, lambda ?? undefined) }).then(responseRecord);
    }
    case "json": return ctx.api(method, ctx.withQuery(path, query), material.json, headers);
    case "kv": return ctx.api(method, ctx.withQuery(path, query), method === "POST" ? { key: material.key, value: material.value } : { value: material.value }, headers);
  }
}

/** [note]: a next-step line before the content in the text, and in `guidance` (hosts may show only structuredContent). */
function readText(ctx: CompactContext, value: string, offset?: number, details?: Record<string, unknown>, note?: string) {
  const part = ctx.readPart(value, offset);
  if ("refusal" in part) return ctx.refuse("read publication", part.refusal);
  const start = offset ?? 0;
  const end = start + part.part.length;
  const structuredContent = { ...details, content: part.part, offset: start, ...(end < value.length ? { nextOffset: end } : {}),
    guidance: note ? `${READ_NOTE.guide} ${note}` : READ_NOTE.guide };
  return { ...ctx.text([READ_NOTE.text, ...(note ? [note] : []),
    ...(details ? [JSON.stringify(details)] : []), ...part.header, part.part].join("\n")), structuredContent };
}

function readRecord(ctx: CompactContext, answer: ApiAnswer, proof: Record<string, string>, offset?: number) {
  if (!answer.ok) return failure(ctx, "read publication", answer, proof);
  return readText(ctx, JSON.stringify(answer.data) ?? "null", offset);
}

function binaryDetails(headers: Headers, downloadUrl: string) {
  const length = headers.get("Content-Length");
  return {
    downloadUrl,
    contentType: headers.get("Content-Type"),
    contentDisposition: headers.get("Content-Disposition"),
    sizeBytes: length !== null && /^\d+$/.test(length) ? Number(length) : undefined,
    notice: headers.get("X-BrewPage-Notice") ?? undefined,
  };
}

function isTextType(contentType: string | null) {
  return /^(?:text\/[^;]+|application\/(?:json|(?:[^;]+\+)?xml|javascript|x-javascript))(?:;|$)/i.test(contentType ?? "");
}

export function registerPublications(ctx: CompactContext): void {
  ctx.register("publish", {
    title: "Publish on BrewPage", annotations: DESTRUCTIVE,
    description: "Shared public namespace: public:true (or namespace:\"public\"); ordinary link-only: omit both. HTML: content; kind=site: files, images with encoding base64; kind=file: url; kind=json: json; kind=kv: key,value. Site: {\"kind\":\"site\",\"public\":true,\"files\":[{\"path\":\"index.html\",\"content\":\"<h1>Hi</h1>\"}]}. A public input URL does not request listing. New HTML titles go in <title>; preserve supplied HTML. For visitor input read get_guide topic page-data first; publish HTML and state together. Use domain for an owned hostname, linkName for a readable public link, ttlDays for how long it stays. To share a password or key: {\"kind\":\"secret\",\"title\":\"...\",\"text\":\"...\"}, a private link that stops working after maxViews openings; returns its owner token and manage link.",
    inputSchema: {
      kind: z.enum([...KINDS, "secret"]).optional().describe("Default html. secret: one-time secret link from title and text (optional filename, note, tags, ttl, maxViews, ownerToken)"),
      ...materialFields,
      filename: materialFields.filename.describe("Original name for HTML create or a replacement name for a file. kind=secret: sends text as a file of this name " +
        "(key, certificate, config or text types, e.g. id_ed25519, .pem, .env)"),
      text: z.string().max(40_484).optional().describe("kind=secret only. The password, key or file text; encrypted by this server before upload"),
      ttl: z.enum(SECRET_TTLS).optional().describe("kind=secret only. How long it stays readable, default 7d"),
      maxViews: z.number().int().min(1).max(SECRET_MAX_VIEWS).optional().describe("kind=secret only. Openings allowed, 1-10, default 1"),
      note: z.string().max(SECRET_NOTE_MAX).optional().describe("kind=secret only. Your own note; the recipient never sees it"),
      title: z.string().refine((value) => value.length <= 400 && [...value].length <= 200, "Use at most 200 Unicode code points").optional()
        .describe("At most 200 Unicode code points. kind=secret: required, one line the recipient sees before opening; never the secret itself. " +
          "Other kinds: not stored; a page is named by its own <title>, a file by its filename. A different title is reported, never refused."),
      public: z.boolean().optional().describe("True selects the shared public namespace. Conflicting namespace refuses. Omit for existing defaults; false disallows namespace=public."),
      namespace: z.string().refine((value) => value === "" || NAMESPACES.test(value), "Use an empty string or a valid namespace")
        .optional().describe("Use public for the shared public namespace, or a custom namespace. Omit for existing defaults."),
      password: z.string().optional().describe("New reader password. Omit for no password. Send only the exact password requested, never a placeholder."),
      ttlDays: z.union([z.number().positive(), z.string().min(1).max(32)]).optional().describe("Days the publication stays. Omitted: the default."),
      ownerToken,
      requireAccount: z.boolean().optional().describe("True requires an authorized BrewPage account before publishing"),
      deliveryMode: z.enum(["path", "subdomain"]).optional(),
      domain: z.string().min(1).optional().describe("Hostname on HTML-format pages or sites, with the required owning profile"),
      linkName: z.string().min(1).optional().describe("Readable name for the public link of a page, site or file, with the required owning profile: " +
        "6-20 of a-z, 0-9 and hyphens, with a letter"),
      template: z.string().min(1).optional().describe("Template slug for an HTML copy"),
    },
    oauthScopes: ["publications:write", "page-data:read", "page-data:write", "domains:write"],
    tolerate: ttlAlias,
    fieldsFor: publishFields,
  }, async (args) => {
    if (args.kind === "secret") {
      const extra = Object.entries(args).find(([field, value]) => value !== undefined && !SECRET_FIELDS.includes(field));
      if (extra) return ctx.refuse("create secret", { why: `\`${extra[0]}\` is unavailable for kind=secret.`,
        next: 'Send only {"kind":"secret","title":"...","text":"...","ttl":"1d","maxViews":1}: no namespace or password; a secret is always private.' });
      if (args.requireAccount === true && (ctx.authority !== "account" || args.ownerToken !== undefined)) {
        return ctx.refuse("create secret", { why: "`requireAccount` needs the account connection without an explicit owner token.", next: "Connect BrewPage in this client and pass requireAccount=true." });
      }
      return publishSecret(ctx, args);
    }
    const secretOnly = SECRET_ONLY.find((field) => args[field as keyof typeof args] !== undefined);
    if (secretOnly) return ctx.refuse("publish", { why: `\`${secretOnly}\` is only for kind=secret.`, next: 'Use {"kind":"secret","title":"...","text":"..."} to share a password or key.',
      code: "secret_only_field" });
    const requestedNamespace = args.namespace === "" ? undefined : args.namespace;
    if (args.public === true && requestedNamespace !== undefined && requestedNamespace !== "public" ||
      args.public === false && requestedNamespace === "public") {
      return ctx.refuse("publish", { why: "`public` conflicts with `namespace`.",
        next: 'Use public:true with namespace omitted or "public", or public:false with namespace omitted or a custom namespace.', code: "public_namespace_conflict" });
    }
    const namespace = args.public === true ? "public" : requestedNamespace;
    const selectedKind = args.kind ?? "html";
    const material = materialFor(ctx, selectedKind, args, "publish");
    if ("why" in material) return ctx.refuse("publish", material);
    const { ttlDays, password, deliveryMode, tags, state, domain, linkName, ownerToken } = args;
    const lambda = args.lambda ?? undefined;
    if (domain !== undefined && (selectedKind !== "html" && selectedKind !== "site" ||
      selectedKind === "html" && args.format !== undefined && args.format.toLowerCase() !== "html" || Boolean(password))) {
      return ctx.refuse("publish", { why: "`domain` requires an HTML-format page or site without a password.", next: `Use ${EXAMPLES.html} with the hostname as \`domain\`.`,
        code: "domain_needs_page" });
    }
    if (linkName !== undefined && (namespace !== "public" || !LINK_NAME_KINDS.includes(selectedKind))) {
      return ctx.refuse("publish", { why: "`linkName` needs a public page, site or file.",
        next: "Add public:true to a page, site or file, or omit linkName to keep a random link.", code: "link_name_needs_public" });
    }
    if (args.requireAccount === true && (ctx.authority !== "account" || ownerToken !== undefined)) {
      return ctx.refuse("publish", { why: "`requireAccount` needs the account connection without an explicit owner token.", next: "Connect BrewPage in this client and pass requireAccount=true.",
        code: "require_account_unsigned" });
    }
    const options = { namespace, ttlDays, password, deliveryMode, tags, state, domain, linkName, lambda };
    const selectedToken = ctx.authority === "unsigned" ? ctx.ownerToken(ownerToken) : undefined;
    const token = selectedToken?.token;
    const proof: Record<string, string> = token ? { "X-Owner-Token": token } : {};
    const headers = { ...proof, ...(password ? { "X-Password": password } : {}), ...(deliveryMode ? { "X-Delivery-Mode": deliveryMode } : {}) };
    const path = ctx.apiPath(SEGMENTS[selectedKind]);
    const query: Query = ctx.authority === "account" ? [] : [
      ["ns", ctx.resolveNamespace(namespace)], ["ttl", ttlDays], ["tags", tags?.length ? tags.join(",") : undefined], ["domain", domain],
      ["linkName", linkName],
    ];
    let answer: ApiAnswer;
    if (material.kind === "file") {
      const source = await downloadSource(ctx, material);
      if ("why" in source) return ctx.refuse("download file", source);
      answer = await attemptWrite(() => ctx.authority === "account"
        ? ctx.bridge("publish_file", { ...options, kind: "file", filename: source.filename }, { file: source.file })
        : ctx.raw(ctx.withQuery(path, query), { method: "POST", headers, body: fileForm(source.file, source.filename) }).then(responseRecord));
    } else {
      answer = await attemptWrite(() => ctx.authority === "account" ? ctx.bridge("publish", { ...bridgeMaterial(material), ...options })
        : writeMaterial(ctx, "POST", material, path, headers, state, query, lambda));
    }
    return receipt(ctx, "publish", selectedKind, answer, headers, state, domain, linkName, selectedToken?.fromEnv ?? false, lambda, givenTitle(selectedKind, args));
  });

  ctx.register("list_publications", {
    title: "List BrewPage publications", annotations: READ_ONLY,
    description: "List publications you own by cursor, or search the public gallery by page. Your items carry your private tags; tag filters by one. " +
      "Your first page also carries secretCounts and, when you have one-time secrets, a secrets group; kind secret lists only them (ended picks the group). " +
      "Results can include author-written titles.",
    inputSchema: {
      scope: z.enum(["mine", "gallery"]).optional().describe("Default mine; gallery without an account or owner token. Gallery is public"),
      kind: z.enum([...KINDS, "secret"]).optional().describe("Mine only. Publication kind, or secret"),
      ended: z.boolean().optional().describe("Mine only, secrets. false (default): active secrets, newest first; true: ended ones"),
      status: z.enum(["public", "hidden", "private", "password", "unavailable"]).optional().describe("Mine only"),
      tag: z.string().trim().min(1).max(1000).optional().describe("Mine only. Exact tag, any case"),
      q: z.string().optional(), expiring: z.boolean().optional().describe("Mine only. Expiring within seven days"),
      cursor: z.string().optional().describe("Mine only. nextCursor from the previous result"),
      limit: z.number().int().min(1).max(24).optional().describe("Mine only"),
      page: z.number().int().min(1).optional().describe("Gallery only"),
      size: z.number().int().min(1).max(100).optional().describe("Gallery only"),
      sort: z.enum(["date", "views"]).optional().describe("Gallery only"), ownerToken,
    },
    oauthScopes: ["publications:read"],
  }, async ({ scope: asked, kind, ended, status, tag, q, expiring, cursor, limit, page, size, sort, ownerToken }) => {
    const mineOnly = { kind, ended, status, tag, expiring, cursor, limit, ownerToken };
    // No scope, no owner proof, no mine-only argument: the gallery answers, as agents retried with scope gallery anyway.
    const unsignedDefault = asked === undefined && ctx.authority !== "account" && !ctx.ownerToken().token
      && Object.values(mineOnly).every((value) => value === undefined);
    const scope = asked ?? (unsignedDefault ? "gallery" : "mine");
    if (scope === "gallery") {
      const unsupported = Object.entries(mineOnly).find(([, value]) => value !== undefined);
      if (unsupported) return ctx.refuse("list gallery", { why: `\`${unsupported[0]}\` is for your own publications.`, next: 'Use {"scope":"gallery"} with optional q, page, size and sort.',
        code: "gallery_mine_field" });
      const path = ctx.withQuery(ctx.apiPath("gallery"), [["q", q], ["page", page ?? 1], ["size", size], ["sort", sort]]);
      return listAnswer(ctx, await ctx.api("GET", path), "gallery", undefined, unsignedDefault ? GALLERY_DEFAULT_NOTICE : undefined);
    }
    const unsupported = Object.entries({ page, size, sort }).find(([, value]) => value !== undefined);
    if (unsupported) return ctx.refuse("list publications", { why: `\`${unsupported[0]}\` is for the public gallery.`, next: 'Use {"scope":"mine","limit":5} and the previous nextCursor when paging.',
      code: "mine_gallery_field" });
    if (ended !== undefined && kind !== undefined && kind !== "secret" || kind === "secret" && status !== undefined) {
      return ctx.refuse("list publications", { why: "`ended` is for secrets and `status` for publications.", next: 'Use {"kind":"secret","ended":true} for ended secrets, or status without kind secret.',
        code: "ended_status_mixed" });
    }
    if (ctx.authority === "account") {
      const answer = await ctx.bridge("list_publications", { scope, kind, status, tag, q, expiring, cursor, limit, ended });
      return listAnswer(ctx, answer, "mine");
    }
    const token = ctx.ownerToken(ownerToken).token;
    if (!token) return ctx.refuse("list publications", { why: "Owner authorization is required.", next: 'Pass ownerToken or connect your account to list your publications.',
      reason: "owner_proof", code: "list_proof_needed" });
    const headers = { "X-Owner-Token": token };
    const secrets = { ended, q, tag, expiring, limit };
    // As the bridge: kind secret = one secrets group by its own cursor; else publications, plus the first secrets page when any exist.
    if (kind === "secret") {
      const group = await ctx.api("GET", secretListPath(ctx, { ...secrets, cursor }), undefined, headers);
      return group.ok ? listAnswer(ctx, { ...group, data: { items: [], total: 0, secrets: group.data } }, "mine", headers) : listAnswer(ctx, group, "mine", headers);
    }
    const path = ctx.withQuery(ctx.apiPath("publications"), [["type", kind], ["status", status], ["q", q], ["tag", tag], ["expiring", expiring?.toString()], ["cursor", cursor], ["limit", limit]]);
    const answer = await ctx.api("GET", path, undefined, headers);
    const counts = record(record(answer.data).secretCounts);
    if (!answer.ok || kind !== undefined || status !== undefined || cursor !== undefined || !(Number(counts.active) > 0 || Number(counts.spent) > 0)) {
      return listAnswer(ctx, answer, "mine", headers);
    }
    const group = await ctx.api("GET", secretListPath(ctx, secrets), undefined, headers);
    if (!group.ok) return failure(ctx, "list secrets", group, headers);
    return listAnswer(ctx, { ...answer, data: { ...record(answer.data), secrets: group.data } }, "mine", headers);
  });

  registerRead(ctx);
  registerUpdates(ctx);
}

function listAnswer(ctx: CompactContext, answer: ApiAnswer, scope: "mine" | "gallery", proof?: Record<string, string>, notice?: string) {
  if (!answer.ok) return failure(ctx, "list publications", answer, proof);
  const data = record(answer.data);
  if (!Array.isArray(data.items)) return ctx.text("BrewPage returned an invalid publication list.", true);
  const items = data.items.map(record).map((row) => ({ ...row, kind: row.kind ??
    (scope === "gallery" && row.type !== "file" && row.type !== "site" ? "html" : row.type) }));
  const secrets = data.secrets === undefined ? "" : 'Secrets: target one as {"kind":"secret","id":<ref>}; they never show the content, key or secret link. More secrets: kind secret with secrets.nextCursor as cursor.';
  const guidance = [notice, TITLES_NOTE.guide, secrets].filter(Boolean).join(" ");
  const structuredContent = { ...data, items, guidance };
  const shown = { ...data, items };
  return { ...ctx.text(`${notice ? `${notice}\n` : ""}${TITLES_NOTE.text}${secrets ? `\n${secrets}` : ""}\n${JSON.stringify(shown)}`),
    structuredContent };
}

function registerRead(ctx: CompactContext): void {
  ctx.register("read_publication", {
    title: "Read a BrewPage publication", annotations: READ_ONLY,
    description: "Read content, owner source, owner settings, statistics or server code for a publication. Content: anyone who can open it reads it with its link (plus password if asked); no owner token needed, and reading never needs publishing. Source, settings, stats and lambda need owner proof. Site content returns its manifest or named path. File content returns a download reference. KV without key lists keys. Continue long content with the returned offset. Outside this tool, a GET of the link with ?as=markdown returns an HTML page, a site page or a document (PDF, docx, xlsx, pptx, OpenDocument) as Markdown, except on a custom domain. A secret ({\"kind\":\"secret\",\"id\":<ref>} or its manage link) returns its state, views and open times, never its content.",
    inputSchema: {
      ...targetFields,
      link: readerLink,
      view: z.enum(["content", "source", "settings", "stats", "lambda"]).optional()
        .describe("Default content. Visitor entries (Page data) are never in source: use read_page_data. HTML source, settings, stats and lambda are owner reads; lambda: server code of a page or site with switches, counters, usage and the newest runs with logs and notices (delivery of its Telegram and email messages; get_guide topic=lambda before changing code)"),
      key, path: z.string().min(1).optional().describe("Relative site file path. Omit for the owner manifest"),
      password: z.string().optional().describe("Reader password when content is protected"),
      offset: z.number().int().min(0).optional().describe("Next character offset from a previous read; view lambda: the returned nextOffset of older runs"),
      range: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional().describe("Stats only. Days, default 30"),
      tz: z.string().min(1).optional().describe("Stats only. IANA time zone, default UTC"),
    },
    oauthScopes: ["publications:read", "page-data:read"],
  }, async (args) => {
    const { view = "content", offset, range, tz, manageUrl } = args;
    const byLink = args.link !== undefined;
    const secret = byLink ? undefined : selectSecret(ctx, args);
    if (secret && "refusal" in secret) return ctx.refuse("read secret", secret.refusal);
    if (secret) {
      const extra = Object.entries({ view: args.view === "content" ? undefined : args.view, key: args.key, path: args.path, password: args.password, offset, range, tz })
        .find(([, value]) => value !== undefined);
      if (extra) return ctx.refuse("read secret", { why: `\`${extra[0]}\` is unavailable for a secret: reads give its details, never its content.`, next: "Send the secret target alone." });
      const answer = ctx.authority === "account" && !secret.headers["X-Manage-Key"]
        ? await ctx.bridge("read_publication", { kind: "secret", id: secret.ref })
        : await ctx.api("GET", ctx.apiPath("secrets", "owner", secret.ref), undefined, secret.headers);
      return secretItemAnswer(ctx, "read secret", answer);
    }
    const manifest = view === "content" && args.path === undefined && (!byLink && args.kind === "site" || manageUrl !== undefined);
    const selected = await selectLinkOrTarget(ctx, args, view !== "content" || manifest || manageUrl !== undefined ? "owner" : "reader", OWNER_VIEW_NEEDED);
    if ("miss" in selected) return readMiss(ctx, "read publication");
    if ("why" in selected) return ctx.refuse("read publication", selected);
    const { target, resolved } = selected;
    const { kind, namespace, id } = target;
    const path = args.path ?? (kind === "site" ? resolved?.path : undefined);
    // A KV link's path is its key; a link's `?p=` is its reader password.
    const key = args.key ?? (kind === "kv" ? resolved?.path : undefined);
    const password = args.password ?? (view === "content" ? resolved?.linkPassword : undefined);
    // A link's content read takes the reader route in every mode, as a browser would; a site root reads its entry.
    const anonymous = resolved !== undefined && view === "content";
    const siteEntry = anonymous && kind === "site" && path === undefined;
    // A management link only names the target of a content read: the reader route gets no key (it takes none).
    const linkReader = manageUrl !== undefined && view === "content" && !(kind === "site" && path === undefined);
    const ownerRead = view !== "content" || manifest && !linkReader;
    const headers = linkReader ? {} : selected.headers;
    const shown = resolved ? { kind, link: resolved.link } : undefined;
    const misplaced = Object.entries({
      key: view !== "content" || kind !== "kv" ? key : undefined,
      path: view !== "content" || kind !== "site" ? args.path : undefined,
      password: ownerRead ? password : undefined,
      range: view !== "stats" ? range : undefined,
      tz: view !== "stats" ? tz : undefined,
      offset: view === "content" && kind === "file" ? offset : undefined,
    }).find(([, value]) => value !== undefined);
    if (misplaced) return ctx.refuse("read publication", { why: `\`${misplaced[0]}\` is unavailable for ${kind} ${view}.`, next: "Use the target and view alone, then add an option supported by that view.",
      code: "view_option_unavailable" });
    const bridgeRead = (answer: ApiAnswer) => {
      if (view === "source") return readSource(ctx, answer, {}, offset);
      if (answer.ok && view === "content" && (kind === "html" || kind === "site" && path !== undefined)) {
        if (typeof answer.data === "string") return readText(ctx, answer.data, offset);
        const { content, ...details } = record(answer.data);
        if (typeof content === "string") return readText(ctx, content, offset, details);
      }
      return readRecord(ctx, answer, {}, offset);
    };
    if (anonymous && resolved.passwordRequired && !password) {
      // An owner reads their own protected page through the account; anyone else needs its password.
      if (ctx.authority === "account") {
        const answer = await ctx.bridge("read_publication", { ...target, view, key, path });
        if (answer.ok) return bridgeRead(answer);
      }
      return ctx.refuse("read publication", PASSWORD_ASK);
    }
    if (view === "source" && kind !== "html") {
      return ctx.refuse("read publication", { why: "`source` is available for HTML publications.", next: "Use view=content for this publication.", code: "source_html_only" });
    }
    if (view === "lambda") {
      if (kind !== "html" && kind !== "site") return ctx.refuse("read publication", { why: "Server code exists only on HTML pages and sites.", next: "Use an html or site target. Unsure? get_guide topic=lambda.",
        code: "lambda_page_only" });
      // With offset: one page of older runs (`.../lambda/runs`); without: the whole view with the newest runs.
      const answer = ctx.authority === "account" ? await ctx.bridge("read_publication", { ...target, view, offset })
        : await ctx.api("GET", offset === undefined ? ctx.apiPath(namespace, id, "lambda")
          : ctx.withQuery(ctx.apiPath(namespace, id, "lambda", "runs"), [["offset", offset]]), undefined, headers);
      return lambdaRead(ctx, answer, headers, offset);
    }
    if (ctx.authority === "account" && !linkReader && !anonymous && (ownerRead || namespace !== "public")) {
      const answer = await ctx.bridge("read_publication", { ...target, view, key, path, range, tz, password });
      // A signed-in reader who does not own the page still reads what its link opens: one retry on the reader route.
      const retryReader = !ownerRead && !answer.ok && [401, 403, 404, 410].includes(answer.status);
      if (!retryReader) return bridgeRead(answer);
    }

    const base = [SEGMENTS[kind], namespace, id];
    if (view === "stats") {
      const stats = ctx.withQuery(ctx.apiPath("publications", kind, namespace, id, "stats"), [["range", range], ["tz", tz]]);
      return readRecord(ctx, await ctx.api("GET", stats, undefined, headers), headers, offset);
    }
    if (view === "settings") {
      const hosting = await ctx.api("GET", ctx.apiPath(...base, "hosting"), undefined, headers);
      if (!hosting.ok || kind !== "html") return readRecord(ctx, hosting, headers, offset);
      const settings = await ctx.api("GET", ctx.apiPath(...base, "settings"), undefined, headers);
      if (!settings.ok) return failure(ctx, "read publication settings", settings, headers);
      return readRecord(ctx, { ...hosting, data: { ...record(hosting.data), settings: settings.data } }, headers, offset);
    }
    if (view === "source") return readSource(ctx, await ctx.api("GET", ctx.apiPath(...base, "source"), undefined, headers), headers, offset);

    const readerHeaders = { ...headers, ...(password ? { "X-Password": password } : {}) };
    if (kind === "file") {
      const downloadPath = ctx.withQuery(ctx.apiPath(...base), [["dl", 1]]);
      const response = await ctx.raw(downloadPath, { method: "HEAD", headers: readerHeaders, redirect: "manual" });
      if (response.status === 308 && response.headers.get("Location") === `${ctx.apiPath("html", namespace, id)}?dl=1`) {
        return ctx.refuse("read file", { why: "The selected file address was converted to an HTML publication.", next: "Read the same namespace and id with kind=html." });
      }
      if (readerMissed(response.status)) return readMiss(ctx, "read publication");
      if (!response.ok) return failure(ctx, "read file", await responseRecord(response), readerHeaders);
      const at = located(target, response.headers);
      const download = ctx.withQuery(ctx.apiPath(SEGMENTS.file, at.namespace, at.id), [["dl", 1]]);
      return readText(ctx, JSON.stringify({ ...shown, ...binaryDetails(response.headers, new URL(download, ctx.publicOrigin).href) }));
    }
    if (kind === "site" && (path !== undefined || siteEntry)) {
      const parts = path?.split("/") ?? [];
      if (parts.some((part) => !part || part === "." || part === ".." || part.includes("\\"))) {
        return ctx.refuse("read site file", { why: "`path` is not a relative site file path.", next: 'Use a manifest path such as "assets/main.css".', code: "site_path_invalid" });
      }
      // An empty file path serves the site's entry file.
      const filePath = siteEntry ? `${ctx.apiPath(...base, "files")}/` : ctx.apiPath(...base, "files", ...parts);
      const response = await ctx.raw(filePath, { method: "GET", headers: readerHeaders });
      if (readerMissed(response.status)) {
        await response.body?.cancel();
        return readMiss(ctx, "read publication");
      }
      if (!response.ok) return failure(ctx, "read site file", await responseRecord(response), readerHeaders);
      if (isTextType(response.headers.get("Content-Type"))) return readText(ctx, await response.text(), offset, shown);
      await response.body?.cancel();
      return readText(ctx, JSON.stringify({ ...shown, ...binaryDetails(response.headers, new URL(filePath, ctx.publicOrigin).href) }));
    }
    const resource = ctx.apiPath(...base, ...(kind === "kv" && key !== undefined ? [key] : []));
    const answer = await ctx.api("GET", resource, undefined, readerHeaders, kind === "html" ? "text" : "json");
    // A missing KV key in an open store is an ordinary answer; every other reader miss reads the same.
    if (readerMissed(answer.status) && !(kind === "kv" && key !== undefined)) return readMiss(ctx, "read publication");
    if (!answer.ok) return readRecord(ctx, answer, readerHeaders, offset);
    if (kind !== "html") return shown ? readText(ctx, JSON.stringify(answer.data) ?? "null", offset, shown) : readRecord(ctx, answer, readerHeaders, offset);
    const canonical = answer.headers.get("X-Canonical-Link") ?? undefined;
    const at = located(target, answer.headers);
    return readText(ctx, String(answer.data), offset, shown ? { ...shown, link: canonical ?? shown.link, contentType: answer.headers.get("Content-Type") } : {
      kind, namespace: at.namespace, id: at.id, link: canonical, contentType: answer.headers.get("Content-Type"),
    });
  });
}

/** Runs kept so the answer stays near one read part (40,000 chars); the cut rest is read on by `nextOffset` (runs to skip). */
function lambdaRead(ctx: CompactContext, answer: ApiAnswer, proof: Record<string, string>, offset?: number) {
  if (!answer.ok) return failure(ctx, "read server code", answer, proof);
  const data = record(answer.data);
  const runs: unknown[] = Array.isArray(data.runs) ? data.runs : [];
  let size = JSON.stringify({ ...data, runs: [] }).length;
  let kept = 0;
  // A page of older runs always shows its first run; the full view may show none when the code alone fills the part.
  for (const run of runs) {
    size += JSON.stringify(run).length + 1;
    if (size > LAMBDA_TEXT_BOUND && (kept > 0 || offset === undefined)) break;
    kept++;
  }
  const nextOffset = kept < runs.length ? (offset ?? 0) + kept : typeof data.nextOffset === "number" ? data.nextOffset : null;
  const shown = { ...data, runs: runs.slice(0, kept), nextOffset };
  const older = nextOffset === null ? undefined : `Older runs: read_publication view lambda with offset ${nextOffset}.`;
  const guidance = [LAMBDA_NOTE.guide, older].filter(Boolean).join(" ");
  return { ...ctx.text([LAMBDA_NOTE.text, JSON.stringify(shown),
    ...(older ? [older] : [])].join("\n")), structuredContent: { ...shown, guidance } };
}

function readSource(ctx: CompactContext, answer: ApiAnswer, headers: Record<string, string>, offset?: number) {
  if (!answer.ok) return failure(ctx, "read publication source", answer, headers);
  const { content, ...details } = record(answer.data);
  if (typeof content !== "string") return ctx.text("BrewPage returned no stored source.", true);
  // Models looking for visitor entries in source find the right tool, before the content, never inside it.
  return readText(ctx, content, offset, details, SOURCE_HAS_NO_ENTRIES);
}

const SOURCE_HAS_NO_ENTRIES = "Saved visitor entries (Page data) are never in source: read_page_data lists them.";

function registerUpdates(ctx: CompactContext): void {
  ctx.register("update_publication", {
    title: "Replace BrewPage publication content", annotations: DESTRUCTIVE,
    description: "Replace an existing publication named by its link, its kind and target, or its private manageUrl; needs owner proof (connected owning account, ownerToken or manageUrl). A site update fully replaces its file bundle. File updates fetch a public HTTP(S) URL. KV writes one key. lambda without content or files changes only the server code. A missing publication is never created. To change only the title, use `publication_settings`.",
    inputSchema: { ...targetFields, ...materialFields,
      entry: materialFields.entry.describe("Required for sites. Keep the existing entryFile unless changing it."),
      format: materialFields.format.describe("Omit to keep the saved format. Send html when replacing with HTML."),
      state: materialFields.state.describe("Page data settings for HTML-format pages and sites: {} enables with defaults; " +
        "{\"collections\":{\"answers\":{\"mode\":\"private\"}}} names lists (private or shared); signIn sets visitor sign-in; " +
        "null disables on update. Read get_guide topic=page-data first") },
    oauthScopes: ["publications:write", "page-data:read", "page-data:write"],
    fieldsFor: updateFields,
  }, async (args, cachedCall) => {
    if (args.link === undefined && selectSecret(ctx, args)) {
      return ctx.refuse("update publication", { why: "A secret's content can't be replaced.", next: "Change title, note or tags with publication_settings, or create a new secret." });
    }
    const selected = await selectLinkOrTarget(ctx, args, "owner");
    if ("miss" in selected) return readMiss(ctx, "update publication");
    if ("why" in selected) return ctx.refuse("update publication", selected);
    const { target, headers } = selected;
    const { kind, namespace, id } = target;
    const codeOnly = codeOnlyFor(kind, args);
    if (codeOnly && "why" in codeOnly) return ctx.refuse("update publication", codeOnly);
    if (codeOnly) {
      const { state, lambda = null } = args;
      const answer = await attemptWrite(() => ctx.authority === "account"
        ? ctx.bridge("update_publication", { kind: codeOnly.kind, namespace, id, lambda, state })
        : ctx.api("PUT", ctx.apiPath(SEGMENTS[kind], namespace, id), { lambda, state }, headers));
      return receipt(ctx, "update", kind, answer, headers, state, undefined, undefined, false, lambda);
    }
    const material = materialFor(ctx, kind, args, "update");
    if ("why" in material) return ctx.refuse("update publication", material);
    if (material.kind === "site" && !cachedCall) {
      const { entry, files } = material;
      if (entry === undefined) return ctx.refuse("update site", { why: "`entry` is required for a site replacement.",
        next: "Send the existing entryFile from the site's manifest or receipt, or explicitly choose a new entry in the replacement bundle." });
      const retained = retainedEntryPath(entry, files);
      if (retained === undefined) return ctx.refuse("update site", { why: "`entry` must name an accepted HTML file in the replacement bundle.",
        next: "Include the named entry as an HTML file in files, or explicitly choose another HTML entry from the bundle." });
      let allowed: unknown;
      try {
        const limits = ctx.authority === "account" ? await ctx.bridge("limits", {}) : await ctx.api("GET", ctx.apiPath("limits"));
        if (limits.ok) allowed = record(record(limits.data).sites).allowedExtensions;
      } catch (error) {
        if (isClientAbort(error)) throw error;
      }
      if (!Array.isArray(allowed) || allowed.some((extension) => typeof extension !== "string")) {
        return ctx.refuse("update site", { why: "BrewPage did not confirm the site's upload extensions.",
          next: "Read the current upload limits before asking to replace the site." });
      }
      const extension = retained.slice(retained.lastIndexOf(".") + 1).toLowerCase();
      if (!allowed.includes(extension)) return ctx.refuse("update site", { why: "The deployment does not accept the named entry's extension.",
        next: "Keep the current site or explicitly select an allowed HTML entry from the bundle." });
      material.entry = retained;
    }
    const path = ctx.apiPath(SEGMENTS[kind], namespace, id, ...(material.kind === "kv" ? [material.key] : []));
    const { state, tags, lambda } = args;
    let answer: ApiAnswer;
    if (material.kind === "file") {
      const source = await downloadSource(ctx, material);
      if ("why" in source) return ctx.refuse("download file", source);
      answer = await attemptWrite(() => ctx.authority === "account"
        ? ctx.bridge("update_file", { ...target, kind: "file", filename: source.filename }, { file: source.file })
        : ctx.raw(path, { method: "PUT", headers, body: fileForm(source.file, source.filename) }).then(responseRecord));
    } else {
      answer = await attemptWrite(() => ctx.authority === "account" ? ctx.bridge("update_publication", { ...bridgeMaterial(material), namespace, id, state, tags, lambda })
        : writeMaterial(ctx, "PUT", material, path, headers, state, [["tags", tags?.join(",")]], lambda));
    }
    return receipt(ctx, "update", kind, answer, headers, state, undefined, undefined, false, lambda);
  });

  ctx.register("delete_publication", {
    title: "Delete a BrewPage publication or KV key", annotations: DESTRUCTIVE,
    description: "Permanently delete the exact publication. For KV, specify key to delete that key only. Deleting the last key also removes the store. Omitting key deletes the entire store. " +
      "A secret ({\"kind\":\"secret\",\"id\":<ref>} or its manage link): a working link stops working at once, then its record leaves your list.",
    inputSchema: { ...targetFields, key },
    oauthScopes: ["publications:write"],
  }, async (args) => {
    const secret = args.link === undefined ? selectSecret(ctx, args) : undefined;
    if (secret && "refusal" in secret) return ctx.refuse("delete secret", secret.refusal);
    if (secret) {
      if (args.key !== undefined) return ctx.refuse("delete secret", { why: "`key` is only available for a KV target.", next: "Send the secret target alone." });
      const answer = await attemptWrite(() => ctx.authority === "account" && !secret.headers["X-Manage-Key"]
        ? ctx.bridge("delete_publication", { kind: "secret", id: secret.ref })
        : ctx.api("DELETE", ctx.apiPath("secrets", "owner", secret.ref), undefined, secret.headers));
      if (!answer.ok) return failure(ctx, "delete secret", answer, secret.headers);
      if (answer.status !== 204) return failure(ctx, "delete secret", writeOutcomeUnknown(), secret.headers);
      return { ...ctx.text(`Deleted secret ${secret.ref}: its link no longer opens and its record left your list.`),
        structuredContent: { kind: "secret", ref: secret.ref, deleted: true } };
    }
    const selected = await selectLinkOrTarget(ctx, args, "owner");
    if ("miss" in selected) return readMiss(ctx, "delete publication");
    if ("why" in selected) return ctx.refuse("delete publication", selected);
    const { target, headers, resolved } = selected;
    const { kind, namespace, id } = target;
    if (args.key !== undefined && kind !== "kv") {
      return ctx.refuse("delete publication", { why: "`key` is only available for a KV target.", next: "Use the desired KV target and key, or omit key to delete the selected non-KV publication." });
    }
    // A KV link with a key path names that key, never the whole store; a site link's path never narrows a delete.
    const linkKey = kind === "kv" ? resolved?.path : undefined;
    if (args.key !== undefined && linkKey !== undefined && args.key !== linkKey) {
      return ctx.refuse("delete publication", { why: "`key` differs from the KV key the link names.",
        next: "Send the link alone to delete the key it names, or the store's link without a key path plus key." });
    }
    const key = args.key ?? linkKey;
    const path = ctx.apiPath(SEGMENTS[kind], namespace, id, ...(key === undefined ? [] : [key]));
    const answer = await attemptWrite(() => ctx.authority === "account" ? ctx.bridge("delete_publication", { ...target, key })
      : ctx.api("DELETE", path, undefined, headers));
    if (!answer.ok) return failure(ctx, "delete publication", answer, headers);
    if (ctx.authority === "account" && answer.status !== 204) return failure(ctx, "delete publication", writeOutcomeUnknown());
    const at = located(target, answer.headers);
    return { ...ctx.text(`Deleted ${kind} ${at.namespace}/${at.id}${key === undefined ? "" : ` key ${JSON.stringify(key)}`}.`),
      structuredContent: { ...at, key, deleted: true } };
  });
}
