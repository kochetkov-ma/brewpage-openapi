#!/usr/bin/env node

import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { BlockList, isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createMcpHandler, isLegacyRequest, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { toWebRequest } from "@modelcontextprotocol/node";
import { currentCall, HTML_ONLY_FAILURE, permitsHtmlOnly, RETIRED_TOOLS, TOOL_SELECTION_HEADER } from "./compat.js";
import { pageDataCommitted } from "./compact/page-data.js";
import { bridgeChallenge, canUseBearerWithoutExplicitProof, challengeHeader, connectionRequired, createBridge,
  insufficientScope, invalidToken, MCP_PATH, SIGN_IN_PATH, signInHeader, toolAuthority, type AuthChallenge, type Bridge } from "./compact/auth.js";
import { COMPACT_TOOL_NAMES, LEGACY_TOOL_NAMES, publicationConfirmed, SourceStatus, SourceTooLarge, SourceTooSlow, type Scope } from "./compact/context.js";
import { createServer, OWNER_TOKEN_ENV, REMOTE, USER_AGENT, userAgentFor, type FailureDetail, type FailureReason } from "./tools.js";
import { factAnswer, factText } from "./agent-answers.js";
import { AGENT_HEADER, agentOf, linkOnlyAgent } from "./agents.js";
import { classifyClient, UsageMetrics, type ClientClass } from "./metrics.js";
import { DEFAULT_STATE_DIR, openOwnerTokenStore, OWNER_TOKEN_SHAPE } from "./standalone-token.js";
import { DeviceLink } from "./standalone-link.js";
import { DEFAULT_ACCOUNT_ORIGIN } from "./compact/account-url.js";
import { selfHostedSignInHint } from "./compact/account-guides.js";
import { deadlines } from "./deadlines.js";
import { holdsMoreEntries, holdsMoreValues } from "./json-body.js";
import { fetchApi } from "./multipart.js";
import type { SelfHostedAccount, ToolAnswer } from "./compact/context.js";

const MIB = 1024 * 1024;
/** Fits the largest site: 20 MiB of files are 26.7 MiB as base64, 27.4 with a line break every 76 characters, and go on as bytes. */
const MAX_BODY_BYTES = 28 * MIB;
/** A call with more JSON values takes the large slot whatever its size. */
const MANY_VALUES = 100_000;
/** JSON values in a body over 1 MiB: a 1 MiB JSON document, the largest BrewPage stores, holds at most 524,288; over 4 MiB only sites are left. */
const maxValues = (bytes: number): number => bytes > 4 * MIB ? MANY_VALUES : 600_000;
/** Values of a message beside its tool arguments; a full handshake holds about 100. */
const MAX_FRAME_ENTRIES = 1_000;
const LARGE_BODY_BYTES = 1 * MIB;
const SMALL_BODY_BYTES = 64 * 1024;
/** After a 2 s grace a body must average ~250 KiB/s (checked every second), so a trickle cannot pin a slot. */
const BODY_GRACE_MS = 2_000;
const BODY_MIN_BYTES_PER_MS = 256;
/** Light = small body, not tools/call or a LIGHT_TOOLS call; own pool so writes cannot starve handshakes. */
const MAX_LIGHT_IN_FLIGHT = 32;
const MAX_LIGHT_PER_CLIENT = 4;
const MAX_IN_FLIGHT = 8;
const MAX_PER_CLIENT = 2;
/** Heavy = body over 1 MiB or over MANY_VALUES, or a file call from its source download on; one at a time keeps a 28 MiB call or a 50 MiB file inside the container memory. */
const MAX_HEAVY_IN_FLIGHT = 1;
const MAX_HEAVY_PER_CLIENT = 1;
/** A full pool queues a request (before its body is read) for up to 30 s instead of answering 503. */
const QUEUE_WAIT_MS = 30_000;
const MAX_QUEUED = 64;
/** Calls that wait for their download with the tool already running; a request waiting before its body is far lighter. */
const MAX_QUEUED_DOWNLOADS = 8;
/** Read-only tools with small answers; content reads (get_page/json/kv, get_page_data) stay in the standard pool. */
const LIGHT_TOOLS = new Set(["get_limits", "get_stats", "search_gallery", "list_domains", "get_guide", "list_publications"]);
const CREATE_TOOLS = new Set(["publish", "publish_html", "publish_json", "publish_kv", "publish_file"]);
const BACKEND_TIMEOUT_MS = 60_000;
/** Published egress lists (backend `openai-chatgpt-connectors` rules): daily refresh, last good set kept on failure. */
const SHARED_LIST_REFRESH_MS = 24 * 60 * 60_000;
const SHARED_LIST_TIMEOUT_MS = 15_000;
const SHARED_LIST_MAX_BYTES = 1 * MIB;
const SHARED_LIST_MIN_RANGES = 100;
const MIN_LISTED_PREFIX_V4 = 16;
const MIN_LISTED_PREFIX_V6 = 32;
/** Cap and total time of one source download. */
export interface SourceLimit { maxMib: number; timeoutMs: number }
export const STANDARD_SOURCE: SourceLimit = { maxMib: 20, timeoutMs: 30_000 };
/** Verified account grant with write access: same minimum speed as 20 MiB in 30 s. */
export const ACCOUNT_SOURCE: SourceLimit = { maxMib: 50, timeoutMs: 75_000 };
const MAX_REDIRECTS = 3;
const SOURCE_IDLE_MS = 10_000;
const DOWNLOADS_PER_WINDOW = 10;
const DOWNLOAD_WINDOW_MS = 10 * 60_000;
const MAX_TRACKED_CLIENTS = 10_000;
const DIAL_RETRY_MS = 30_000;
const DIAL_RETRY_PAUSE_MS = 500;
const DRAIN_MS = 30_000;
const MAX_LOGGED_METHOD = 64;
const VERSION = USER_AGENT.split("/")[1];
const REMOTE_USER_AGENT = userAgentFor(REMOTE);
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const SERVER_ERROR = -32000;

type LogFields = Record<string, string | number | null>;
/** Per-request usage facts for metrics; `address` and `sessionKey` are never logged, only as daily-salted hashes. */
interface Usage {
  client?: ClientClass;
  address?: string;
  /** Client address, User-Agent and per-request client name: the stateless transport has no session id. */
  sessionKey?: string;
  /** Closed class the failure builder reported for this call. */
  reason?: FailureReason;
  /** Declared argument names and refusal code of that failure, field by field first-wins; log only. */
  detail?: FailureDetail;
  /** Why an account check refused the request, any method; log only. */
  auth?: AuthCause;
  /** Name asked by a call to no tool; reaches only the bounded labeler. */
  asked?: unknown;
  /** Declared client software of a connect, lower-cased; reaches only the bounded labeler. */
  software?: unknown;
}

const CLIENT_INFO_META = "io.modelcontextprotocol/clientInfo";

/** Declared client software name of a connect (2025 `clientInfo`, 2026 `_meta`), cut and lower-cased; else undefined. */
function declaredSoftware(params: unknown): string | undefined {
  const { clientInfo, _meta } = (params ?? {}) as { clientInfo?: { name?: unknown } | null; _meta?: Record<string, { name?: unknown } | null> | null };
  const name = clientInfo?.name ?? _meta?.[CLIENT_INFO_META]?.name;
  return typeof name === "string" ? name.slice(0, MAX_LOGGED_METHOD).toLowerCase() : undefined;
}

/** Client name a 2026 request carries in `_meta`; 2025 sends it on initialize only, so it stays out of their session key. */
function requestClientName(params: unknown): string {
  const name = (params as { _meta?: Record<string, { name?: unknown } | null> | null } | null | undefined)?._meta?.[CLIENT_INFO_META]?.name;
  return typeof name === "string" ? name.slice(0, MAX_LOGGED_METHOD) : "";
}

/** Closed reason of a failed tools/call: the builder's report, else `unknown_tool` or `input` for a failure the SDK raised, `other` for a crash. */
function failureReasonOf(reported: FailureReason | undefined, outcome: unknown, tool: string): FailureReason | undefined {
  if (reported !== undefined) return reported;
  if (outcome === "tool_error" || outcome === "rpc_error") return tool === "unknown" ? "unknown_tool" : "input";
  return outcome === "exception" ? "other" : undefined;
}

/** Account-check cause of a refused request: logged as `auth`, and the failure reason of a refused tools/call. */
type AuthCause = "no_account" | "token_rejected" | "bad_header" | "scope" | "unavailable";
const AUTH_REASONS: Readonly<Record<AuthCause, FailureReason>> = { no_account: "sign_in", token_rejected: "token", bad_header: "token", scope: "scope",
  unavailable: "api_5xx" };
const causeOf = (challenge: AuthChallenge): AuthCause => challenge.error === "insufficient_scope" ? "scope" : "token_rejected";

/** One JSON line per event on stdout; callers never pass arguments, tokens or IPs. */
function log(fields: LogFields): void {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), ...fields })}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${JSON.stringify({ ts: new Date().toISOString(), event: "startup_failed", message })}\n`);
  process.exit(1);
}

interface Cidr { address: string; prefix: number; family: "ipv4" | "ipv6" }

/** An IP or IP/prefix: one slash, 1-3 decimal digits, prefix within the family's range; else undefined. */
function parseCidr(entry: string): Cidr | undefined {
  const parts = entry.split("/");
  const version = isIP(parts[0]);
  const max = version === 6 ? 128 : 32;
  const prefix = parts.length === 1 ? max : parts.length === 2 && /^\d{1,3}$/.test(parts[1]) ? Number(parts[1]) : -1;
  if (version === 0 || prefix < 0 || prefix > max) return undefined;
  return { address: parts[0], prefix, family: version === 6 ? "ipv6" : "ipv4" };
}

function blockList(cidrs: Cidr[]): BlockList {
  const list = new BlockList();
  for (const { address, prefix, family } of cidrs) list.addSubnet(address, prefix, family);
  return list;
}

/** Comma list of CIDRs or bare IPs from env `name`; empty entries skipped, any invalid entry is fatal. */
function parseCidrs(name: string, required: boolean): Cidr[] {
  const entries = (process.env[name] ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  if (entries.length === 0 && required) fail(`${name} is required: comma list of proxy CIDRs.`);
  return entries.map((entry) => parseCidr(entry) ?? fail(`${name}: invalid entry ${JSON.stringify(entry)}.`));
}

/** `{prefixes: [{ipv4Prefix | ipv6Prefix}]}`; drops unparsable and over-wide prefixes, rejects a truncated or reshaped file. */
export function parseEgressList(text: string): Cidr[] {
  const prefixes = (JSON.parse(text) as { prefixes?: unknown } | null)?.prefixes;
  if (!Array.isArray(prefixes)) throw new Error("no prefixes array");
  const valid = prefixes
    .map((entry: { ipv4Prefix?: unknown; ipv6Prefix?: unknown } | null) => entry?.ipv4Prefix ?? entry?.ipv6Prefix)
    .map((cidr) => typeof cidr === "string" ? parseCidr(cidr) : undefined)
    .filter((cidr): cidr is Cidr => cidr !== undefined && cidr.prefix >= (cidr.family === "ipv6" ? MIN_LISTED_PREFIX_V6 : MIN_LISTED_PREFIX_V4));
  const invalid = prefixes.length - valid.length;
  if (valid.length < SHARED_LIST_MIN_RANGES || invalid * 10 > prefixes.length) throw new Error(`${valid.length} valid, ${invalid} invalid prefixes`);
  return valid;
}

/** Comma list of https URLs from env `name`; any other entry is fatal. */
function parseListUrls(name: string): string[] {
  const entries = (process.env[name] ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  for (const entry of entries) {
    if (!URL.canParse(entry) || new URL(entry).protocol !== "https:") fail(`${name}: invalid entry ${JSON.stringify(entry)}.`);
  }
  return entries;
}

/** Body bytes after decompression, cancelled past `limit`: a gzip bomb never grows past it. */
async function readCapped(res: Response, limit: number): Promise<string> {
  if (Number(res.headers.get("content-length") ?? 0) > limit) throw new Error("list over 1 MiB");
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("list over 1 MiB");
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function loadConfig() {
  const mode = process.env.BREWPAGE_HTTP_MODE || "hosted";
  const ownerToken = process.env[OWNER_TOKEN_ENV];
  if (ownerToken !== undefined && mode !== "standalone") fail(`${OWNER_TOKEN_ENV} must not be set in HTTP mode.`);
  if (mode !== "hosted" && mode !== "standalone") fail("BREWPAGE_HTTP_MODE must be hosted or standalone.");
  const standalone = mode === "standalone";
  const authToken = process.env.BREWPAGE_HTTP_AUTH_TOKEN;
  // Anyone reaching an open port would publish as the deployment's profile.
  if (ownerToken !== undefined && authToken === undefined) fail(`${OWNER_TOKEN_ENV} needs BREWPAGE_HTTP_AUTH_TOKEN in standalone mode.`);
  if (ownerToken !== undefined && !OWNER_TOKEN_SHAPE.test(ownerToken)) fail(`${OWNER_TOKEN_ENV} must be 32 letters and digits.`);
  if (authToken !== undefined && !standalone) fail("BREWPAGE_HTTP_AUTH_TOKEN needs BREWPAGE_HTTP_MODE=standalone.");
  if (authToken !== undefined && !/^[A-Za-z0-9._~+/-]{32,512}$/.test(authToken)) fail("BREWPAGE_HTTP_AUTH_TOKEN must be 32-512 token characters.");
  if (standalone && process.env.BREWPAGE_MCP_BRIDGE_SERVICE_SECRET !== undefined) fail("BREWPAGE_MCP_BRIDGE_SERVICE_SECRET is hosted-only.");
  const backendUrl = (process.env.BREWPAGE_BACKEND_URL || (standalone ? "https://brewpage.app" : "http://brewpage-backend-mcp:8080")).replace(/\/+$/, "");
  const publicOrigin = new URL(process.env.BREWPAGE_PUBLIC_ORIGIN || "https://brewpage.app");
  const port = Number(process.env.BREWPAGE_MCP_PORT || "8787");
  if (!Number.isInteger(port) || port < 0 || port > 65535) fail("BREWPAGE_MCP_PORT must be a TCP port.");
  const catalog = process.env.BREWPAGE_MCP_CATALOG ?? "compact";
  if (catalog !== "compact" && catalog !== "legacy") fail("BREWPAGE_MCP_CATALOG must be compact or legacy.");
  return {
    backendUrl,
    publicOrigin: publicOrigin.origin,
    accountOrigin: process.env.BREWPAGE_ACCOUNT_ORIGIN,
    forwardedProto: publicOrigin.protocol.replace(/:$/, ""),
    forwardedHost: publicOrigin.host,
    /** Standalone: no proxy needed (caller = TCP peer); a listed proxy still forwards its last XFF entry. */
    standalone,
    authToken: authToken === undefined ? undefined : Buffer.from(authToken),
    ownerToken,
    stateDir: process.env.BREWPAGE_MCP_STATE_DIR || DEFAULT_STATE_DIR,
    /** Shown on the BrewPage approval page; set by the deployer only, never derived from the host. */
    clientLabel: process.env.BREWPAGE_MCP_CLIENT_LABEL?.trim() || undefined,
    trustedProxies: blockList(parseCidrs("BREWPAGE_TRUSTED_PROXY_CIDRS", !standalone)),
    /** Platform egress (one IP, many users): global pools only, no per-client caps or download budget. */
    sharedEgress: parseCidrs("BREWPAGE_SHARED_EGRESS_CIDRS", false),
    sharedEgressLists: parseListUrls("BREWPAGE_SHARED_EGRESS_LIST_URLS"),
    /** Peers allowed to read GET /metrics (the Prometheus network); empty = /metrics answers 404. */
    metricsPeers: parseCidrs("BREWPAGE_METRICS_CIDRS", false),
    host: process.env.BREWPAGE_MCP_HOST || "0.0.0.0",
    port,
    catalog: catalog as "compact" | "legacy",
    bridgeSecret: process.env.BREWPAGE_MCP_BRIDGE_SERVICE_SECRET,
  };
}

/** Never-fetch ranges: private, loopback, link-local, CGNAT, ULA, multicast, reserved, SIIT/NAT64/6to4/Teredo.
 * BlockList matches v4-mapped IPv6 against the v4 rules, so ::ffff:0:0/96 must not be listed (it would block all IPv4). */
const BLOCKED_SOURCES = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) BLOCKED_SOURCES.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 96], ["::ffff:0:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) BLOCKED_SOURCES.addSubnet(network, prefix, "ipv6");

export function isBlockedSource(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "").split("%")[0];
  const family = isIP(bare);
  if (family === 0) return true;
  return BLOCKED_SOURCES.check(bare, family === 6 ? "ipv6" : "ipv4");
}

const SOURCE_REFUSED = "Source URL refused: private or reserved address.";
const bodyTooLarge = (origin: string): string => `The request is over ${MAX_BODY_BYTES / MIB} MiB, the limit here. A site also goes as a ZIP: ` +
  `POST ${origin}/api/sites, multipart field \`archive\` (PUT ${origin}/api/sites/<ns>/<id> to update). A file also goes by its public link, as \`url\`.`;
