import { z } from "zod";
import { noContent, publicationConfirmed, sendWrite, writeUnknown, type ApiAnswer, type BridgeInputs, type CompactContext, type OwnerProof, type PublicationKind, type Refusal, type Target } from "./context.js";
import { inFields, noticeInTools, OWNER_KEY_HELP } from "./guidance.js";
// Functions only: secret.js imports this module too, so no value of it may run at load time here.
import { secretItemAnswer, selectSecret } from "./secret.js";
import { KV_NAMESPACE_NEEDED } from "./target-tolerance.js";
import { ID_OR_REF_TEXT, ID_TEXT, LINK_IS_MANAGE, linkConflict, linkKindConflict, NAMESPACE_TEXT, OWNER_PROOF_NEEDED, ownerLink, readMiss, resolveLink, unprovedLink } from "./links.js";

const PUBLICATION_KINDS = ["html", "site", "file", "json", "kv"] as const;
const PAGE_KINDS = ["html", "site"] as const;
const SEGMENT = { html: "html", site: "sites", file: "files", json: "json", kv: "kv" };
const ACTIONS = {
  make_private: ["private"],
  make_public: ["public"],
  rotate_link: ["rotate"],
  reset_manage_link: ["manage-key"],
  revoke_reader_access: ["access", "revoke"],
} as const;
export const SETTINGS_OUTCOME_UNKNOWN = "BrewPage did not confirm the settings change. Read the current publication settings with read_publication view=settings before deciding which changes to request again.";
/** Kinds a link name exists on; it also needs namespace public. */
export const LINK_NAME_KINDS: readonly PublicationKind[] = ["html", "site", "file"];
/** Kinds that take comments (app `CommentTargets.TYPES`). */
const COMMENT_KINDS: readonly PublicationKind[] = ["html", "site", "file", "json"];
/** Notices of an unwritten comment-mode ask (app `CommentOwnerService`): outside a profile, or not account credentials (R21). */
const COMMENTS_FIXED = "comments-need-profile";
const COMMENTS_ACCOUNT = "comments-need-account";
const ACCOUNT_TOKENS_PAGE = "https://account.brewpage.app/tokens";
export const LINK_NAME_FORWARDS = "Give the user the exact new link; the previous address forwards to it.";

/** Profile step of `link-name-needs-account` / 403 `LINK_NAME_NEEDS_ACCOUNT`; `then` = the call after it. */
export function linkNameNeedsProfile(fromEnv: boolean, then: string): string {
  return `give the user the owner token (it is theirs${fromEnv ? "; it is the BREWPAGE_OWNER_TOKEN value in this server's settings" : ""}) ` +
    `and ask them to sign in at ${ACCOUNT_TOKENS_PAGE} (free), press "Add existing token" and paste it; then ${then}. ` +
    "With an admin profile token, the account tool's bind_token action adds it instead.";
}

/** Next step after a refused link-name change; empty when the server message is enough. */
export function linkNameHint(code: unknown, retryAfter: unknown, proof: "ownerToken" | "manageKey" | "account", fromEnv = false): string[] {
  const seconds = Number(retryAfter);
  switch (code) {
    case "LINK_NAME_NEEDS_ACCOUNT": return proof === "manageKey"
      ? ["Link names need a free BrewPage profile: the user opens https://account.brewpage.app/claim while signed in and enters this management link, then repeat this change."]
      : [`Link names need a free BrewPage profile: ${linkNameNeedsProfile(fromEnv, "repeat this change")}`];
    case "LINK_NAME_PAUSED": return [`Do not retry link names${Number.isFinite(seconds) && seconds > 0
      ? ` before ${new Date(Date.now() + seconds * 1000).toISOString()}` : " now"}; never retry in a loop. Tell the user the message above.`];
    case "LINK_NAME_UNAVAILABLE": return ["That name cannot be used: ask the user for another name."];
    default: return [];
  }
}

/** Next step after an unwritten comment-mode ask: [inProfile] false = outside a profile, else only account credentials change it. */
function commentsNotChanged(context: CompactContext, target: Target, inProfile: boolean, proof: "ownerToken" | "manageKey", fromEnv: boolean): string {
  if (inProfile) {
    const page = `${context.accountOrigin}/p/${SEGMENT[target.kind]}/${encodeURIComponent(target.namespace)}/${encodeURIComponent(target.id)}#comments`;
    return `Not changed: comments change only in the owner's BrewPage account. The user opens ${page} while signed in and chooses there, ` +
      "or connect BrewPage in this client and repeat this change.";
  }
  return proof === "manageKey"
    ? `Not changed: the publication is outside a profile. To choose who can comment, the user opens ${context.accountOrigin}/claim while signed in and enters this management link, then changes it in the account.`
    : `Not changed: the publication is outside a profile. To choose who can comment, ${linkNameNeedsProfile(fromEnv, "repeat this change")}`;
}

export const ownerAddress = {
  link: ownerLink,
  namespace: z.string().regex(/^[a-z0-9-]{1,32}$/).optional().describe(NAMESPACE_TEXT),
  id: z.string().regex(/^[A-Za-z0-9]{10}$/).optional().describe(ID_TEXT),
  ownerToken: z.string().trim().min(1).optional().describe("Owner token for this publication"),
  manageUrl: z.string().min(1).optional().describe("Private management link; use in place of the address and owner token"),
};

interface OwnerAddress {
  kind?: PublicationKind;
  namespace?: string;
  id?: string;
  manageUrl?: string;
  ownerToken?: string;
}

