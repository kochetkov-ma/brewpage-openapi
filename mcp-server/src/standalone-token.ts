import { unlink } from "node:fs/promises";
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
  readonly pinned: boolean;
  save(token: string): Promise<void>;
  /** True when a stored token was deleted. */
  clear(): Promise<boolean>;
}

/** Env token wins and pins; else the 0600 file in the 0700 state dir, read once and cached. */
export async function openOwnerTokenStore(stateDir: string, envToken: string | undefined): Promise<OwnerTokenStore> {
  const path = join(stateDir, FILE);
  let token = envToken;
  if (token === undefined) {
    const stored = (await protectedRead(path))?.trim();
    if (stored !== undefined && !OWNER_TOKEN_SHAPE.test(stored)) throw new Error(`${path} does not hold an owner token.`);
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
    pinned,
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
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    }),
  };
}