const TOO_MANY_VALUES = "The JSON of this request has too many values. One JSON document holds up to 1 MiB.";

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** DNS lookup that fails when any resolved address is blocked; runs on every connection. */
function guardedLookup(isBlocked: (address: string) => boolean) {
  return (hostname: string, options: LookupOptions, callback: LookupCallback): void => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, "");
      if (addresses.length === 0 || addresses.some(({ address }) => isBlocked(address))) return callback(new Error(SOURCE_REFUSED), "");
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

type Hop = { blob: Blob } | { location: string };

/** One HTTP(S) hop: literal and resolved addresses checked, non-2xx rejected, body capped; never throws outside the promise. */
function sourceHop(url: URL, signal: AbortSignal, isBlocked: (address: string) => boolean, maxMib: number): Promise<Hop> {
  const maxBytes = maxMib * MIB;
  return new Promise<Hop>((resolve, reject) => {
    if (url.protocol !== "http:" && url.protocol !== "https:") return reject(new Error("Source URL refused: only http and https."));
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) !== 0 && isBlocked(host)) return reject(new Error(SOURCE_REFUSED));
    let settled = false;
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      action();
    };
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(url, { method: "GET", agent: false, lookup: guardedLookup(isBlocked), signal, headers: { "User-Agent": REMOTE_USER_AGENT } }, (res) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        res.destroy();
        return settle(() => resolve({ location }));
      }
      if (status < 200 || status > 299) {
        res.destroy();
        return settle(() => reject(new SourceStatus(status)));
      }
      const tooLarge = () => {
        res.destroy();
        settle(() => reject(new SourceTooLarge(maxMib)));
      };
      if (Number(res.headers["content-length"] ?? 0) > maxBytes) return tooLarge();
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer<ArrayBuffer>) => {
        size += chunk.length;
        if (size > maxBytes) return tooLarge();
        if (!settled) chunks.push(chunk);
      });
      res.on("error", (error) => settle(() => reject(error)));
      res.on("end", () => {
        const contentType = res.headers["content-type"] ?? "";
        const type = /^[\x20-\x7e]{1,200}$/.test(contentType) ? contentType : "";
        settle(() => resolve({ blob: new Blob(chunks, { type }) }));
      });
    });
    req.setTimeout(SOURCE_IDLE_MS, () => {
      settle(() => reject(new SourceTooSlow(SOURCE_IDLE_MS / 1000, true)));
      req.destroy();
    });
    req.on("error", (error) => settle(() => reject(error)));
    req.end();
  });
}