/** Owner target named by `link`: proof first (as resolveOwnerAddress), then the anonymous resolver. */
export async function linkedOwnerAddress(context: CompactContext, args: OwnerAddress & { link?: string }, kinds: readonly PublicationKind[],
  ownerRefusal: Refusal = OWNER_PROOF_NEEDED): Promise<{ target: Target; proof?: OwnerProof } | { refusal: Refusal } | { miss: true }> {
  const conflict = linkConflict(args);
  if (conflict) return { refusal: conflict };
  let proof: OwnerProof | undefined;
  if (args.ownerToken !== undefined || context.authority !== "account") {
    const { token } = context.ownerToken(args.ownerToken);
    if (!token) return { refusal: unprovedLink(context, args.link ?? "", ownerRefusal) };
    proof = { ownerToken: token };
  }
  const result = await resolveLink(context, args.link ?? "");
  if (!("resolved" in result)) return result;
  const kindConflict = linkKindConflict(args.kind, result.resolved);
  if (kindConflict) return { refusal: kindConflict };
  const { kind, namespace, id } = result.resolved;
  if (!kinds.includes(kind)) return { refusal: { why: `This link opens a ${kind} publication.`, next: `Send the link of ${kinds.length > 2 ? "a publication of a supported kind" : "an HTML page or site"}.`,
    code: "link_kind_unsupported" } };
  return { target: { kind, namespace, id }, ...(proof ? { proof } : {}) };
}

export function resolveOwnerAddress(context: CompactContext, args: OwnerAddress, kinds: readonly PublicationKind[],
  requireKind: true, ownerRefusal?: Refusal): { target: Target; proof?: OwnerProof } | { refusal: Refusal };
export function resolveOwnerAddress(context: CompactContext, args: OwnerAddress, kinds: readonly PublicationKind[],
  requireKind?: false, ownerRefusal?: Refusal): { target: Omit<Target, "kind"> & { kind?: PublicationKind }; proof?: OwnerProof } | { refusal: Refusal };
export function resolveOwnerAddress(context: CompactContext, args: OwnerAddress, kinds: readonly PublicationKind[], requireKind = false,
  ownerRefusal: Refusal = OWNER_PROOF_NEEDED) {
  const { kind, namespace, id, manageUrl, ownerToken } = args;
  if (manageUrl !== undefined) {
    const parsed = context.manageTarget(manageUrl);
    if ("refusal" in parsed) return parsed;
    if (ownerToken !== undefined) return { refusal: { why: "Both manageUrl and ownerToken were supplied.", next: "Send one owner proof.", code: "proof_mixed" } };
    if (!ownerAddress.namespace.safeParse(parsed.namespace).success || !kinds.includes(parsed.kind) || (kind !== undefined && kind !== parsed.kind) ||
      (namespace !== undefined && namespace !== parsed.namespace) || (id !== undefined && id !== parsed.id)) {
      return { refusal: { why: "manageUrl does not match the publication target.", next: "Send the correct management link by itself.", code: "manage_link_mismatch" } };
    }
    const { key, ...target } = parsed;
    return { target, proof: { manageKey: key } };
  }
  if (kind === "kv" && !namespace && id) return { refusal: KV_NAMESPACE_NEEDED };
  if (!namespace || !id || (requireKind && !kind)) {
    return { refusal: { why: "The publication address is incomplete.", next: `Send its link, ${requireKind ? "kind, " : ""}namespace and id from the receipt, or the private manageUrl. Unsure? get_guide topic=links.`,
      code: "target_incomplete" } };
  }
  const target = { kind, namespace, id };
  if (ownerToken === undefined && context.authority === "account") return { target };
  const { token } = context.ownerToken(ownerToken);
  if (token) return { target, proof: { ownerToken: token } };
  return { refusal: ownerRefusal };
}

export function ownerHeaders(proof: OwnerProof): Record<string, string> {
  return "manageKey" in proof ? { "X-Manage-Key": proof.manageKey } : { "X-Owner-Token": proof.ownerToken };
}

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function apiError(answer: ApiAnswer): string {
  const { code, message, reason } = record(answer.data);
  const retryAfter = answer.headers.get("Retry-After");
  return [`HTTP ${answer.status}`, code, message, reason, retryAfter ? `Retry-After: ${retryAfter}` : undefined]
    .filter((part): part is string => typeof part === "string" && part.length > 0).join(" · ");
}

const ordinaryFields = {
  listed: z.boolean().optional().describe("false: hide from gallery and search, same link; true: list an eligible public publication again"),
  badgeHidden: z.boolean().optional().describe("Hide or show the BrewPage badge"),
  title: z.string().max(200).optional().describe("One-line title; empty restores the content title"),
  password: z.string().nullable().optional().describe("Reader password; null removes it"),
  extend: z.literal(true).optional().describe("Set true to extend storage to the profile limit"),
  deliveryMode: z.enum(["path", "subdomain"]).optional(),
  expectedVersion: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional().describe("Hosting version, with deliveryMode only"),
  linkName: z.string().nullable().optional().describe("Readable name for the public link of a page, site or file: 6-20 of a-z, 0-9 and hyphens, " +
    "with a letter; null removes it. Needs a profile token, or an owner token added to a free BrewPage profile"),
  state: z.record(z.string(), z.unknown()).nullable().optional().describe("{} enables Page data, named rules merge " +
    "(e.g. {\"collections\":{\"answers\":{\"maxDocsPerVisitor\":5}}}), null disables and keeps entries. " +
    "signIn (keys ask, who, newRole, users; {} = defaults) sets visitor sign-in and replaces the earlier one whole, null turns it off and keeps its people. Unsure? get_guide topic=page-data"),
  tags: z.array(z.string()).optional().describe("Your private tags, replacing the set; [] clears. Up to 10, 1-32 characters, no commas, " +
    "saved lowercase. Needs a profile publication"),
  comments: z.enum(["off", "signed_in", "everyone"]).nullable().optional().describe("Who may comment on a page, site, file or JSON: off, " +
    "signed_in (people signed in to BrewPage) or everyone (with a human check); null reports it. People comment in the browser. " +
    "Only the owning account changes it (connected account or a token held by the profile); a management link only reports it. " +
    "Outside a profile it is fixed: public everyone, private off"),
  lambda: z.object({ enabled: z.boolean().optional(), accountRead: z.boolean().optional() }).strict().nullable().optional()
    .describe("Server code switches of a page or site: enabled (false: the code does not run; saves follow the page's list rules), " +
      "accountRead (\"Reads your other pages\", only from the profile that published the code); null reports them. Unsure? get_guide topic=lambda"),
};
/** Switch fields of the server code view (REST `GET/PATCH /api/{ns}/{id}/lambda`); code, counters and runs stay in read_publication. */
const LAMBDA_SWITCHES = ["enabled", "pausedByBrewPage", "running", "accountRead", "accountReadAllowed", "version", "handlers", "endpoints"];
const LAMBDA_PROFILE_HINT = "accountRead changes only from the profile that published the code: connect that BrewPage account in this client, " +
  "or send a token of that profile as ownerToken.";
