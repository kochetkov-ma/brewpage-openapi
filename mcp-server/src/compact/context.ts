import type { ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { LinkStart, LinkState } from "../standalone-link.js";

export const LEGACY_TOOL_NAMES = [
  "publish_html", "publish_file", "delete_resource", "get_page", "get_stats", "update_html", "publish_json",
  "update_json", "publish_kv", "set_kv", "get_limits", "search_gallery", "set_publication", "make_private",
  "bind_token", "mint_token", "set_domain", "list_domains", "check_domain", "remove_domain", "get_page_data",
  "set_page_data", "configure_page_data", "delete_page_data", "get_guide",
] as const;
export type LegacyToolName = typeof LEGACY_TOOL_NAMES[number];

export const COMPACT_TOOL_NAMES = [
  "publish", "list_publications", "read_publication", "update_publication", "publication_settings",
  "delete_publication", "read_page_data", "write_page_data", "delete_page_data", "domains", "account",
  "notifications", "get_guide",
] as const;
export type CompactToolName = typeof COMPACT_TOOL_NAMES[number];

export type PublicationKind = "html" | "site" | "file" | "json" | "kv";
export interface Target {
  kind: PublicationKind;
  namespace: string;
  id: string;
}
export type StateConfig = Record<string, unknown> | null;
export type ToolShape = Record<string, z.ZodType>;
export interface ToolSpec<Shape extends ToolShape> {
  title: string;
  annotations: ToolAnnotations;
  description: string;
  inputSchema: Shape;
  hidden?: ReadonlyArray<keyof Shape & string>;
  /** Reads guessed field names before validation; undocumented, each one answered by a notice. */
  tolerate?: (args: Record<string, unknown>) => { args: Record<string, unknown>; notices: string[] };
  /** Fields an unknown-field refusal lists for these arguments; default every listed field. */
  fieldsFor?: (args: Record<string, unknown>) => { of: string; fields: readonly string[] } | undefined;
  oauthScopes?: readonly Scope[];
}
export interface ToolAnswer {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
  structuredContent?: Record<string, unknown>;
}
/** Closed class of a failed tool call; the only thing a failure reports outside its answer. */
export type FailureReason = "input" | "source" | "api_auth" | "api_not_found" | "api_4xx" | "api_429" | "api_5xx" | "other"
  | "owner_proof" | "sign_in" | "token" | "scope" | "unknown_tool";
/** `reason`: failure class, default input; `code`: snake_case name of the refusal, for logs only. */
export interface Refusal { why: string; next: string; reason?: FailureReason; code?: string }
/** Log facts of a failed call: names the tool declares and refusal codes, never a value or an undeclared name. */
export interface FailureDetail { args?: string; argsOther?: number; bad?: string; refusal?: string }
export interface ApiAnswer { ok: boolean; status: number; data: unknown; headers: Headers }
export type OwnerProof = { ownerToken: string } | { manageKey: string };

/** Batch progress of the account bridge: its own report of what was done, failed and skipped. */
const reportsProgress = (data: unknown) => typeof (data as { failed?: unknown } | null)?.failed === "object" && (data as { failed?: unknown }).failed !== null;

/** 503 codes this server answers itself, before any request (`auth.ts`, `tools.ts`). */
const NOT_SENT: readonly unknown[] = ["bridge_unavailable", "merge_unavailable"];

/** BrewPage's own 503, before any effect: app `ErrorResponse`, always with `timestamp`; a gateway's may hide a finished write. */
const ownRefusal = ({ status, data }: ApiAnswer) => {
  const { status: stated, error, message, timestamp, code } = (data ?? {}) as Record<string, unknown>;
  return status === 503 && (NOT_SENT.includes(code) || (stated === 503 && [error, message, timestamp].every((field) => typeof field === "string")));
};

/** The one door of every mutation: undefined = lost, cut, 5xx or without its receipt, so the write may have happened. */
export async function sendWrite(send: () => Promise<ApiAnswer>, confirmed: (answer: ApiAnswer) => boolean): Promise<ApiAnswer | undefined> {
  try {
    const answer = await send();
    if (reportsProgress(answer.data)) return answer;
    return (answer.ok ? confirmed(answer) : answer.status < 500 || ownRefusal(answer)) ? answer : undefined;
  } catch (error) {
    if (isClientAbort(error)) throw error;
    return undefined;
  }
}

/** Receipt of a create, update or address change: the publication's address. */
export function publicationConfirmed({ data }: ApiAnswer): boolean {
  const { namespace, id, link, url } = (data ?? {}) as Record<string, unknown>;
  return [namespace, id, link ?? url].every((value) => typeof value === "string" && value !== "");
}

/** Receipt of a delete, detach or removal. */
export const noContent = ({ status }: ApiAnswer): boolean => status === 204;

export const writeUnknown = (context: Pick<CompactContext, "text">, reconcile: string): ToolAnswer => context.text(`WRITE_OUTCOME_UNKNOWN: ${reconcile}`, true);

export function isTimeout(error: unknown): boolean {
  const { name, cause } = (error ?? {}) as { name?: unknown; cause?: { name?: unknown } | null };
  return name === "TimeoutError" || (name === "AbortError" && cause?.name === "TimeoutError");
}

/** Source download over this call's cap. */
export class SourceTooLarge extends Error {
  constructor(readonly maxMib: number) {
    super(`The file is over ${maxMib} MiB, the limit for this call.`);
  }
}

/** Source download over its total time, or `idle`: no byte for that long. */
export class SourceTooSlow extends Error {
  constructor(seconds: number, idle = false) {
    super(`The source was too slow: ${idle ? "it sent nothing for" : "the file did not arrive within"} ${seconds} seconds.`);
  }
}

/** The source answered with this HTTP status instead of the file. */
export class SourceStatus extends Error {
  constructor(readonly status: number, detail = "") {
    super(`Failed to fetch file from URL: ${status}${detail}`);
  }
}

/** A size or time refusal in plain words; a self-hosted copy has no account connection to offer. */
export function sourceRefusal(error: SourceTooLarge | SourceTooSlow, selfHosted: boolean): Refusal {
  if (error instanceof SourceTooSlow) return { why: error.message, next: "A faster public link or a smaller file can work; the same link can also work later.",
    code: "source_too_slow" };
  const { message, maxMib } = error;
  const video = maxMib < 50 && !selfHosted ? "With a connected BrewPage account and no ownerToken, one video can be up to 50 MiB" : `One video can be up to ${maxMib} MiB`;
  return { why: message, next: `${video}; any other file up to 5 MiB.`, code: "source_too_large" };
}

export function isClientAbort(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError" && !isTimeout(error);
}

export type Scope = "publications:read" | "publications:write" | "page-data:read" | "page-data:write"
  | "domains:read" | "domains:write" | "account:read" | "account:write";

interface CreateOptions {
  password?: string;
  ttlDays?: string | number;
  tags?: string[];
  deliveryMode?: "path" | "subdomain";
  state?: StateConfig;
  linkName?: string;
  /** Text of lambda.js (html and site); null removes the server code on update. */
  lambda?: string | null;
}
/** Owner switches of server code (REST `PATCH /api/{ns}/{id}/lambda`); null on the bridge reports them. */
export interface LambdaSwitches { enabled?: boolean; accountRead?: boolean }
/** Update holding only server code (and optionally Page data settings): the page or site content stays. */
interface CodeOnlyUpdate { kind: "html" | "site"; namespace: string; id: string; lambda: string | null; state?: StateConfig }
/** `encoding` marks bytes; a text file goes without it. */
export interface BridgeSiteFile { path: string; content: string; encoding?: "base64" }
type Artifact =
  | { kind: "html"; content: string; format?: string; template?: string; filename?: string; showTopBar?: boolean; verbatim?: boolean }
  | { kind: "site"; files: BridgeSiteFile[]; entry?: string }
  | { kind: "json"; json: unknown }
  | { kind: "kv"; key: string; value: string };
interface PublicationChanges {
  action?: "make_private" | "make_public" | "rotate_link" | "reset_manage_link" | "revoke_reader_access";
  listed?: boolean;
  badgeHidden?: boolean;
  title?: string;
  password?: string | null;
  extend?: boolean;
  deliveryMode?: "path" | "subdomain";
  expectedVersion?: number;
  linkName?: string | null;
  tags?: string[];
  state?: StateConfig;
  comments?: CommentMode | null;
  lambda?: LambdaSwitches | null;
}
/** Who may comment (app `CommentOwnerService.parseMode`); null on the bridge reports the mode. */
export type CommentMode = "off" | "signed_in" | "everyone";
interface PageAddress { kind?: "html" | "site"; namespace: string; id: string }
/** A person of a page with visitor sign-in: by email (REST `POST _users`) or by id (REST `PATCH _users/{id}`). */
export interface PageUserChange { email?: string; id?: string; grants?: { role?: string | null }; blocked?: boolean }
/** A secret on the bridge: kind secret, id = its 10-character ref, no namespace (app McpSecretOwnerAdapter.ref). */
export interface SecretTarget { kind: "secret"; id: string }
interface SecretPublish {
  kind: "secret"; secretKind: "text" | "file"; ciphertext: string; iv: string; keyCheck: string; title?: string; note?: string; tags?: string[];
  ttl?: string; maxViews?: number;
}

/** Pages the account signed in to as a visitor; sharing can only be stopped here, never turned on. */
export interface PageSignInRequest { action: "page_sign_ins" | "update_page_sign_in" | "disconnect_page_sign_in"; cursor?: string; signInId?: string;
  nickname?: string; stopSharing?: Array<"email" | "name">; all?: true }

export interface BridgeInputs {
  publish: (Artifact & CreateOptions & { namespace?: string }) | SecretPublish;
  publish_file: CreateOptions & { kind: "file"; namespace?: string; filename?: string };
  list_publications: { kind?: PublicationKind | "secret"; scope?: "mine"; status?: string; tag?: string; q?: string; expiring?: boolean; cursor?: string;
    limit?: number; ended?: boolean };
  read_publication: (Target & { view?: "content" | "source" | "settings" | "stats" | "lambda"; key?: string; path?: string; offset?: number; range?: number; tz?: string;
    password?: string }) | SecretTarget;
  update_publication: (Artifact & CreateOptions & { namespace: string; id: string }) | CodeOnlyUpdate;
  update_file: Target & { kind: "file"; filename?: string };
  publication_settings: (Target & Omit<PublicationChanges, "badgeHidden" | "title"> & { badgeHidden?: boolean | null; title?: string | null })
    | (SecretTarget & { title?: string; note?: string; tags?: string[] });
  delete_publication: (Target & { key?: string }) | SecretTarget;
  read_page_data: PageAddress & { collection?: string; order?: string; limit?: number; cursor?: string; countBy?: string; include?: "docs" | "files"; format?: "csv"; fileId?: string;
    users?: true; q?: string; role?: string };
  write_page_data: PageAddress & ({ collection: string; docs: Array<{ key: string; value: unknown; version?: number }> } | { users: PageUserChange[] });
  delete_page_data: PageAddress & ({ collection: string; docIds?: string[]; fileIds?: string[]; after?: string; before?: string; all?: boolean } | { userId: string });
  merge_page_data: PageAddress & { state: StateConfig };
  search_gallery: { page?: number; size?: number; sort?: "date" | "views"; q?: string };
  limits: Record<string, never>;
  domains: Partial<Target> & { action?: "list" | "get" | "add" | "attach" | "check" | "detach" | "remove"; hostname?: string; move?: boolean };
  account: (Partial<Target> & { action?: "status" | "tokens" | "bind_token" | "mint_token" | "rename_token" | "revoke_token" | "revoke_others" | "claim" | "unclaim";
    tokenId?: string; label?: string; scope?: "publish" | "admin"; expiresIn?: "30d" | "90d" | "1y" | "never"; keep?: string[] }) | PageSignInRequest;
  notifications: Partial<Target> & { action?: "list" | "unread_count" | "mark_read" | "get_settings" | "set_settings" | "get_page_switch" | "set_page_switch";
    section?: "notices" | "activity"; unread?: boolean; limit?: number; cursor?: string; ids?: number[]; all?: boolean; entries?: boolean | null;
    settings?: { enabled?: boolean; channel?: "site" | "site_email"; groups?: Partial<Record<"pages" | "entries" | "comments", boolean>> } };
}
export type BridgeOperation = keyof BridgeInputs;
export type BridgeOptions<Operation> = Operation extends "publish_file" | "update_file" ? { file: Blob }
  : Operation extends "merge_page_data" ? { proof?: OwnerProof } : never;

/** Self-hosted (standalone HTTP) sign-in: one stored or deployment-pinned profile token per server. */
export interface SelfHostedAccount {
  /** BREWPAGE_HTTP_AUTH_TOKEN is set; only then may a token be stored. */
  gated: boolean;
  source?: "deployment" | "stored";
  save(token: string): Promise<void>;
  clear(): Promise<boolean>;
  /** Sign-in by link: starts one, or waits on the pending one; the poller stores the token. */
  startLink(): Promise<LinkStart>;
  linkStatus(): LinkState;
  cancelLink(): void;
}

export interface CompactContext {
  register<Shape extends ToolShape>(name: CompactToolName, spec: ToolSpec<Shape>,
    handler: (args: z.infer<z.ZodObject<Shape>>, cachedCall: boolean) => ToolAnswer | Promise<ToolAnswer>): void;
  legacy(name: LegacyToolName, args: Readonly<Record<string, unknown>>): Promise<ToolAnswer>;
  publicOrigin: string;
  accountOrigin: string;
  accountActionUrl(input: string): string | undefined;
  resolveNamespace(namespace?: string): string | undefined;
  siteForm(files: Array<{ path: string; content: string | Uint8Array<ArrayBuffer> }>, stateText?: string, lambdaText?: string): FormData;
  readPart(value: string, offset?: number): { header: string[]; part: string } | { refusal: Refusal };
  api(method: string, path: string, body?: unknown, headers?: Record<string, string>, responseType?: "json" | "text"): Promise<ApiAnswer>;
  raw(path: string, options: RequestInit): Promise<Response>;
  apiPath(...segments: string[]): string;
  withQuery(path: string, params: Array<[string, string | number | undefined]>): string;
  text(message: string, isError?: boolean): ToolAnswer;
  refuse(operation: string, refusal: Refusal): ToolAnswer;
  /** Reports a failure class for an answer built with `text`. */
  report(reason: FailureReason, detail?: FailureDetail): void;
  ownerToken(explicit?: string): { token?: string; fromEnv: boolean };
  manageTarget(link: string): (Target & { key: string }) | { refusal: Refusal };
  fetchSource(url: string): Promise<Blob>;
  authority: "unsigned" | "account";
  transport: "stdio" | "remote";
  selfHosted?: SelfHostedAccount;
  bridge<Operation extends BridgeOperation>(operation: Operation, args: BridgeInputs[Operation],
    options?: BridgeOptions<Operation>): Promise<ApiAnswer>;
}