/** SSRF-safe publish_file download: every hop re-checked, at most 3 redirects, one Blob copy; `abort` cancels it. */
export async function fetchSourceSafely(url: string, isBlocked: (address: string) => boolean = isBlockedSource,
  abort?: AbortSignal, limit: SourceLimit = STANDARD_SOURCE): Promise<Blob> {
  const limits = deadlines();
  const timeout = limits.after(limit.timeoutMs);
  const signal = abort ? AbortSignal.any([timeout, abort]) : timeout;
  let current = new URL(url);
  try {
    for (let hop = 0; ; hop++) {
      const answer = await sourceHop(current, signal, isBlocked, limit.maxMib);
      if ("blob" in answer) return answer.blob;
      if (hop >= MAX_REDIRECTS) throw new Error("Source URL refused: more than 3 redirects.");
      current = new URL(answer.location, current);
    }
  } catch (error) {
    throw timeout.aborted && !abort?.aborted ? new SourceTooSlow(limit.timeoutMs / 1000) : error;
  } finally {
    limits.end();
  }
}

/** Fixed-window download budget per client IP; map size bounded by pruning, then clearing. */
const downloadWindows = new Map<string, { start: number; count: number }>();

function takeDownload(client: string, now = Date.now()): boolean {
  let window = downloadWindows.get(client);
  if (window === undefined || now - window.start >= DOWNLOAD_WINDOW_MS) {
    if (window === undefined && downloadWindows.size >= MAX_TRACKED_CLIENTS) {
      for (const [key, value] of downloadWindows) if (now - value.start >= DOWNLOAD_WINDOW_MS) downloadWindows.delete(key);
      if (downloadWindows.size >= MAX_TRACKED_CLIENTS) downloadWindows.clear();
    }
    window = { start: now, count: 0 };
    downloadWindows.set(client, window);
  }
  if (window.count >= DOWNLOADS_PER_WINDOW) return false;
  window.count++;
  return true;
}