const settingsSchema = {
  ...ownerAddress,
  id: ownerAddress.id.describe(ID_OR_REF_TEXT),
  manageUrl: ownerAddress.manageUrl.describe("Private management link of a publication or secret; use in place of the address and owner token"),
  kind: z.enum([...PUBLICATION_KINDS, "secret"]).optional().describe("Publication kind, or secret: then only title, note and tags"),
  note: z.string().max(500).optional().describe("Secrets only. Your own note; \"\" clears it"),
  action: z.enum(["make_private", "make_public", "rotate_link", "reset_manage_link", "revoke_reader_access"]).optional()
    .describe("Use alone, only when the user asks for exactly this. Hide from gallery and search, same link: `listed:false`, never an action. " +
      "make_private, make_public and rotate_link give a NEW address and the old link stops working: only when the user asks for a private page or a new link; " +
      "make_private and rotate_link also end any link name for good; make_private detaches a custom domain"),
  ...ordinaryFields,
};
type Changes = Pick<Extract<BridgeInputs["publication_settings"], { namespace: string }>, keyof typeof ordinaryFields | "action">;
const SECRET_SETTINGS = ["title", "note", "tags"];
const ROUTES = {
  listed: ["visibility", "listed"],
  badgeHidden: ["badge", "hidden"],
  title: ["title", "title"],
  password: ["password", "password"],
  linkName: ["link-name", "linkName"],
} as const;
// Bridge apply order (app McpPublicationSettingsController.steps): a signed receipt lists `applied` in it.
const SETTINGS_ORDER = ["listed", "badgeHidden", "title", "tags", "password", "extend", "deliveryMode", "state", "linkName", "comments", "lambda"] as const;
type SettingName = typeof SETTINGS_ORDER[number];

export function settingConfirmed(field: string, value: unknown): boolean {
  const data = record(value);
  switch (field) {
    case "listed": return typeof data.listed === "boolean" && typeof data.link === "string" && Boolean(data.link);
    case "badgeHidden": return typeof data.hidden === "boolean";
    case "title": return typeof data.title === "string" && typeof data.custom === "boolean";
    case "password": return typeof data.access === "string" && Boolean(data.access) && typeof data.listed === "boolean";
    case "extend": return typeof data.expiresAt === "string" && Boolean(data.expiresAt);
    case "deliveryMode": return typeof data.link === "string" && Boolean(data.link) && typeof data.deliveryModeMatched === "boolean";
    case "linkName": return typeof data.link === "string" && Boolean(data.link) && "linkName" in data;
    case "tags": return Array.isArray(data.tags) && data.tags.every((tag) => typeof tag === "string");
    case "state": return typeof data.declared === "boolean";
    case "comments": return typeof data.comments === "string" && typeof data.locked === "boolean" && Number.isSafeInteger(data.count);
    case "lambda": return typeof data.enabled === "boolean" && typeof data.accountRead === "boolean" && typeof data.running === "boolean";
    case "make_private":
    case "make_public":
    case "rotate_link":
      return typeof data.kind === "string" && typeof data.namespace === "string" && typeof data.id === "string" &&
        typeof data.link === "string" && Boolean(data.link) && typeof data.domainDetached === "boolean";
    case "revoke_reader_access": return data.revoked === true;
    default: return false;
  }
}

/** Settings another request than view=settings reads back. */
const SETTING_UNKNOWN: Partial<Record<SettingName, string>> = {
  lambda: "BrewPage did not confirm the server code switches. Read them with lambda null before retrying.",
  comments: "BrewPage did not confirm the comment mode. Read it with comments null before retrying.",
  state: "No settings receipt was received. Read the current Page data settings with read_page_data before retrying.",
};

export function settingsConfirmed(value: unknown, fields: readonly string[]): boolean {
  const { applied } = record(value);
  return Array.isArray(applied) && fields.length === applied.length && fields.every((field, index) => {
    const row = record(applied[index]);
    return row.field === field && settingConfirmed(field, row.result);
  });
}

/** At most one line: shared lists guests read although only invited people sign in. */
export function openLists(config: unknown): string[] {
  const { signIn, collections } = record(config);
  const open = record(signIn).who !== "list" ? [] : Object.entries(record(collections)).filter(([, rule]) => {
    const { mode, read = null } = record(rule);
    return mode === "shared" && (read === null || read === "everyone");
  }).map(([name]) => name);
  return open.length ? [`Guests can read every entry of ${open.join(", ")}: "who":"list" limits who signs in, "read" of a list who reads it.`] : [];
}

