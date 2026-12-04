import { OWNER_TOKEN_SHAPE } from "./standalone-token.js";

/** RFC 8628 style: poll no faster than 1 s; slow_down adds 5 s; the backend caps at 30 s. */
const MIN_INTERVAL_S = 1;
const SLOW_DOWN_STEP_S = 5;
const MAX_INTERVAL_S = 60;
const REQUEST_TIMEOUT_MS = 15_000;
/** A repeated sign_in waits this long for the user before answering with the same link. */
export const LINK_WAIT_MS = 20_000;
const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
const DEVICE_CODE = /^[A-Za-z0-9_-]{16,200}$/;

export interface PendingLink { url: string; manualUrl: string; userCode: string; expiresAt: number }
export type LinkState =
  | { kind: "idle" }
  | { kind: "pending"; link: PendingLink }
  | { kind: "approved"; account?: string }
  | { kind: "denied"; code?: string }
  | { kind: "expired" }
  | { kind: "failed"; reason: string };
/** startLink answer: a state, or why no link was made (`unsupported` = backend without device links). */
export type LinkStart = LinkState | { kind: "unsupported" };
/** BrewPage keeps an approved link redeemable 2 min past expiresIn; the poller stops only after this margin. */
const REDEEM_MARGIN_MS = 150_000;

export interface DeviceLinkOptions {
  baseUrl: string;
  accountOrigin: string;
  userAgent: string;
  save(token: string): Promise<void>;
  clientLabel?: string;
  fetch?: typeof fetch;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function seconds(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(Math.max(value, MIN_INTERVAL_S), MAX_INTERVAL_S) : fallback;
}

/** One device-link sign-in at a time per server; a background poller stores the approved token, never shows it. */
export class DeviceLink {
  private state: LinkState = { kind: "idle" };
  private generation = 0;
  private timer?: NodeJS.Timeout;
  private waiters: Array<() => void> = [];
  private readonly api: typeof fetch;

  constructor(private readonly options: DeviceLinkOptions) {
    this.api = options.fetch ?? fetch;
  }

  status(): LinkState {
    if (this.state.kind === "pending" && Date.now() >= this.state.link.expiresAt + REDEEM_MARGIN_MS) this.settle(this.generation, { kind: "expired" });
    return this.state;
  }

  /** Stops a pending link; a late approval of it is dropped. */
  cancel(): void {
    this.generation++;
    clearTimeout(this.timer);
    this.settle(this.generation, { kind: "idle" });
  }

  /** Pending: waits up to `waitMs` (never past expiry) for the user, then reports. Else starts a new link. */
  async start(waitMs = LINK_WAIT_MS): Promise<LinkStart> {
    const current = this.status();
    if (current.kind === "pending") {
      await this.changed(Math.min(waitMs, current.link.expiresAt + REDEEM_MARGIN_MS - Date.now() + 50));
      return this.status();
    }
    return this.begin();
  }

  private async begin(): Promise<LinkStart> {
    const generation = ++this.generation;
    clearTimeout(this.timer);
    let res: Response;
    try {
      res = await this.post("/api/device-link", this.options.clientLabel ? { client: this.options.clientLabel } : {});
    } catch {
      return { kind: "failed", reason: "BrewPage could not be reached; try again shortly." };
    }
    if (res.status === 404) return { kind: "unsupported" };
    const data = record(await res.json().catch(() => undefined));
    if (res.status !== 201) {
      const retry = res.headers.get("Retry-After");
      return { kind: "failed", reason: `BrewPage answered HTTP ${res.status}${retry ? `; retry after ${retry} s` : ""}.` };
    }
    const link = this.validated(data);
    if (!link) return { kind: "failed", reason: "BrewPage returned a sign-in link outside its account site; nothing was shown." };
    if (generation !== this.generation) return this.state;
    this.settle(generation, { kind: "pending", link: link.pending });
    this.schedule(generation, link.deviceCode, link.interval);
    return this.state;
  }

  private validated(data: Record<string, unknown>): { pending: PendingLink; deviceCode: string; interval: number } | undefined {
    const { deviceCode, userCode, verificationUri, verificationUriComplete, expiresIn, interval } = data;
    const manual = `${this.options.accountOrigin}/link`;
    if (typeof deviceCode !== "string" || !DEVICE_CODE.test(deviceCode) || typeof userCode !== "string" || !USER_CODE.test(userCode)
      || verificationUri !== manual || typeof verificationUriComplete !== "string" || !URL.canParse(verificationUriComplete)
      || typeof expiresIn !== "number" || !(expiresIn > 0)) return undefined;
    const url = new URL(verificationUriComplete);
    if (url.origin !== this.options.accountOrigin || url.pathname !== "/link" || url.username || url.password || url.hash
      || url.searchParams.size !== 1 || url.searchParams.get("code") !== userCode) return undefined;
    return { pending: { url: url.href, manualUrl: manual, userCode, expiresAt: Date.now() + Math.min(expiresIn, 3600) * 1000 },
      deviceCode, interval: seconds(interval, 5) };
  }

  private schedule(generation: number, deviceCode: string, interval: number): void {
    this.timer = setTimeout(() => void this.poll(generation, deviceCode, interval), interval * 1000);
    this.timer.unref();
  }

  private async poll(generation: number, deviceCode: string, interval: number): Promise<void> {
    if (generation !== this.generation || this.status().kind !== "pending") return;
    let res: Response | undefined;
    let data: Record<string, unknown> = {};
    try {
      res = await this.post("/api/device-link/poll", { deviceCode });
      data = record(await res.json().catch(() => undefined));
    } catch {
      res = undefined;
    }
    if (generation !== this.generation) return;
    if (!res || res.status !== 200) {
      if (res?.status === 400) return this.settle(generation, { kind: "failed", reason: "BrewPage refused the sign-in code." });
      return this.schedule(generation, deviceCode, seconds(Number(res?.headers.get("Retry-After")), interval));
    }
    switch (data.status) {
      case "pending": return this.schedule(generation, deviceCode, seconds(data.interval, interval));
      case "slow_down": return this.schedule(generation, deviceCode, seconds(data.interval, interval + SLOW_DOWN_STEP_S));
      case "denied": return this.settle(generation, { kind: "denied", ...(typeof data.code === "string" ? { code: data.code } : {}) });
      case "expired": return this.settle(generation, { kind: "expired" });
      case "approved": {
        const token = data.ownerToken;
        if (typeof token !== "string" || !OWNER_TOKEN_SHAPE.test(token)) {
          return this.settle(generation, { kind: "failed", reason: "BrewPage approved the link but sent no usable token." });
        }
        try {
          await this.options.save(token);
        } catch {
          return this.settle(generation, { kind: "failed", reason: "The approved token could not be stored on this server." });
        }
        const account = typeof data.account === "string" && data.account.trim() ? data.account.trim().slice(0, 100) : undefined;
        return this.settle(generation, { kind: "approved", ...(account ? { account } : {}) });
      }
      default: return this.schedule(generation, deviceCode, interval);
    }
  }

  private settle(generation: number, next: LinkState): void {
    if (generation !== this.generation) return;
    this.state = next;
    if (next.kind !== "pending") clearTimeout(this.timer);
    this.waiters.splice(0).forEach((wake) => wake());
  }

  private changed(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, Math.max(ms, 0));
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private post(path: string, body: unknown): Promise<Response> {
    return this.api(`${this.options.baseUrl}${path}`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { "Content-Type": "application/json", "User-Agent": this.options.userAgent }, body: JSON.stringify(body) });
  }
}