const DIAL_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"]);

function isDialFailure(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string; errors?: Array<{ code?: string }> } } | null)?.cause;
  return DIAL_CODES.has(cause?.code ?? "") || (cause?.errors ?? []).some(({ code }) => DIAL_CODES.has(code ?? ""));
}

/** Backend calls retry only connect failures (request never sent) for 30 s, e.g. during a backend restart. */
const backendFetch: typeof fetch = async (input, init) => {
  const deadline = Date.now() + DIAL_RETRY_MS;
  for (;;) {
    try {
      return await fetchApi(input, init);
    } catch (error) {
      if (!isDialFailure(error) || Date.now() >= deadline || init?.signal?.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, DIAL_RETRY_PAUSE_MS));
    }
  }
};

function peerAddress(req: IncomingMessage): string {
  const raw = req.socket.remoteAddress ?? "";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(raw);
  return mapped ? mapped[1] : raw;
}

/** Last XFF entry (the proxy replaces the header); only an IP literal is accepted. */
function clientAddress(req: IncomingMessage): string | undefined {
  const last = (req.headers["x-forwarded-for"] ?? "").toString().split(",").at(-1)?.trim() ?? "";
  return isIP(last) !== 0 ? last : undefined;
}

/** Exactly one `Bearer <token>` header equal to the deployer token, compared in constant time. */
function deployerAuthorized(values: string[] | undefined, token: Buffer): boolean {
  const presented = values?.length === 1 ? /^Bearer (\S+)$/i.exec(values[0])?.[1] : undefined;
  const bytes = Buffer.from(presented ?? "");
  return bytes.length === token.length && timingSafeEqual(bytes, token);
}

/** `id`: the request's own id when it was read, so a client matches the error to its request. */
function rpcError(res: ServerResponse, status: number, code: number, message: string, headers: Record<string, string> = {}, id: unknown = null): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: typeof id === "string" || typeof id === "number" ? id : null }));
}

type BodyFailure = "too_large" | "timeout" | "aborted" | "busy";

/** Reads at most `limit` bytes above the minimum rate; `onLarge` (false = busy) runs once past LARGE_BODY_BYTES; never rejects. */
function readBody(req: IncomingMessage, limit: number, onLarge: () => boolean): Promise<Buffer | BodyFailure> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (value: Buffer | BodyFailure) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      resolve(value);
    };
    const started = Date.now();
    const timer = setInterval(() => {
      if (size < (Date.now() - started - BODY_GRACE_MS) * BODY_MIN_BYTES_PER_MS) finish("timeout");
    }, 1_000);
    req.on("data", (chunk: Buffer) => {
      const before = size;
      size += chunk.length;
      if (size > limit) return finish("too_large");
      if (before <= LARGE_BODY_BYTES && size > LARGE_BODY_BYTES && !onLarge()) return finish("busy");
      if (!done) chunks.push(chunk);
    });
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      // This listener lives as long as the request.
      chunks.length = 0;
      finish(body);
    });
    req.on("error", () => finish("aborted"));
    req.on("close", () => finish("aborted"));
    // A client that left while the request was queued closed before these listeners existed.
    if (req.socket.destroyed) finish("aborted");
  });
}

/** The parsed message and its size. A function of its own, so the bytes and the text do not live as long as the call. */
async function readMessage(req: IncomingMessage, onLarge: () => boolean, onMany: () => Promise<boolean>): Promise<{ message: unknown; bytes: number } | BodyFailure | "too_many_values" | "unreadable"> {
  const body = await readBody(req, MAX_BODY_BYTES, onLarge);
  if (typeof body === "string") return body;
  if (body.length > LARGE_BODY_BYTES && holdsMoreValues(body, maxValues(body.length))) return "too_many_values";
  if (holdsMoreValues(body, MANY_VALUES) && !(await onMany())) return "busy";
  try {
    return { message: JSON.parse(body.toString("utf8")), bytes: body.length };
  } catch {
    return "unreadable";
  }
}

function rpcArguments(raw: unknown): Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

function rpcCallRefusal(res: ServerResponse, id: unknown, status: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null,
    result: { content: [{ type: "text", text }], isError: true,
      ...(headers["WWW-Authenticate"] ? { _meta: { "mcp/www_authenticate": [headers["WWW-Authenticate"]] } } : {}) } }));
}

/** The body with a failed tool answer as plain facts, argument errors of the SDK included; any other body as it is. */
function statedErrors(body: string): string {
  if (!body.includes('"isError":true')) return body;
  const answer = JSON.parse(body) as { result?: ToolAnswer };
  return answer.result?.isError === true ? JSON.stringify({ ...answer, result: factAnswer(answer.result) }) : body;
}

/** Tool-level outcome of one JSON-RPC answer; `guided` = a result that did not do the action; undefined = success. */
function rpcOutcome(outgoing: unknown): string | undefined {
  if (outgoing === null || typeof outgoing !== "object") return undefined;
  if ("error" in outgoing) return "rpc_error";
  const result = (outgoing as { result?: { isError?: unknown; structuredContent?: { done?: unknown } | null } | null }).result;
  return result?.isError === true ? "tool_error" : result?.structuredContent?.done === false ? "guided" : undefined;
}