async function unsignedSetting(context: CompactContext, target: Target, proof: OwnerProof, changes: Changes, name: SettingName) {
  if (name === "state") {
    const kind = target.kind as "html" | "site";
    return context.bridge("merge_page_data", { ...target, kind, state: changes.state! }, { proof });
  }
  const prefix = [SEGMENT[target.kind], target.namespace, target.id];
  const headers = ownerHeaders(proof);
  if (name === "extend") return context.api("POST", context.apiPath(...prefix, "extend"), undefined, headers);
  if (name === "lambda") {
    const path = context.apiPath(target.namespace, target.id, "lambda");
    return changes.lambda === null ? context.api("GET", path, undefined, headers) : context.api("PATCH", path, changes.lambda, headers);
  }
  if (name === "tags") {
    return context.api("POST", context.apiPath("publications", target.kind, target.namespace, target.id, "tags"), { tags: changes.tags }, headers);
  }
  if (name === "comments") {
    const path = context.apiPath("publications", target.kind, target.namespace, target.id, "discussion");
    // A management link never changes the mode (R21): it only reads it.
    return changes.comments === null || "manageKey" in proof ? context.api("GET", path, undefined, headers)
      : context.api("PUT", path, { comments: changes.comments }, headers);
  }
  if (name === "deliveryMode") {
    return context.api("PATCH", context.apiPath(...prefix, "hosting"),
      { deliveryMode: changes.deliveryMode, expectedVersion: changes.expectedVersion }, headers);
  }
  const [suffix, key] = ROUTES[name];
  return context.api("POST", context.apiPath(...prefix, suffix), { [key]: changes[name] }, headers);
}

/** Settings batch or action over the bridge; the reset answers a continuation, checked below. */
async function signedSettings(context: CompactContext, args: BridgeInputs["publication_settings"], fields: readonly string[]) {
  const reset = fields[0] === "reset_manage_link";
  const answer = await sendWrite(() => context.bridge("publication_settings", args), ({ data: sent }) => reset ? Object.hasOwn(record(sent), "pending") : settingsConfirmed(sent, fields));
  if (!answer) return;
  const data = record(answer.data);
  const unconfirmed = record(data.failed).code === "SETTING_OUTCOME_UNKNOWN";
  if (unconfirmed && fields.length === 1) return;
  const progress = ["applied", "failed", "skipped"].filter((key) => data[key] !== undefined);
  if (answer.ok && data.failed == null && reset) {
    const pending = record(data.pending);
    const next = typeof pending.nextUrl === "string" ? context.accountActionUrl(pending.nextUrl) : undefined;
    if (pending.status !== "pending" || !next) {
      return context.text("BrewPage returned an invalid management-link reset continuation. Check the existing publication before requesting another reset.", true);
    }
    return context.text(`Management-link reset is pending. Open ${next} in your BrewPage account to confirm it.`);
  }
  if (answer.ok && data.failed == null) {
    return context.text([JSON.stringify(data), ...openLists(record(record((data.applied as unknown[])[fields.indexOf("state")]).result).config),
      ...(fields.includes("linkName") ? [LINK_NAME_FORWARDS] : [])].join("\n"));
  }
  const failed = record(data.failed);
  const interrupted = Array.isArray(data.applied) && data.applied.length > 0 && failed.code === "invalid_token";
  return context.text([
    unconfirmed ? `WRITE_OUTCOME_UNKNOWN: ${SETTING_UNKNOWN[failed.field as SettingName] ?? SETTINGS_OUTCOME_UNKNOWN}` : apiError(answer),
    ...progress.map((key) => `${unconfirmed && key === "failed" ? "unconfirmed" : key}: ${JSON.stringify(data[key])}`),
    ...(interrupted ? ["Reconnect BrewPage, read the current settings and request only the remaining changes."] : []),
    ...(failed.field === "linkName" ? linkNameHint(failed.code, failed.retryAfterSeconds ?? answer.headers.get("Retry-After"), "account") : []),
    ...(failed.code === "LAMBDA_PROFILE_REQUIRED" ? [LAMBDA_PROFILE_HINT] : []),
  ].join("\n"), true);
}

async function disruptiveSetting(context: CompactContext, target: Target, action: NonNullable<Changes["action"]>, proof?: OwnerProof) {
  const uncertain = () => writeUnknown(context, `BrewPage did not confirm ${action} for ${target.kind} ${target.namespace}/${target.id}. ` +
    "Check the publication with read_publication, or its new address with list_publications, before deciding whether to request this action again.");
  if (!proof) return await signedSettings(context, { ...target, action }, [action]) ?? uncertain();
  const path = context.apiPath(SEGMENT[target.kind], target.namespace, target.id, ...ACTIONS[action]);
  const answer = await sendWrite(() => context.api("POST", path, undefined, ownerHeaders(proof)), (sent) => {
    const { manageUrl } = record(sent.data);
    if (action === "revoke_reader_access") return settingConfirmed(action, sent.data);
    if (action !== "reset_manage_link") return publicationConfirmed(sent);
    if (typeof manageUrl !== "string") return false;
    const link = context.manageTarget(manageUrl);
    return !("refusal" in link) && link.kind === target.kind && link.namespace === target.namespace && link.id === target.id;
  });
  if (!answer) return uncertain();
  if (!answer.ok) return context.text(`${action}: ${apiError(answer)}`, true);
  const result = record(answer.data);
  const lead = action === "make_private" ? "Moved to a private address. The former public address and any link name are gone for good."
    : action === "make_public" ? "Moved to a public address with a random link. The former private address leads here for 30 days. linkName can name it next."
    : action === "rotate_link" ? "Link changed. The former address and any link name are gone for good." : action;
  const handoff = action === "reset_manage_link" ? "Give the user the new manageUrl privately." : "Give the user the new link and, privately, the manageUrl.";
  return context.text([lead, JSON.stringify(result), ...(result.manageUrl ? [handoff] : [])].join("\n"));
}

