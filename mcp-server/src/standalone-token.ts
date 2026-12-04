import { lstat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { directory, protectedRead, protectedWrite } from "./native/credentials.js";

/** Owner tokens are 32 base62 characters (app OwnerTokenService). */
export const OWNER_TOKEN_SHAPE = /^[A-Za-z0-9]{32}$/;
export const DEFAULT_STATE_DIR = "/var/lib/brewpage-mcp";
const FILE = "owner-token";

/** Where the default owner token of a self-hosted server comes from; `deployment` = env, pinned. */
export type TokenSource = "deployment" | "stored";

export interface OwnerTokenStore {
  current(): string | undefined;
  source(): TokenSource | undefined;
  save(token: string): Promise<void>;
  /** True when a stored token was deleted. */
  clear(): Promise<boolean>;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

/** Env token wins and pins; else the 0600 file, read once. An open (ungated) server refuses to start beside a stored token. */
export async function openOwnerTokenStore(stateDir: string, envToken: string | undefined, gated: boolean): Promise<OwnerTokenStore> {
  const path = join(stateDir, FILE);
  let token = envToken;
  if (token === undefined) {
    const present = await lstat(path).then(() => true, (error: unknown) => isMissing(error) ? false : Promise.reject(error));
    if (present && !gated) {
      throw new Error(`Stored sign-in token ${path} found, but BREWPAGE_HTTP_AUTH_TOKEN is not set: ` +
        "set BREWPAGE_HTTP_AUTH_TOKEN, or delete the stored token to sign this server out.");
    }
    const stored = present ? (await protectedRead(path).catch(() => {
      throw new Error(`Stored sign-in token ${path} must be a regular 0600 file owned by this server's user: ` +
        "fix it with chmod 600 and chown, or delete it to sign this server out.");
    }))?.trim() : undefined;
    if (stored !== undefined && !OWNER_TOKEN_SHAPE.test(stored)) throw new Error(`Stored sign-in token ${path} does not hold an owner token; delete it to sign this server out.`);
    token = stored;
  }
  const pinned = envToken !== undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    current: () => token,
    source: () => token === undefined ? undefined : pinned ? "deployment" : "stored",
    save: (value) => serial(async () => {
      if (pinned) throw new Error("The owner token is pinned by deployment.");
      if (!OWNER_TOKEN_SHAPE.test(value)) throw new Error("Not an owner token.");
      await directory(stateDir, true);
      await protectedWrite(path, `${value}\n`);
      token = value;
    }),
    clear: () => serial(async () => {
      if (pinned) throw new Error("The owner token is pinned by deployment.");
      token = undefined;
      try {
        await unlink(path);
        return true;
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
    }),
  };
}