/** Slot pool: global limit with a FIFO wait queue, plus a per-client cap (client undefined = shared egress, no cap). */
export class Pool {
  active = 0;
  private readonly clients = new Map<string, number>();
  private readonly waiters: Array<() => void> = [];
  constructor(private readonly limit: number, private readonly perClient: number) {}

  /** A free slot now, or false; never queues. */
  tryTake(client: string | undefined): boolean {
    if (!this.reserve(client)) return false;
    if (this.active < this.limit) {
      this.active++;
      return true;
    }
    this.release(client);
    return false;
  }

  /** True once a slot is held; false at once over the per-client cap or a full queue, after QUEUE_WAIT_MS, or when `signal` aborts. */
  async take(client: string | undefined, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted || !this.reserve(client)) return false;
    if (this.active < this.limit) {
      this.active++;
      return true;
    }
    const granted = this.waiters.length < MAX_QUEUED && await new Promise<boolean>((resolve) => {
      const settle = (granted: boolean) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", leave);
        resolve(granted);
      };
      const wake = () => settle(true);
      const leave = () => {
        this.waiters.splice(this.waiters.indexOf(wake), 1);
        settle(false);
      };
      const timer = setTimeout(leave, QUEUE_WAIT_MS);
      signal?.addEventListener("abort", leave);
      this.waiters.push(wake);
    });
    if (!granted) this.release(client);
    return granted;
  }

  /** Frees a slot; a queued request inherits it directly. */
  give(client: string | undefined): void {
    this.release(client);
    const next = this.waiters.shift();
    if (next) next();
    else this.active--;
  }

  private reserve(client: string | undefined): boolean {
    if (client === undefined) return true;
    const held = this.clients.get(client) ?? 0;
    if (held >= this.perClient) return false;
    this.clients.set(client, held + 1);
    return true;
  }

  private release(client: string | undefined): void {
    if (client === undefined) return;
    const left = (this.clients.get(client) ?? 1) - 1;
    if (left > 0) this.clients.set(client, left);
    else this.clients.delete(client);
  }
}

/** The one slot of a request, held until `end`. A tool can outlive its request, so an ended one neither keeps nor returns a slot. */
export class RequestSlot {
  held?: Pool;
  private ended = false;
  constructor(private readonly client: string | undefined, private readonly signal?: AbortSignal) {}

  /** Waits for a slot of `pool`, false = busy; `freeFirst` gives the held one up before the wait, so a queue never holds capacity of others. */
  async move(pool: Pool, freeFirst: boolean): Promise<boolean> {
    if (freeFirst) this.free();
    if (this.ended || !(await pool.take(this.client, this.signal))) return false;
    return this.keep(pool);
  }

  /** A free slot of `pool` now, or false. */
  tryMove(pool: Pool): boolean {
    return pool.tryTake(this.client) && this.keep(pool);
  }

  end(): void {
    this.ended = true;
    this.free();
  }

  private keep(pool: Pool): boolean {
    this.free();
    this.held = pool;
    if (this.ended) this.free();
    return !this.ended;
  }