function registerSettings(context: CompactContext) {
  context.register("publication_settings", {
    title: "Change publication settings",
    description: "Hide from gallery and search, same link: `listed:false`. Also badge, title, tags, password, storage, hosting, link name, comments, " +
      "Page data or server code switches on an owned publication. `make_private`, `make_public` and `rotate_link` give a NEW address and the old link " +
      "stops working: only when the user asks for a private page or a new link; send an action alone, with owner proof (connected owning account, ownerToken or manageUrl). " +
      "A public link is not proof: without one ask the user first, do not call. A secret ({\"kind\":\"secret\",\"id\":<ref>} or its manage link) takes title, note and tags only.",
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    inputSchema: settingsSchema,
    oauthScopes: ["publications:read", "publications:write", "page-data:read", "page-data:write"],
  }, async ({ link, kind, namespace, id, manageUrl, ownerToken, note, ...changes }) => {
    const conflict = linkConflict({ link, kind, namespace, id, manageUrl });
    if (conflict) return context.refuse("change publication settings", conflict);
    const secret = link === undefined ? selectSecret(context, { kind, namespace, id, manageUrl, ownerToken }) : undefined;
    if (secret && "refusal" in secret) return context.refuse("change secret", secret.refusal);
    if (secret) {
      const { title, tags } = changes;
      const other = Object.entries(changes).find(([field, value]) => value !== undefined && !SECRET_SETTINGS.includes(field));
      if (other) return context.refuse("change secret", { why: `\`${other[0]}\` is unavailable for a secret.`, next: "Send title, note or tags with the secret target." });
      if (title === undefined && note === undefined && tags === undefined) {
        return context.refuse("change secret", { why: "No change was supplied.", next: 'Send title, note or tags, for example {"kind":"secret","id":"<ref>","note":""}.' });
      }
      if (title !== undefined && title.trim() === "") return context.refuse("change secret", { why: "A secret's title can't be cleared.", next: "Send a new one-line title." });
      const answer = await sendWrite(() => context.authority === "account" && !secret.headers["X-Manage-Key"]
        ? context.bridge("publication_settings", { kind: "secret", id: secret.ref, title, note, tags })
        : context.api("PATCH", context.apiPath("secrets", "owner", secret.ref), { title, note, tags }, secret.headers), ({ data }) => record(data).ref === secret.ref);
      return secretItemAnswer(context, "change secret", answer);
    }
    if (note !== undefined || kind === "secret") return context.refuse("change publication settings", { why: "`note` is only for a secret.", next: "Use title or tags on a publication." });
    const operation = "change publication settings";
    const steps = SETTINGS_ORDER.filter((key) => changes[key] !== undefined);
    const { action, expectedVersion } = changes;
    const refuse = (why: string, next: string) => context.refuse(operation, { why, next });
    if (action && (steps.length || expectedVersion !== undefined)) {
      return refuse("A disruptive action was combined with another change.", 'Send only one action, for example {"action":"rotate_link"}, with the target and proof.');
    }
    if (expectedVersion !== undefined && changes.deliveryMode === undefined) {
      return refuse("expectedVersion requires deliveryMode.", 'Send both, for example {"deliveryMode":"subdomain","expectedVersion":2}.');
    }
    if (!action && !steps.length) return refuse("No change was supplied.", 'Send a change such as {"listed":false} with the target and proof.');
    const address = link !== undefined ? await linkedOwnerAddress(context, { link, kind, ownerToken }, PUBLICATION_KINDS)
      : resolveOwnerAddress(context, { kind, namespace, id, manageUrl, ownerToken }, PUBLICATION_KINDS, true);
    if ("miss" in address) return readMiss(context, operation);
    if ("refusal" in address) return context.refuse(operation, address.refusal);
    const { target, proof } = address;
    const page = target.kind === "html" || target.kind === "site";
    if (!page && (changes.title !== undefined || changes.state !== undefined || changes.lambda !== undefined)) {
      return refuse("title, state and lambda are available on HTML pages and sites.", "Use an HTML or site target for those fields. Unsure? get_guide topic=page-data or topic=lambda.");
    }
    if (changes.lambda && changes.lambda.enabled === undefined && changes.lambda.accountRead === undefined) {
      return refuse("lambda names no switch.", 'Send {"lambda":{"enabled":false}} and/or accountRead, or {"lambda":null} to report them. Unsure? get_guide topic=lambda.');
    }
    if (!page && target.kind !== "file" && changes.password !== undefined) {
      return refuse("password is available on HTML pages, sites and files.", "Use an HTML, site or file target for a password change.");
    }
    if (action === "make_private" && target.namespace !== "public") {
      return refuse("make_private moves a public publication to a private address.", 'Supply a public target with namespace "public".');
    }
    if (action === "make_public" && target.namespace === "public") {
      return refuse("make_public moves a private publication to a public address.", "Supply a private target, outside namespace public.");
    }
    if (changes.linkName !== undefined && (!LINK_NAME_KINDS.includes(target.kind) || target.namespace !== "public")) {
      return refuse("linkName is available on public pages, sites and files.", "Use a public html, site or file target, or make it public first with make_public.");
    }
    if (changes.comments !== undefined && !COMMENT_KINDS.includes(target.kind)) {
      return refuse("comments are available on pages, sites, files and JSON.", "Use an html, site, file or json target.");
    }
    if (action === "reset_manage_link" && proof && "manageKey" in proof) {
      return refuse("A management link cannot reset itself.", "Use the publication's owner token or the owning account.");
    }
    if (action) return disruptiveSetting(context, target, action, proof);
    if (!proof) return await signedSettings(context, { ...target, ...changes }, steps) ?? writeUnknown(context, SETTINGS_OUTCOME_UNKNOWN);
    const applied: string[] = [];
    for (const [index, step] of steps.entries()) {
      const failed = (message: string, label = "Failed") => context.text([
        `Applied: ${applied.join(", ") || "none"}`, `${label}: ${step} · ${message}`,
        `Skipped: ${steps.slice(index + 1).join(", ") || "none"}`,
      ].join("\n"), true);
      const answer = await sendWrite(() => unsignedSetting(context, target, proof, changes, step), ({ data }) => settingConfirmed(step, data));
      if (!answer) return failed(`WRITE_OUTCOME_UNKNOWN: ${SETTING_UNKNOWN[step] ?? SETTINGS_OUTCOME_UNKNOWN}`, "Unconfirmed");
      if (!answer.ok) {
        const hint = step === "linkName" ? linkNameHint(record(answer.data).code, answer.headers.get("Retry-After"),
          "manageKey" in proof ? "manageKey" : "ownerToken", context.ownerToken(ownerToken).fromEnv) : [];
        return failed([apiError(answer), ...hint, ...(record(answer.data).code === "LAMBDA_PROFILE_REQUIRED" ? [LAMBDA_PROFILE_HINT] : [])].join("\n"));
      }
      if (step === "lambda") {
        const data = record(answer.data);
        applied.push(`lambda: ${JSON.stringify(Object.fromEntries(LAMBDA_SWITCHES.filter((field) => field in data).map((field) => [field, data[field]])))}`);
        continue;
      }
      if (step === "comments") {
        const { comments, locked, count, notes, notices } = record(answer.data);
        const codes = Array.isArray(notices) ? notices.map((notice) => record(notice).code) : [];
        // A management link only read the mode: a different ask is unwritten; `notes` exists only inside a profile.
        const notSent = "manageKey" in proof && changes.comments !== null && comments !== changes.comments;
        const inProfile = codes.includes(COMMENTS_ACCOUNT) || (notSent && typeof notes === "number");
        const unwritten = inProfile || codes.includes(COMMENTS_FIXED) || notSent;
        applied.push(`comments: ${JSON.stringify({ comments, locked, count, ...(codes.length ? { notices } : {}) })}`,
          ...(unwritten ? [commentsNotChanged(context, target, inProfile, "manageKey" in proof ? "manageKey" : "ownerToken",
            context.ownerToken(ownerToken).fromEnv)] : []));
        continue;
      }
      if (step === "state" && steps.length === 1) {
        const mergedState = record(answer.data);
        return { ...context.text([`state: ${JSON.stringify(mergedState)}`, ...openLists(mergedState.config)].join("\n")), structuredContent: { mergedState } };
      }
      applied.push(`${step}: ${JSON.stringify(answer.data)}`, ...(step === "state" ? openLists(record(answer.data).config) : []));
    }
    return context.text([...applied, ...(steps.includes("linkName") ? [LINK_NAME_FORWARDS] : [])].join("\n"));
  });
}

