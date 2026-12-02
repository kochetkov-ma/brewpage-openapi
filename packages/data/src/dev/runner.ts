/// <reference types="node" />
// Runs requests on the synced core: in process when the host clock is UTC (as the server), else in a TZ=UTC child process.
import { fork, type ChildProcess } from "node:child_process";
import { loadCore, type CheckResult, type Done, type Json, type OpExecutor, type RunRequest } from "./core.js";

export interface Runner {
  run(request: RunRequest, executeOp: OpExecutor): Promise<Done>;
  check(source: string): Promise<CheckResult>;
  close(): void;
}

const UTC_ZONES = new Set(["UTC", "Etc/UTC"]);

// Engine local time follows the host's Date; only the process zone matters (a worker's env TZ does not change it).
export const hostIsUtc = (): boolean => UTC_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone);

export async function createRunner(): Promise<Runner> {
  return hostIsUtc() ? inlineRunner() : childRunner();
}

async function inlineRunner(): Promise<Runner> {
  const core = await loadCore();
  const engine = await core.loadEngine();
  return {
    run: (request, executeOp) => core.execute(engine, request, executeOp),
    check: (source) => core.check(engine, { source }),
    close() {},
  };
}

type FromChild =
  | { type: "ready" }
  | { type: "op"; run: number; call: number; op: string; args: Record<string, Json> }
  | { type: "done"; run: number; done: Done }
  | { type: "checked"; run: number; result: CheckResult }
  | { type: "failed"; run: number; message: string };

interface Pending {
  executeOp?: OpExecutor;
  resolve: (v: never) => void;
  reject: (e: Error) => void;
}

async function childRunner(): Promise<Runner> {
  const child: ChildProcess = fork(new URL("./child.js", import.meta.url), [], {
    env: { ...process.env, TZ: "UTC" },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
    serialization: "advanced",
  });
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let closed = false;
  // Holds the parent's event loop only while requests are in flight, so a forgotten close() never hangs a test process.
  const hold = (on: boolean): void => {
    const channel = child.channel as { ref(): void; unref(): void } | null | undefined;
    if (on) {
      child.ref();
      channel?.ref();
    } else {
      child.unref();
      channel?.unref();
    }
  };
  const failAll = (why: string): void => {
    for (const p of pending.values()) p.reject(new Error(why));
    pending.clear();
  };
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`engine process exited before start (code ${code})`)));
    child.once("message", (m: FromChild) => (m.type === "ready" ? resolve() : reject(new Error("engine process did not start"))));
  });
  child.removeAllListeners("exit");
  child.removeAllListeners("error");
  child.on("exit", (code) => {
    closed = true;
    failAll(`engine process exited (code ${code})`);
  });
  child.on("message", (m: FromChild) => {
    if (m.type === "ready") return;
    const p = pending.get(m.run);
    if (p === undefined) return;
    if (m.type === "op") {
      p.executeOp!(m.op, m.args).then(
        (ok) => child.send({ type: "op", run: m.run, call: m.call, ok }),
        (e: { code?: unknown; message?: unknown }) =>
          child.send({ type: "op", run: m.run, call: m.call, error: { code: typeof e?.code === "string" ? e.code : "unavailable", message: String(e?.message ?? e) } }),
      );
      return;
    }
    pending.delete(m.run);
    if (pending.size === 0) hold(false);
    if (m.type === "failed") p.reject(new Error(m.message));
    else p.resolve((m.type === "done" ? m.done : m.result) as never);
  });
  hold(false);
  const ask = <T>(message: Record<string, unknown>, executeOp?: OpExecutor): Promise<T> => {
    if (closed) return Promise.reject(new Error("createDev() is closed"));
    const run = nextId++;
    hold(true);
    return new Promise<T>((resolve, reject) => {
      pending.set(run, { executeOp, resolve: resolve as (v: never) => void, reject });
      child.send({ ...message, run });
    });
  };
  return {
    run: (request, executeOp) => ask<Done>({ type: "run", request }, executeOp),
    check: (source) => ask<CheckResult>({ type: "check", source }),
    close() {
      closed = true;
      failAll("createDev() is closed");
      child.kill();
    },
  };
}