  private free(): void {
    this.held?.give(this.client);
    this.held = undefined;
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const gated = config.authToken !== undefined;
  const store = config.standalone ? await openOwnerTokenStore(config.stateDir, config.ownerToken, gated) : undefined;
  const link = store && new DeviceLink({ baseUrl: config.backendUrl, accountOrigin: new URL(config.accountOrigin ?? DEFAULT_ACCOUNT_ORIGIN).origin,
    userAgent: REMOTE_USER_AGENT, save: store.save, clientLabel: config.clientLabel });
  // One object for the process; `source` reads the store live.
  const selfHosted: SelfHostedAccount | undefined = store && link ? {
    gated, get source() { return store.source(); }, save: store.save, clear: store.clear,
    startLink: () => link.start(), linkStatus: () => link.status(), cancelLink: () => link.cancel(),
  } : undefined;
  const toolNames = new Set<string>([...LEGACY_TOOL_NAMES, ...COMPACT_TOOL_NAMES]);
  const light = new Pool(MAX_LIGHT_IN_FLIGHT, MAX_LIGHT_PER_CLIENT);
  const standard = new Pool(MAX_IN_FLIGHT, MAX_PER_CLIENT);
  const heavy = new Pool(MAX_HEAVY_IN_FLIGHT, MAX_HEAVY_PER_CLIENT);
  let queuedDownloads = 0;
  let draining = false;
  const listed = new Map<string, Cidr[]>();
  const staticEgress = blockList(config.sharedEgress);
  let listedEgress = blockList([]);
  const metricsPeers = config.metricsPeers.length > 0 ? blockList(config.metricsPeers) : undefined;
  const metrics = new UsageMetrics([...toolNames, ...RETIRED_TOOLS.keys()]);

  /** Never throws: a failed fetch or parse keeps the last good set and logs a warning. */
  async function loadEgressList(url: string): Promise<void> {
    try {
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(SHARED_LIST_TIMEOUT_MS),
        headers: { "User-Agent": REMOTE_USER_AGENT } });
      if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`HTTP ${res.status}`);
      }
      const ranges = parseEgressList(await readCapped(res, SHARED_LIST_MAX_BYTES));
      listed.set(url, ranges);
      listedEgress = blockList([...listed.values()].flat());
      log({ event: "shared_egress_list", url, ranges: ranges.length });
    } catch (error) {
      log({ event: "shared_egress_list_failed", url, message: error instanceof Error ? error.message : String(error) });
    }
  }
  const refreshEgressLists = () => config.sharedEgressLists.forEach((url) => void loadEgressList(url));
  refreshEgressLists();
  setInterval(refreshEgressLists, SHARED_LIST_REFRESH_MS).unref();

  async function handleMcp(req: IncomingMessage, res: ServerResponse, entry: LogFields, usage: Usage, address: string): Promise<void> {
    if (req.headers.origin !== undefined) return rpcError(res, 403, SERVER_ERROR, "Origin not allowed.");
    const peer = peerAddress(req);
    const proxied = isIP(peer) !== 0 && config.trustedProxies.check(peer, isIP(peer) === 6 ? "ipv6" : "ipv4");
    if (!proxied && !(config.standalone && isIP(peer) !== 0)) return rpcError(res, 403, SERVER_ERROR, "Forbidden.");
    const client = proxied ? clientAddress(req) : peer;
    usage.address = client;
    if (client !== undefined) usage.sessionKey = `${client}\n${req.headers["user-agent"] ?? ""}\n`;
    if (config.authToken && !deployerAuthorized(req.headersDistinct.authorization, config.authToken)) {
      return rpcError(res, 401, SERVER_ERROR, "Unauthorized: send Authorization: Bearer <BREWPAGE_HTTP_AUTH_TOKEN>.");
    }
    // Before the method and the body: a probe of any kind learns where to sign in.
    if (address === SIGN_IN_PATH && req.headers.authorization === undefined) {
      req.resume();
      return rpcError(res, 401, SERVER_ERROR, "This address needs a BrewPage account sign-in.", { "WWW-Authenticate": signInHeader(config.publicOrigin) });
    }
    if (req.method !== "POST") return rpcError(res, 405, SERVER_ERROR, "Method not allowed.", { Allow: "POST" });
    if (client === undefined) return rpcError(res, 400, SERVER_ERROR, "Missing client address.");
    if (draining) return rpcError(res, 503, SERVER_ERROR, "Shutting down.", { "Retry-After": "5" });
    const declared = Number(req.headers["content-length"]);
    if (declared > MAX_BODY_BYTES) return rpcError(res, 413, SERVER_ERROR, bodyTooLarge(config.publicOrigin));
    // Discards any unread body so the 503 is delivered and the connection stays usable.
    const busy = () => {
      req.resume();
      rpcError(res, 503, SERVER_ERROR, stated("Busy, retry shortly."), { "Retry-After": "1" });
    };
    const known = Number.isFinite(declared);
    const family = isIP(client) === 6 ? "ipv6" : "ipv4";
    const egress = staticEgress.check(client, family) ? "static" : listedEgress.check(client, family) ? "listed" : undefined;
    const shared = egress !== undefined;
    const capKey = shared ? undefined : client;
    // A self-hosted copy is its deployer's own client: no platform rules and no platform header there.
    const agent = config.standalone ? undefined : agentOf(egress, req.headers["user-agent"] ?? "");
    // Claude and Meta read plain facts in every error, also in those the tools never see.
    const stated = agent && linkOnlyAgent(agent, false) ? factText : (text: string) => text;
    // Registered first: a client that leaves at any point, even while queued, aborts the call.
    const abort = new AbortController();
    res.once("close", () => abort.abort());
    // One slot per request, released only after the handler settles, never on socket close.
    const slot = new RequestSlot(capKey, abort.signal);
    const limits = deadlines();
    try {
      const first = !known ? standard : declared <= SMALL_BODY_BYTES ? light : declared <= LARGE_BODY_BYTES ? standard : heavy;
      if (!(await slot.move(first, false))) return busy();
      if (abort.signal.aborted) return;

      // Unknown length that grows past 1 MiB must find a free heavy slot at once.
      const read = await readMessage(req, () => slot.held === heavy || slot.tryMove(heavy), async () => slot.held === heavy || slot.move(heavy, true));
      if (typeof read === "string") {
        if (read === "aborted") return;
        if (read === "busy") return busy();
        if (read === "unreadable") return rpcError(res, 400, PARSE_ERROR, "Parse error.");
        if (read === "too_many_values") return rpcError(res, 413, SERVER_ERROR, TOO_MANY_VALUES);
        res.once("finish", () => req.socket.destroy());
        return read === "timeout"
          ? rpcError(res, 408, SERVER_ERROR, "Request body too slow.", { Connection: "close" })
          : rpcError(res, 413, SERVER_ERROR, bodyTooLarge(config.publicOrigin), { Connection: "close" });
      }
      let { message } = read;
      const { bytes } = read;
      if (Array.isArray(message)) return rpcError(res, 400, INVALID_REQUEST, "Batch requests are not supported.");
      if (message === null || typeof message !== "object") return rpcError(res, 400, INVALID_REQUEST, "Invalid Request.");
      const { id, method, params } = message as { id?: unknown; method?: unknown; params?: { arguments?: unknown } | null };
      const sent = method === "tools/call" ? params?.arguments : undefined;
      if (holdsMoreEntries(message, MAX_FRAME_ENTRIES, sent)) return rpcError(res, 400, INVALID_REQUEST, "Invalid Request.", {}, id);
      // An old tool name runs as its current tool from here on: pool and SDK see the current name, log line and metrics the old one.
      const askedName = (message as { params?: { name?: unknown } | null }).params?.name;
      message = currentCall(message);
      const rpc = message as { id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } | null };
      const toolName = rpc.method === "tools/call" ? rpc.params?.name : undefined;
      const toolArgs = rpcArguments(rpc.params?.arguments);
      // 2026-07-28 mirrors the tool name in a header the SDK checks against the body: it follows the rewrite.
      if (typeof toolName === "string" && toolName !== askedName && req.headers["mcp-name"] === askedName) req.headers["mcp-name"] = toolName;
      entry.method = typeof rpc.method === "string" ? rpc.method.slice(0, MAX_LOGGED_METHOD) : null;
      const counted = typeof askedName === "string" && RETIRED_TOOLS.has(askedName) ? askedName
        : typeof toolName === "string" && toolNames.has(toolName) ? toolName : "unknown";
      entry.tool = rpc.method === "tools/call" ? counted : null;
      if (entry.tool === "unknown") usage.asked = toolName;
      if (rpc.method === "initialize" || rpc.method === "server/discover") usage.software = declaredSoftware(rpc.params);
      usage.client = classifyClient(egress, (req.headers["user-agent"] ?? "").slice(0, MAX_LOGGED_METHOD));
      usage.sessionKey = `${client}\n${req.headers["user-agent"] ?? ""}\n${requestClientName(rpc.params)}`;
      const isLight = rpc.method !== "tools/call" || (typeof toolName === "string" && LIGHT_TOOLS.has(toolName));
      if (slot.held === light && !isLight && !(await slot.move(standard, true))) return busy();
      if (abort.signal.aborted) return;
      const forwarded = { "X-Forwarded-For": client, "X-Forwarded-Proto": config.forwardedProto, "X-Forwarded-Host": config.forwardedHost,
        ...(agent ? { [AGENT_HEADER]: agent } : {}) };
      const callBackend: typeof fetch = (input, init) =>
        backendFetch(input, { ...init, signal: AbortSignal.any([abort.signal, limits.after(BACKEND_TIMEOUT_MS), ...(init?.signal ? [init.signal] : [])]) });
      const callBridge: typeof fetch = (input, init) => {
        const headers = new Headers(init?.headers);
        for (const [name, value] of Object.entries(forwarded)) headers.set(name, value);
        headers.set("User-Agent", REMOTE_USER_AGENT);
        return callBackend(input, { ...init, headers });
      };
      // A refused tools/call answers as a tool result; any other method as a JSON-RPC error with the same status and header.
      const refuseCall = (status: number, text: string, reason: FailureReason, cause: { auth?: AuthCause; refusal?: string }, challenge?: AuthChallenge) => {
        const headers: Record<string, string> = challenge
          ? { "WWW-Authenticate": challengeHeader({ ...challenge, description: stated(challenge.description) }, config.publicOrigin, address) } : {};
        usage.auth = cause.auth;
        if (rpc.method !== "tools/call") return rpcError(res, status, SERVER_ERROR, stated(text), headers, rpc.id);
        entry.outcome = "tool_error";
        usage.reason = reason;
        if (cause.refusal) usage.detail = { ...usage.detail, refusal: cause.refusal };
        rpcCallRefusal(res, rpc.id, status, stated(text), headers);
      };
      // Standalone has no account bridge: Authorization is the deployer gate only, never an account bearer.
      const authorization = config.standalone ? undefined : req.headersDistinct.authorization;
      const bearer = authorization?.length === 1 ? /^Bearer ([A-Za-z0-9._~+/\-]+={0,2})$/i.exec(authorization[0])?.[1] : undefined;
      const bridge = createBridge(config.backendUrl, config.bridgeSecret, bearer, callBridge);
      const selected = toolAuthority(typeof toolName === "string" ? toolName : undefined, toolArgs, config.accountOrigin);
      // Standalone never points clients at an OAuth server whose tokens it cannot verify.
      const compactCatalog = req.headersDistinct[TOOL_SELECTION_HEADER.toLowerCase()] === undefined && config.catalog === "compact";
      const challenge = (error: AuthChallenge, auth: AuthCause) => config.standalone
        ? refuseCall(200, "This self-hosted BrewPage MCP server has no account connection: omit requireAccount and "
          + `${selfHostedSignInHint(gated, compactCatalog) ?? "pass ownerToken per call"}.`, AUTH_REASONS[auth], { auth })
        : refuseCall(error.status, error.description, AUTH_REASONS[auth], { auth }, error);
      if (authorization && !bearer) return challenge(invalidToken, "bad_header");
      let account = false;
      let verified = false;
      let granted: readonly Scope[] = [];
      if (bearer) {
        const session = await bridge.session();
        if (!session.ok) {
          const denied = bridgeChallenge(session);
          return denied ? challenge(denied, causeOf(denied)) : refuseCall(503, "BrewPage account verification is temporarily unavailable.", "api_5xx",
            { auth: "unavailable" });
        }
        verified = true;
        granted = session.scopes;
        const personalizedGuide = toolName === "get_guide" && toolArgs.topic === "limits";
        account = (!selected.explicitProof || toolName === "account") && (selected.scopes.length > 0 || personalizedGuide);
        if (account && selected.scopes.some((scope) => !granted.includes(scope))) return challenge(insufficientScope(selected.scopes, granted), "scope");
        if (!selected.explicitProof && !account && !canUseBearerWithoutExplicitProof(typeof toolName === "string" ? toolName : undefined, toolArgs)) {
          return refuseCall(200, "Use the compact BrewPage operation for this account action, or provide the existing owner proof.", "input",
            { refusal: "bearer_needs_compact" });
        }
      }
      if (selected.accountOnly && selected.explicitProof) {
        return refuseCall(200, "Choose the BrewPage account or the explicit owner proof for this action.", "input", { refusal: "account_and_proof" });
      }
      if (selected.accountOnly && !account) return challenge(connectionRequired(selected.scopes), "no_account");
      if (bearer && typeof toolName === "string" && CREATE_TOOLS.has(toolName) && Object.hasOwn(toolArgs, "manageUrl")) {
        return refuseCall(200, "A management link cannot authorize a new publication.", "input", { refusal: "manage_link_create" });
      }
      if (bearer && selected.explicitProof && ["ownerToken", "manageUrl"].some((key) => Object.hasOwn(toolArgs, key)
        && (typeof toolArgs[key] !== "string" || toolArgs[key].trim() === ""))) {
        return refuseCall(200, "Provide a nonempty owner token or management link.", "input", { refusal: "empty_proof" });
      }
      const selections = req.headersDistinct[TOOL_SELECTION_HEADER.toLowerCase()];
      const selection = selections?.[0];
      if (selections && (selections.length !== 1 || (selection !== "publish_html" && selection !== "legacy"))) {
        return rpcError(res, 400, INVALID_REQUEST, "Unsupported BrewPage tool selection.");
      }
      if (selection === "publish_html" && rpc.method === "tools/call" && !permitsHtmlOnly(askedName, toolArgs)) {
        return refuseCall(200, HTML_ONLY_FAILURE, "input", { refusal: "html_only" });
      }
      // Stateless: no server-push streams; a refused auto-open never fails a connect.
      if (rpc.method === "subscriptions/listen") {
        const id = rpc.id;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null,
          error: { code: METHOD_NOT_FOUND, message: "subscriptions/listen is not supported by this stateless endpoint." } }));
        entry.outcome = "rpc_error";
        return;
      }
      let signedFailure: AuthChallenge | undefined;
      let published = false;
      const bridgeCall: Bridge = async (operation, args, bridgeOptions, signal) => {
        const answer = await bridge.call(operation, args, bridgeOptions, signal);
        const progress = operation === "publication_settings" ? (answer.data as { applied?: unknown } | null)?.applied : undefined;
        // A challenge after a confirmed publish would make the client send the publish again.
        const committed = published || (Array.isArray(progress) && progress.length > 0)
          || (operation === "write_page_data" && pageDataCommitted("saved", answer.data))
          || (operation === "delete_page_data" && pageDataCommitted("deleted", answer.data));
        if (account && !committed) signedFailure ??= bridgeChallenge(answer, granted);
        published ||= (operation === "publish" || operation === "publish_file") && answer.ok && publicationConfirmed(answer);
        return answer;
      };
      // Only the grant the bridge verified above raises the cap; an owner token alone never does.
      const sourceLimit = account && granted.includes("publications:write") ? ACCOUNT_SOURCE : STANDARD_SOURCE;
      let downloadBusy = false;
      // The large slot is taken here, not by argument shape: every tool call that fetches a file passes this one door.
      const download = async (url: string, signal?: AbortSignal) => {
        if (slot.held !== heavy) {
          const queued = queuedDownloads < MAX_QUEUED_DOWNLOADS;
          if (queued) queuedDownloads++;
          downloadBusy = !queued || !(await slot.move(heavy, bytes <= SMALL_BODY_BYTES).finally(() => queuedDownloads--));
          if (downloadBusy) throw new Error("Busy, retry shortly.");
        }
        if (!shared && !takeDownload(client)) throw new Error("Download limit reached for this address; try again in a few minutes.");
        return fetchSourceSafely(url, isBlockedSource, signal ? AbortSignal.any([signal, abort.signal]) : abort.signal, sourceLimit);
      };
      const server = createServer({
        baseUrl: config.backendUrl,
        publicOrigin: config.publicOrigin,
        accountOrigin: config.accountOrigin,
        profile: REMOTE,
        catalog: selection === "publish_html" ? "html-only" : selection === "legacy" ? "legacy" : config.catalog,
        authority: account ? "account" : "unsigned",
        linkOnlyAgent: agent && linkOnlyAgent(agent, verified),
        bridge: bridgeCall,
        onFailure: (reason, detail) => {
          usage.reason ??= reason;
          usage.detail = { ...detail, ...usage.detail };
        },
        headers: forwarded,
        fetchSource: download,
        compactFetchSource: download,
        fetch: callBackend,
        ...(store ? { ownerToken: store.current(), selfHosted } : {}),
      });
      // An empty body: every handler below takes the message as `parsedBody`, and a full one would be serialized three times over.
      const request = await toWebRequest(req, {}, { signal: abort.signal });
      const modern = (await isLegacyRequest(request, message)) ? undefined : createMcpHandler(() => server, { legacy: "reject" });
      const legacy = modern ? undefined : new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      try {
        if (legacy) await server.connect(legacy);
        const response = await (modern
          ? modern.fetch(request, { parsedBody: message })
          : legacy!.handleRequest(request, { parsedBody: message }));
        const answered = await response.text();
        if (signedFailure) return challenge(signedFailure, causeOf(signedFailure));
        if (downloadBusy) {
          usage.reason = undefined;
          usage.detail = undefined;
          return busy();
        }
        const text = stated === factText && response.headers.get("content-type")?.startsWith("application/json") ? statedErrors(answered) : answered;
        if (response.headers.get("content-type")?.startsWith("application/json")) {
          try {
            entry.outcome = rpcOutcome(JSON.parse(text)) ?? null;
          } catch {
            entry.outcome = null;
          }
        }
        const headers = Object.fromEntries(response.headers.entries());
        if (legacy && response.status === 202 && !headers["content-type"]) headers["content-type"] = "text/plain; charset=UTF-8";
        res.writeHead(response.status, headers);
        res.end(text);
      } finally {
        await modern?.close();
        await legacy?.close();
        await server.close();
      }
    } finally {
      slot.end();
      limits.end();
    }
  }

  function handle(req: IncomingMessage, res: ServerResponse, entry: LogFields, usage: Usage): Promise<void> {
    const path = (req.url ?? "/").split("?")[0];
    if (path === "/healthz") {
      res.writeHead(draining ? 503 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: draining ? "draining" : "ok", version: VERSION }));
      return Promise.resolve();
    }
    const peer = peerAddress(req);
    if (path === "/metrics" && req.method === "GET" && isIP(peer) !== 0 && metricsPeers?.check(peer, isIP(peer) === 6 ? "ipv6" : "ipv4")) {
      res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" });
      res.end(metrics.render());
      return Promise.resolve();
    }
    // A self-hosted copy has no account sign-in, so no sign-in address.
    if (path !== MCP_PATH && (path !== SIGN_IN_PATH || config.standalone)) {
      rpcError(res, 404, SERVER_ERROR, "Not found.");
      return Promise.resolve();
    }
    return handleMcp(req, res, entry, usage, path).catch((error: unknown) => {
      entry.outcome = "exception";
      log({ event: "request_failed", message: error instanceof Error ? error.message : String(error) });
      if (!res.headersSent) rpcError(res, 500, SERVER_ERROR, "Internal error.");
      else res.end();
    });
  }

  const httpServer = createHttpServer((req, res) => {
    const started = performance.now();
    const entry: LogFields = { http: req.method ?? "", method: null, tool: null, status: 0, outcome: null, ms: 0, client: null, session: null };
    const usage: Usage = {};
    const logged = !(req.url ?? "").startsWith("/healthz") && !(req.url ?? "").startsWith("/metrics");
    const closedEarly = new Promise<boolean>((resolve) => res.once("close", () => resolve(!res.writableFinished)));
    let done: Promise<void>;
    try {
      done = handle(req, res, entry, usage);
    } catch (error) {
      entry.outcome = "exception";
      log({ event: "request_failed", message: error instanceof Error ? error.message : String(error) });
      if (!res.headersSent) rpcError(res, 500, SERVER_ERROR, "Internal error.");
      done = Promise.resolve();
    }
    // One line once the socket closed and the handler settled (slots released); ms covers both.
    void Promise.all([closedEarly, done]).then(([early]) => {
      if (!logged) return;
      entry.status = res.statusCode;
      if (early) entry.outcome = "client_closed";
      else entry.outcome ??= res.statusCode < 400 ? "ok" : `http_${res.statusCode}`;
      entry.ms = Math.round(performance.now() - started);
      if (usage.address !== undefined) entry.client = metrics.key(usage.address);
      if (usage.sessionKey !== undefined) entry.session = metrics.key(usage.sessionKey);
      const reason = typeof entry.tool === "string" ? failureReasonOf(usage.reason, entry.outcome, entry.tool) : undefined;
      if (usage.auth !== undefined) entry.auth = usage.auth;
      if (reason !== undefined) {
        entry.reason = reason;
        // Names the tool declares and our own codes only: never a value, never a client-chosen key.
        const { args, argsOther, bad, refusal } = usage.detail ?? {};
        if (args !== undefined) Object.assign(entry, { args, argsOther: argsOther ?? 0 });
        if (bad !== undefined) entry.bad = bad;
        if (refusal !== undefined || (bad === undefined && (reason === "input" || reason === "owner_proof"))) entry.refusal = refusal ?? "uncoded";
      }
      log(entry);
      if (usage.client === undefined || typeof entry.method !== "string") return;
      metrics.request(entry.method, usage.client);
      metrics.connect(entry.method, usage.software);
      if (typeof entry.tool !== "string") return;
      metrics.toolCall(entry.tool, usage.client, String(entry.outcome), usage.address!);
      if (entry.tool === "unknown") metrics.unknownTool(usage.asked);
      if (reason !== undefined) metrics.failure(entry.tool, reason);
    });
  });
  // Whole request incl. queue wait: 30 s queue + 2 s grace + 28 MiB at the body floor (~115 s) + margin.
  httpServer.requestTimeout = QUEUE_WAIT_MS + BODY_GRACE_MS + MAX_BODY_BYTES / BODY_MIN_BYTES_PER_MS + 5_000;

  const shutdown = () => {
    if (draining) return;
    draining = true;
    log({ event: "draining", inFlight: light.active + standard.active + heavy.active });
    httpServer.close(() => process.exit(0));
    httpServer.closeIdleConnections();
    setTimeout(() => {
      httpServer.closeAllConnections();
      process.exit(0);
    }, DRAIN_MS).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  httpServer.listen(config.port, config.host, () => {
    const address = httpServer.address();
    log({ event: "listening", port: typeof address === "object" && address !== null ? address.port : config.port, version: VERSION });
  });
}

/** Runs only as the entry script; tests import the address guard and the source fetcher. */
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
}