/** Receipt of a domain add, attach ([target] = the page it must show; BrewPage corrects its type) or check. */
export function domainConfirmed({ data }: ApiAnswer, target?: { namespace: string; id: string }): boolean {
  const { hostname, status, records, attachedTo } = record(data);
  const { type, namespace, id } = record(attachedTo);
  return typeof hostname === "string" && Boolean(hostname) && typeof status === "string" && Boolean(status) && Array.isArray(records) &&
    (!target || (type === "html" || type === "site") && namespace === target.namespace && id === target.id);
}

export const DOMAIN_MOVE_ARGUMENT = "true only after the user agreed to take the hostname from the publication it shows now";
/** 409 DOMAIN_ATTACHED as a question to the owner; the title is author text; [created] = after a create, whose repeat would publish again. */
export function domainMoveQuestion(title: unknown, created?: "compact" | "legacy"): string {
  const from = typeof title === "string" && title ? JSON.stringify(title) : "the publication it shows now";
  if (created === "compact") return `The hostname stays where it is. Ask the user whether to move it here from ${from}; only after a yes use domains(action=attach) on this publication with move:true.`;
  if (created === "legacy") return `The hostname stays where it is. Ask the user whether to move it here from ${from}; only after a yes call set_domain for this publication with move:true.`;
  return `Nothing was changed. Ask the user whether to move the hostname here from ${from}; only after a yes repeat the call with move:true.`;
}
export const ACCEPT_IN_USE_ARGUMENT = "true only after the user, told what stops working there, agreed to use a hostname that is already in use; the answer then holds its DNS records";
export const DOMAIN_IN_USE_STEP = "A hostname already in use: offer another one first; its records come only after the user accepts what stops working there, with";

/** All a hostname in use says of itself before the user accepts: no hint, next step, record or provider. */
const HELD_FIELDS = ["hostname", "displayHostname", "status", "problem", "serving", "suspended", "url", "attachedTo", "deliveryModeChanged", "detached", "graceEndsAt"];
/** One domain as shown: a hostname in use leads with its warning and keeps its records back until the user [accepted]. */
export function domainShown(item: Record<string, unknown>, accepted: boolean, again: (target: Record<string, unknown>) => string): { item: Record<string, unknown>; lead: string[] } {
  const hint = record(item.hint);
  const way = hint.way ? record(hint.way) : undefined;
  if (!way && hint.action !== "change") return { item, lead: [] };
  const { records, hostname } = item;
  const { type, namespace, id } = record(item.attachedTo);
  const { hostname: other } = record(hint.alternative);
  const named = Array.isArray(records) && Array.isArray(hint.records) ? records.filter((row) => (hint.records as unknown[]).includes(record(row).type)) : [];
  // The server's sentences can hold record values and DNS steps: before consent the risk is said here.
  const said = way && !accepted ? `Connecting this address to BrewPage could take the current site offline.${hint.mail === true ? ` It could also stop email from reaching ${hostname}.` : ""}`
    : [hint.text, way?.text].filter((text) => typeof text === "string" && text).join(" ");
  const lead = [
    `For the user, about ${hostname}: ${said}`,
    `${typeof other === "string" ? `Another hostname, an unchecked example: ${other}. ` : ""}Offer another hostname first.`,
    !way ? "This hostname has no DNS records to add."
      : accepted ? "The user accepted this: its DNS records are in this answer."
      : `Its DNS records are held back: once the user accepts that, ${again(typeof id === "string" ? { type, namespace, id, hostname } : { hostname })} returns them.`,
  ];
  return { item: way && accepted ? { ...item, records: named } : Object.fromEntries(HELD_FIELDS.filter((field) => field in item).map((field) => [field, item[field]])), lead };
}

