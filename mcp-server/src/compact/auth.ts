import { COMPACT_TOOL_NAMES, isClientAbort, type ApiAnswer, type BridgeInputs, type BridgeOperation, type BridgeOptions, type Scope } from "./context.js";
import { legacyAccountScopes } from "./legacy-account.js";
import { DEFAULT_ACCOUNT_ORIGIN, fromAccountLink } from "./account-url.js";
import { deadlines } from "../deadlines.js";
import { jsonBody } from "../json-body.js";

export const MCP_PATH = "/mcp";
/** Same server and tools, 401 until sign-in: some hosts start OAuth only on that answer to the connect. */
export const SIGN_IN_PATH = "/mcp/account";
const resourceMetadata = (origin: string, address: string): string => new URL(`/.well-known/oauth-protected-resource${address}`, origin).href;
const BRIDGE_PATH = "/internal/mcp/v1";
const SCOPES: readonly Scope[] = [
  "publications:read", "publications:write", "page-data:read", "page-data:write",
  "domains:read", "domains:write", "account:read", "account:write",
];
const KNOWN_SCOPES = new Set<string>(SCOPES);
/** One consent covers publish, Page data, domains and status; only account:write is step-up. App `McpScope.DEFAULT_BUNDLE` pins the same values. */
export const DEFAULT_SCOPE_BUNDLE: readonly Scope[] = ["publications:read", "publications:write", "page-data:read", "page-data:write",
  "domains:read", "domains:write", "account:read"];
const scopeUnion = (...sets: ReadonlyArray<readonly Scope[]>): Scope[] => SCOPES.filter((scope) => sets.some((set) => set.includes(scope)));
const OPERATIONS = new Set<string>([...COMPACT_TOOL_NAMES.filter((name) => name !== "get_guide"),
  "publish_file", "update_file", "merge_page_data", "search_gallery", "limits"]);

export type Bridge = <Operation extends BridgeOperation>(operation: Operation, args: BridgeInputs[Operation],
  options?: BridgeOptions<Operation>, signal?: AbortSignal) => Promise<ApiAnswer>;

export interface AuthChallenge {
  status: 401 | 403;
  error: "invalid_token" | "insufficient_scope";
  description: string;
  scopes: readonly Scope[];
}

export const connectionRequired = (needed: readonly Scope[]): AuthChallenge => ({
  status: 401, error: "invalid_token", description: "Connect your BrewPage account in this client, then resume the request.",
  scopes: scopeUnion(DEFAULT_SCOPE_BUNDLE, needed),
});

/** How a stdio user connects: the default login covers the bundle, a wider need names the whole union. */
export function localSignIn(needed: readonly Scope[] = []): string {
  const flags = needed.every((scope) => DEFAULT_SCOPE_BUNDLE.includes(scope)) ? ""
    : scopeUnion(DEFAULT_SCOPE_BUNDLE, needed).map((scope) => ` --scope ${scope}`).join("");
  return `On macOS, run brewpage-mcp login${flags} and restart your MCP client. You can also connect BrewPage at https://brewpage.app/mcp and approve the required permissions.`;
}

export const invalidToken: AuthChallenge = {
  status: 401, error: "invalid_token", description: "The BrewPage connection is expired or invalid. Reconnect in this client.", scopes: [],
};

/** Re-consent keeps what the grant already holds. */
export const insufficientScope = (needed: readonly Scope[], granted: readonly Scope[] = []): AuthChallenge => ({
  status: 403, error: "insufficient_scope", description: "The BrewPage connection lacks the required permissions.",
  scopes: scopeUnion(DEFAULT_SCOPE_BUNDLE, granted, needed),
});

/** `address` = the path the client called: its metadata names exactly that resource (RFC 9728 §3.3). */
export function challengeHeader(challenge: AuthChallenge, origin: string, address = MCP_PATH): string {
  const scope = challenge.scopes.length ? `, scope="${challenge.scopes.join(" ")}"` : "";
  return `Bearer resource_metadata="${resourceMetadata(origin, address)}", error="${challenge.error}", error_description="${challenge.description}"${scope}`;
}

