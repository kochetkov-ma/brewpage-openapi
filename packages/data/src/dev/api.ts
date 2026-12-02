/// <reference types="node" />
// BrewPage API access of the CLI: base URL, owner proof, client headers and the receipts file (as the `brewpage` CLI).
import { constants, readFileSync } from "node:fs";
import { lstat, mkdir, open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

export const VERSION: string = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;
export const DEFAULT_URL = "https://brewpage.app";
/** Exit codes shared with the `brewpage` CLI. */
export const EXIT = Object.freeze({ OK: 0, UNEXPECTED: 1, USAGE: 2, REFUSED: 3, TOO_LARGE: 4, NETWORK: 5, RATE_LIMITED: 6 });
const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;

export class CliError extends Error {
  constructor(
    readonly exitCode: number,
    message: string,
  ) {
    super(message);
  }
}

/** Control characters out of server text before it reaches a terminal. */
export const clean = (text: unknown): string => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();

/** API base from BREWPAGE_URL: https only, http only on loopback; no credentials, query or fragment. */
export function baseUrl(raw: string | undefined): string {
  const text = raw === undefined || raw === "" ? DEFAULT_URL : raw;
  if (!URL.canParse(text)) throw new CliError(EXIT.USAGE, "BREWPAGE_URL is not a valid URL.");
  const url = new URL(text);
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.test(url.hostname));
  if (!secure) throw new CliError(EXIT.USAGE, "BREWPAGE_URL must use https (http only for localhost).");
  if (url.username || url.password || url.search || url.hash) throw new CliError(EXIT.USAGE, "BREWPAGE_URL must not carry credentials, a query or a fragment.");
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** Comment reads live on the account host (`account.<host>`); a loopback base (tests) serves both. */
export function accountBase(base: string): string {
  const url = new URL(base);
  return LOOPBACK.test(url.hostname) ? base : `${url.protocol}//account.${url.host}`;
}

export const clientHeaders = (): Record<string, string> => ({ "User-Agent": `brewpage-data/${VERSION}`, "X-BrewPage-Client": `brewpage-data/${VERSION}` });

/** Owner proof: `--token-file <path>` first, else BREWPAGE_OWNER_TOKEN; null when neither is set. Never printed. */
export async function ownerToken(env: NodeJS.ProcessEnv, tokenFile: string | undefined): Promise<string | null> {
  if (tokenFile !== undefined) {
    const text = (await readFile(tokenFile, "utf8").catch(() => {
      throw new CliError(EXIT.USAGE, `Could not read the token file ${tokenFile}.`);
    })).trim();
    if (text === "") throw new CliError(EXIT.USAGE, `The token file ${tokenFile} is empty.`);
    return text;
  }
  const value = env.BREWPAGE_OWNER_TOKEN?.trim();
  return value === undefined || value === "" ? null : value;
}

/** ${BREWPAGE_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/brewpage}/receipts.jsonl, shared with the `brewpage` CLI. */
export function receiptsPath(env: NodeJS.ProcessEnv): string {
  if (env.BREWPAGE_STATE_DIR) {
    if (!isAbsolute(env.BREWPAGE_STATE_DIR)) throw new CliError(EXIT.USAGE, "BREWPAGE_STATE_DIR must be an absolute path.");
    return join(env.BREWPAGE_STATE_DIR, "receipts.jsonl");
  }
  const state = env.XDG_STATE_HOME && isAbsolute(env.XDG_STATE_HOME) ? env.XDG_STATE_HOME : join(env.HOME || homedir(), ".local", "state");
  return join(state, "brewpage", "receipts.jsonl");
}

export interface Receipt {
  link: string;
  manageUrl?: string;
  managementLink?: string;
  ownerToken?: string;
  expiresAt?: string;
  namespace: string;
  id: string;
}

/** Every receipt line, oldest first; a missing file is none. */
export async function readReceipts(path: string): Promise<Receipt[]> {
  const text = await readFile(path, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return "";
    throw e;
  });
  return text.split("\n").filter((l) => l.trim() !== "").flatMap((l) => {
    try {
      return [JSON.parse(l) as Receipt];
    } catch {
      return [];
    }
  });
}

/** Appends one JSON line: owner-only 0700 dir, no symlinks, a regular 0600 file owned by this user (`brewpage` CLI rules). */
export async function saveReceipt(path: string, record: Receipt): Promise<void> {
  const uid = process.getuid?.();
  if (uid === undefined) throw new Error("receipts need a POSIX owner check");
  const dir = dirname(path);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const info = await lstat(dir);
  if (!info.isDirectory() || info.uid !== uid || (info.mode & 0o022) !== 0) throw new Error(`${dir} must be a real directory owned by you and writable only by you`);
  const flags = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const file = await open(path, flags, 0o600);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o7777) !== 0o600) throw new Error(`${path} must be a regular 0600 file owned by you`);
    await file.writeFile(`${JSON.stringify(record)}\n`, "utf8");
    await file.sync();
  } finally {
    await file.close();
  }
}

/** One API request: no redirects, a timeout, the client headers; network loss is exit 5. */
export async function send(url: string, init: RequestInit & { headers?: Record<string, string> }, timeoutMs = 120_000): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...clientHeaders(), Accept: "application/json", ...init.headers }, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const e = error as Error & { cause?: { code?: string } };
    const host = new URL(url).host;
    throw new CliError(EXIT.NETWORK, e.name === "TimeoutError" ? `${host} did not answer in time.` : `Could not reach ${host}${e.cause?.code ? ` (${e.cause.code})` : ""}.`);
  }
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(() => undefined);
    throw new CliError(EXIT.NETWORK, `Refused a redirect (HTTP ${res.status}); check BREWPAGE_URL.`);
  }
  return res;
}

/** A refusal as the API words it: `CODE: message`, the exit code by status. */
export async function refused(res: Response): Promise<CliError> {
  const body = (await res.json().catch(() => null)) as { code?: string; message?: string; error?: string } | null;
  const text = body?.message ? `${body.code ? `${clean(body.code)}: ` : ""}${clean(body.message)}` : `HTTP ${res.status}${body?.error ? ` ${clean(body.error)}` : ""}`;
  const exit = res.status === 413 ? EXIT.TOO_LARGE : res.status === 429 || res.status === 503 ? EXIT.RATE_LIMITED : res.status >= 500 ? EXIT.NETWORK : EXIT.REFUSED;
  return new CliError(exit, text);
}