const domainAgain = ({ type, ...target }: Record<string, unknown>) => `domains ${JSON.stringify({ action: "get", ...(type ? { kind: type } : {}), ...target, acceptInUse: true })}`;
const DOMAIN_UNCONFIRMED = (action: string) => `BrewPage did not confirm the domain change. Read the current domain status with domains(action=get) before deciding whether to request ${action} again.`;

/** The one attach of these tools: a hostname of another publication stays there unless [move]. */
function attachDomain(context: CompactContext, target: { kind: "html" | "site"; namespace: string; id: string }, asked: string, move: boolean, ownerToken?: string) {
  const hostname = asked.trim();
  const path = context.apiPath("publications", target.kind, target.namespace, target.id, "domain");
  return sendWrite(() => ownerToken === undefined ? context.bridge("domains", { action: "attach", ...target, hostname, move })
    : context.api("PUT", path, { hostname, move }, ownerHeaders({ ownerToken })),
  (sent) => domainConfirmed(sent, target));
}

/** The create's receipt after an attach that moved the page to its own subdomain: the new link, without the delivery facts of before. */
const BEFORE_MOVE = ["deliveryMode", "requestedDeliveryMode", "effectiveDeliveryMode", "deliveryModeMatched", "deliveryModeReason", "deliveryNotice", "hostingVersion", "modeLocked"];
export function afterMove(data: Record<string, unknown>, attached: Record<string, unknown>): Record<string, unknown> {
  if (attached.deliveryModeChanged !== true) return data;
  const { link } = record(attached.attachedTo);
  return { ...Object.fromEntries(Object.entries(data).filter(([field]) => !BEFORE_MOVE.includes(field))), ...(typeof link === "string" ? { link } : {}) };
}

/** The `domain` of a create, attached after it: the receipt in [data] stands whatever the attach answers. */
export async function attachCreated(context: CompactContext, kind: "html" | "site", data: Record<string, unknown>, hostname: string,
  sentToken?: string): Promise<{ data: Record<string, unknown>; lines: string[] }> {
  const missed = (why?: string) => ({ data, lines: ["Custom domain not attached. The publication is available at its BrewPage link.",
    ...(why ? [`Notice (domain-not-attached): ${why}`] : [])] });
  const token = context.authority === "account" ? undefined : sentToken ?? data.ownerToken;
  if (data.isOwner === false || record(record(data.result).extras).isOwner === false || context.authority !== "account" && typeof token !== "string") return missed();
  const answer = await attachDomain(context, { kind, namespace: String(data.namespace), id: String(data.id) }, hostname, false, token as string | undefined);
  if (!answer) return { data, lines: [`Notice (domain-not-confirmed): WRITE_OUTCOME_UNKNOWN: ${DOMAIN_UNCONFIRMED("attach")}`] };
  const said = record(answer.data);
  if (said.code === "DOMAIN_ATTACHED") return missed(domainMoveQuestion(said.attachedTitle, "compact"));
  if (!answer.ok) return missed(`${inFields(noticeInTools(apiError(answer), "compact"))} · domains(action=attach) connects it later, without publishing again.`);
  const { item, lead } = domainShown(said, false, domainAgain);
  return { data: { ...afterMove(data, said), customDomain: item }, lines: lead };
}