/** Challenge to a request without any authentication: no error code (RFC 6750 §3.1). */
export const signInHeader = (origin: string): string =>
  `Bearer resource_metadata="${resourceMetadata(origin, SIGN_IN_PATH)}", scope="${DEFAULT_SCOPE_BUNDLE.join(" ")}"`;

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function knownScopes(value: unknown): Scope[] {
  return Array.isArray(value) ? value.filter((scope): scope is Scope => typeof scope === "string" && KNOWN_SCOPES.has(scope)) : [];
}

export function bridgeChallenge(answer: ApiAnswer, granted: readonly Scope[] = []): AuthChallenge | undefined {
  if (answer.status === 401) return invalidToken;
  const error = object(answer.data);
  if (answer.status === 403 && error.code === "insufficient_scope") return insufficientScope(knownScopes(error.requiredScopes), granted);
}

function checkCancellation(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("BrewPage request cancelled.", "AbortError");
}

export function createBridge(origin: string, serviceSecret: string | undefined, bearer: string | undefined, fetchBackend: typeof fetch) {
  const unavailable = (): ApiAnswer => ({ ok: false, status: 503, headers: new Headers(),
    data: { status: 503, error: "Service Unavailable", code: "bridge_unavailable", message: "BrewPage account operations are temporarily unavailable." } });
  const receiptLost = (path: string): ApiAnswer => path === "/session" ? unavailable() : ({ ok: false, status: 502, headers: new Headers(),
    data: { code: "bridge_outcome_unknown", message: "BrewPage did not return a usable response." } });

  /** Operations that can stop midway: a cut refusal may hide what was already done. */
  const BATCHES = ["publication_settings", "write_page_data", "delete_page_data"].map((operation) => `/operations/${operation}`);

  async function post(path: string, body?: BodyInit, proof?: Record<string, string>, signal?: AbortSignal): Promise<ApiAnswer> {
    checkCancellation(signal);
    const route = BRIDGE_PATH + path;
    if (!serviceSecret || !URL.canParse(route, origin)) return unavailable();
    const url = new URL(route, origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return unavailable();
    const headers = new Headers(proof);
    headers.set("X-BP-MCP-Service", serviceSecret);
    if (bearer && !proof) headers.set("Authorization", `Bearer ${bearer}`);
    if (body !== undefined && !(body instanceof FormData)) headers.set("Content-Type", "application/json");
    let response: Response | undefined;
    try {
      response = await fetchBackend(url, { method: "POST", headers, body, redirect: "error", signal });
      checkCancellation(signal);
      if (response.status === 502 || response.status === 504) {
        await response.body?.cancel();
        return receiptLost(path);
      }
      const type = response.headers.get("Content-Type");
      const data = type?.includes("json") ? await response.json() : await response.text();
      checkCancellation(signal);
      // An empty or foreign 401 of a batch says nothing about the items before it.
      if (response.status === 401 && BATCHES.includes(path) && !Object.keys(object(data)).length) return receiptLost(path);
      return { ok: response.ok, status: response.status, data, headers: response.headers };
    } catch (error) {
      checkCancellation(signal);
      if (isClientAbort(error)) throw error;
      if (response && response.status >= 400 && response.status < 500 && !BATCHES.includes(path)) {
        return { ok: false, status: response.status, data: null, headers: response.headers };
      }
      return receiptLost(path);
    }
  }

  const call: Bridge = async (operation, args, options, signal) => {
    checkCancellation(signal);
    if (!OPERATIONS.has(operation) || Object.hasOwn(args, "ownerToken") || Object.hasOwn(args, "manageUrl") || Object.hasOwn(args, "requireAccount")) {
      return { ok: false, status: 400, data: { code: "invalid_bridge_arguments" }, headers: new Headers() };
    }
    if (options && "file" in options) {
      if (!bearer) return { ok: false, status: 401, data: { code: "missing_account_proof" }, headers: new Headers() };
      const form = new FormData();
      form.set("args", new Blob([JSON.stringify(args)], { type: "application/json" }));
      form.set("file", options.file, "upload");
      return post(`/operations/${operation}`, form, undefined, signal);
    }
    const owner = options && "proof" in options ? options.proof : undefined;
    const proof = owner ? "ownerToken" in owner ? { "X-Owner-Token": owner.ownerToken } : { "X-Manage-Key": owner.manageKey } : undefined;
    if (!bearer && !proof) return { ok: false, status: 401, data: { code: "missing_account_proof" }, headers: new Headers() };
    return post(`/operations/${operation}`, jsonBody(args), proof as Record<string, string> | undefined, signal);
  };

  return {
    call,
    session: async () => {
      const answer = await post("/session");
      const reported = object(answer.data).scopes;
      const scopes = knownScopes(reported);
      if (answer.ok && (!Array.isArray(reported) || reported.length !== scopes.length)) return { ...unavailable(), scopes: [] };
      return { ...answer, scopes };
    },
  };
}

export function stdioResource(baseUrl: string, configuredResource?: string): URL | undefined {
  try {
    const base = new URL(baseUrl);
    const location = configuredResource !== undefined ? new URL(configuredResource)
      : base.origin === "https://brewpage.app" ? new URL("/mcp", base) : undefined;
    if (location?.protocol === "https:" && location.href === `${base.origin}/mcp`) return location;
  } catch {
    return undefined;
  }
}

/** Why stdio off brewpage.app can't merge Page data settings, and the atomic route that still works. */
export const MERGE_UNAVAILABLE = "This server is not connected to https://brewpage.app/mcp, so it can't merge Page data settings in one safe step. " +
  "Instead send update_publication with the page's current content (read_publication view source; a site: all its files) plus `state`: " +
  "it changes only the lists `state` names. Unsure? get_guide topic=page-data.";

export function createStdioBridge(baseUrl: string, configuredResource?: string, request: typeof fetch = fetch): Bridge {
  const resource = stdioResource(baseUrl, configuredResource);
  const reply = (status: number, data: unknown): ApiAnswer => ({ ok: status === 200, status, data, headers: new Headers() });
  const uncertain = () => reply(502, { code: "merge_outcome_unknown", message: "Read the current Page data settings before retrying this change." });
  return async (operation, args, options, signal) => {
    checkCancellation(signal);
    const proof = options && "proof" in options ? options.proof : undefined;
    if (operation !== "merge_page_data" || !proof || !resource || !("kind" in args) || args.kind === undefined) {
      // Deliberate: the merge is one server transaction; a GET-then-PATCH from here could drop a concurrent change.
      return reply(503, { status: 503, error: "Service Unavailable", code: "merge_unavailable", message: MERGE_UNAVAILABLE });
    }
    const target = args as BridgeInputs["merge_page_data"];
    const segment = target.kind === "site" ? "sites" : "html";
    const managePath = `/manage/${segment}/${encodeURIComponent(target.namespace)}/${encodeURIComponent(target.id)}`;
    const owner = "ownerToken" in proof ? { ownerToken: proof.ownerToken } : { manageUrl: `${resource.origin}${managePath}#k=${proof.manageKey}` };
    const limits = deadlines();
    try {
      const timeout = limits.after(60_000);
      const response = await request(resource, {
        method: "POST", redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "publication_settings", arguments: { ...target, ...owner } } }),
      });
      const payload = object(await response.json());
      checkCancellation(signal);
      const result = object(payload.result);
      // A guided answer (done false) refused the change as surely as a tool error.
      const refused = result.isError === true || object(result.structuredContent).done === false;
      if (response.ok && payload.id === 1 && !refused) {
        const state = object(result.structuredContent).mergedState;
        return state && typeof state === "object" && !Array.isArray(state) ? reply(200, state) : uncertain();
      }
      if (response.ok && payload.id === 1 && refused && !JSON.stringify(result.content ?? "").includes("WRITE_OUTCOME_UNKNOWN")) {
        return reply(409, { code: "merge_refused", message: "BrewPage rejected the Page data change. Read its current settings." });
      }
      return uncertain();
    } catch (error) {
      checkCancellation(signal);
      if (isClientAbort(error)) throw error;
      return uncertain();
    } finally {
      limits.end();
    }
  };
}