const domainSchema = {
  action: z.enum(["list", "get", "add", "attach", "check", "detach", "remove"]).default("list"),
  link: ownerAddress.link,
  kind: z.enum(PAGE_KINDS).optional(),
  namespace: ownerAddress.namespace,
  id: ownerAddress.id,
  hostname: z.string().min(1).max(254).regex(/^[^\s:/?#@\\]+$/u).optional()
    .describe("Bare hostname, e.g. schedule.example.org. Required to add, attach or detach"),
  move: z.boolean().optional().describe(`attach: ${DOMAIN_MOVE_ARGUMENT}`),
  acceptInUse: z.boolean().optional().describe(`get: ${ACCEPT_IN_USE_ARGUMENT}`),
  ownerToken: ownerAddress.ownerToken,
  manageUrl: ownerAddress.manageUrl,
};

/** A management link, as `manageUrl` or `link`: domains needs a profile, so neither field helps. */
const MANAGE_LINK_NO_PROFILE: Refusal = { why: "A management link does not identify the profile that holds the hostname.",
  next: "Connect the owning account or supply an ownerToken held by its profile." };

function registerDomains(context: CompactContext) {
  context.register("domains", {
    title: "Manage custom domains",
    description: "List, add, attach, check, detach or remove custom domains. Attach requires a hostname and an HTML page or site target. " +
      "Give the user hint.text and only the records hint.records names, then check once and read status with get. " +
      `${DOMAIN_IN_USE_STEP} get and acceptInUse:true. ` +
      "Detach keeps the hostname registered. Steps: get_guide topic=custom-domain.",
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    inputSchema: domainSchema,
    hidden: ["manageUrl"],
    oauthScopes: ["domains:read", "domains:write"],
  }, async ({ action, link, kind, namespace, id, hostname, move, acceptInUse, ownerToken, manageUrl }) => {
    if (manageUrl !== undefined) return context.refuse(`${action} custom domain`, MANAGE_LINK_NO_PROFILE);
    const conflict = linkConflict({ link, kind, namespace, id });
    if (conflict) return context.refuse(`${action} custom domain`, conflict);
    const fields = link === undefined ? [kind, namespace, id].filter((value) => value !== undefined).length : 0;
    const invalidTarget = fields > 0 && fields !== 3;
    const refuse = (next: string) => context.refuse(`${action} custom domain`, { why: "The address does not match the action.", next });
    if (action === "add" && (link !== undefined || fields > 0)) return refuse('To connect this page use action "attach" with the same hostname and page.');
    if (link !== undefined && !["attach", "get", "check", "remove"].includes(action)) {
      return refuse(`Use {"action":"${action}","hostname":"schedule.example.org"} without link.`);
    }
    let target = kind && namespace && id ? { kind, namespace, id } : undefined;
    if (link !== undefined) {
      if (action === "attach" && !hostname || action !== "attach" && hostname) {
        return refuse(action === "attach" ? 'Use {"action":"attach","hostname":"schedule.example.org","link":"<the page link>"}.'
          : `Use {"action":"${action}","link":"<the page link>"} or the hostname alone.`);
      }
      const linked = await linkedOwnerAddress(context, { link, kind, ownerToken }, PAGE_KINDS, {
        why: "A profile credential is required.", next: "Connect the owning account or send its ownerToken. A link by itself never grants management.",
        reason: "owner_proof", code: "domain_proof_needed" });
      if ("miss" in linked) return readMiss(context, `${action} custom domain`);
      if ("refusal" in linked) return context.refuse(`${action} custom domain`, linked.refusal === LINK_IS_MANAGE ? MANAGE_LINK_NO_PROFILE : linked.refusal);
      target = { ...linked.target, kind: linked.target.kind as typeof PAGE_KINDS[number] };
    }
    if (invalidTarget) return refuse('Supply all of kind, namespace and id, for example {"kind":"site","namespace":"public","id":"DEMO123458"}.');
    if (action === "list" && (target || hostname)) return refuse('Use {"action":"list"} for all domains or action "get" for a specific one.');
    if ((action === "add" || action === "detach") && (!hostname || target)) {
      return refuse(`Use {"action":"${action}","hostname":"schedule.example.org"}.`);
    }
    if (action === "attach" && (!hostname || !target)) {
      return refuse('Use {"action":"attach","hostname":"schedule.example.org","kind":"site","namespace":"public","id":"DEMO123458"}.');
    }
    // With acceptInUse both may come: the target is read, and the user's yes counts only for that hostname.
    if ((action === "get" || action === "check" || action === "remove") && Boolean(hostname) === Boolean(target) && !(action === "get" && acceptInUse && target)) {
      return refuse(`Use {"action":"${action}","hostname":"schedule.example.org"} or supply the full publication target alone.`);
    }

    const result = (answer: ApiAnswer) => {
      if (!answer.ok) {
        if (record(answer.data).code === "DOMAIN_ATTACHED") {
          return context.text(`attach custom domain: HTTP 409 · DOMAIN_ATTACHED\nNext: ${domainMoveQuestion(record(answer.data).attachedTitle)}`, true);
        }
        const next = answer.status === 429 && action === "check" ? "\nRead the status with domains(action=get) after Retry-After." : "";
        return context.text(`${action} custom domain: ${apiError(answer).replace(OWNER_KEY_HELP, MANAGE_LINK_NO_PROFILE.next)}${next}`, true);
      }
      if (answer.status !== 204) {
        const data = record(answer.data);
        const shown = (item: unknown) => domainShown(record(item), action === "get" && acceptInUse === true && (!target || !hostname || record(item).hostname === hostname), domainAgain);
        const all = Array.isArray(data.items) ? data.items.map(shown) : undefined;
        const one = shown(data);
        return context.text([...(all ? all.flatMap(({ lead }) => lead) : one.lead), JSON.stringify(all ? { ...data, items: all.map(({ item }) => item) } : one.item)].join("\n"));
      }
      return context.text(action === "detach"
        ? `Detached ${hostname}; it remains registered in the profile.`
        : `Removed the custom domain${hostname ? ` ${hostname}` : " on this publication"}. The BrewPage link stays available.`);
    };
    const settled = (answer: ApiAnswer | undefined) => answer ? result(answer) : writeUnknown(context, DOMAIN_UNCONFIRMED(action));
    const run = async (send: () => Promise<ApiAnswer>) => settled(action === "list" || action === "get" ? await send()
      : await sendWrite(send, action === "detach" || action === "remove" ? noContent : domainConfirmed));
    if (ownerToken === undefined && context.authority === "account") {
      return action === "attach" ? settled(await attachDomain(context, target!, hostname!, move === true)) : run(() => context.bridge("domains", { action, ...target, hostname: target ? undefined : hostname }));
    }
    const { token } = context.ownerToken(ownerToken);
    if (!token) return context.refuse(`${action} custom domain`, {
      why: "A profile credential is required.",
      next: "Connect the owning account or send its ownerToken. Hostname-level actions require an admin profile token.",
      reason: "owner_proof", code: "domain_proof_needed",
    });
    const headers = ownerHeaders({ ownerToken: token });
    const path = target ? context.apiPath("publications", target.kind, target.namespace, target.id, "domain")
      : hostname ? context.apiPath("domains", hostname) : context.apiPath("domains");
    switch (action) {
      case "add": return run(() => context.api("POST", context.apiPath("domains"), { hostname }, headers));
      case "attach": return settled(await attachDomain(context, target!, hostname!, move === true, token));
      case "check": return run(() => context.api("POST", `${path}/check`, undefined, headers));
      case "detach": return run(() => context.api("DELETE", `${path}/attachment`, undefined, headers));
      case "remove": return run(() => context.api("DELETE", path, undefined, headers));
      default: return run(() => context.api("GET", path, undefined, headers));
    }
  });
}

export function registerSettingsDomains(context: CompactContext): void {
  registerSettings(context);
  registerDomains(context);
}