interface ToolAuthority {
  accountOnly: boolean;
  explicitProof: boolean;
  scopes: readonly Scope[];
}

export function toolAuthority(name: string | undefined, sent: Record<string, unknown>, accountOrigin = DEFAULT_ACCOUNT_ORIGIN): ToolAuthority {
  // An account link carries no key: the signed account is its proof, scoped like the same call by kind and id.
  const linked = name === undefined ? undefined : fromAccountLink(name, sent, accountOrigin);
  const args = linked && "args" in linked ? linked.args : sent;
  const explicitProof = Object.hasOwn(args, "ownerToken") || Object.hasOwn(args, "manageUrl");
  const accountOnly = (name === "publish" || (name === "account" && (args.action === undefined || args.action === "status")))
    && args.requireAccount === true;
  const selected = (scopes: readonly Scope[]) => ({ accountOnly, explicitProof, scopes });
  // Server code reads the page's entries and writes run logs: page-data:read beside write (app McpPublishController).
  const code = typeof args.lambda === "string";
  const codeChange = code || (name === "update_publication" && args.lambda === null);
  const lambdaSwitches = Object.hasOwn(args, "lambda") && name === "publication_settings";
  const accountRead = lambdaSwitches && (args.lambda as { accountRead?: unknown } | null)?.accountRead === true;
  switch (name) {
    case "publish":
    case "update_publication":
      return selected(["publications:write", ...(Object.hasOwn(args, "state") || codeChange ? ["page-data:write" as const] : []),
        ...(code ? ["page-data:read" as const] : []), ...(Object.hasOwn(args, "domain") ? ["domains:write" as const] : [])]);
    case "list_publications":
      return selected(args.scope === "gallery" ? [] : ["publications:read"]);
    case "read_publication":
      // Run logs and counters are visitor data, as read_page_data.
      if (args.view === "lambda") return selected(["publications:read", "page-data:read"]);
      return selected(args.view === "source" || args.view === "settings" || args.view === "stats"
        || (typeof args.namespace === "string" && args.namespace !== "public") || args.kind === "secret" || linked !== undefined
        || (args.kind === "site" && args.path === undefined) ? ["publications:read"] : []);
    case "publication_settings": {
      // comments or lambda null only reads (app McpSetting scopes); accountRead on also needs the profile-wide read scopes.
      const reads = Object.hasOwn(args, "comments") && args.comments === null;
      const lambdaReads = lambdaSwitches && args.lambda === null;
      const changes = Object.keys(args).some((key) => SETTINGS_FIELDS.has(key)) || (Object.hasOwn(args, "comments") && !reads)
        || (lambdaSwitches && !lambdaReads);
      return selected([...(reads || lambdaReads || accountRead ? ["publications:read" as const] : []),
        ...(changes ? ["publications:write" as const] : []), ...(Object.hasOwn(args, "state") ? ["page-data:write" as const] : []),
        ...(accountRead ? ["page-data:read" as const] : [])]);
    }
    case "delete_publication":
      return selected(["publications:write"]);
    case "read_page_data":
      return selected(["page-data:read"]);
    case "write_page_data":
    case "delete_page_data":
      return selected(["page-data:write"]);
    case "domains":
      return selected(args.action === undefined || ["list", "get", "check"].includes(String(args.action)) ? ["domains:read"] : ["domains:write"]);
    case "account":
      return selected([args.action === undefined || ["status", "tokens", "page_sign_ins"].includes(String(args.action)) ? "account:read" : "account:write"]);
    case "notifications":
      return selected(["mark_read", "set_settings", "set_page_switch"].includes(String(args.action)) ? ["account:write"] : ["account:read"]);
    default:
      return selected(legacyAccountScopes(name, args));
  }
}

const SETTINGS_FIELDS = new Set(["action", "listed", "badgeHidden", "title", "password", "extend", "deliveryMode", "expectedVersion", "linkName", "tags", "note"]);
const COMPACT = new Set<string>(COMPACT_TOOL_NAMES);
const PUBLIC_LEGACY = new Set(["get_page", "get_stats", "get_limits", "get_guide"]);

export function canUseBearerWithoutExplicitProof(name: string | undefined, args: Record<string, unknown>): boolean {
  return name === undefined || COMPACT.has(name) || PUBLIC_LEGACY.has(name) || (name === "search_gallery" && args.mine !== true);
}
