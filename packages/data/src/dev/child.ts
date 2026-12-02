/// <reference types="node" />
// Engine process started with TZ=UTC (runner.ts): runs requests, asks the parent for every op over IPC.
import { loadCore, type Json, type RunRequest } from "./core.js";

type FromParent =
  | { type: "run"; run: number; request: RunRequest }
  | { type: "check"; run: number; source: string }
  | { type: "op"; run: number; call: number; ok?: Json; error?: { code: string; message: string } };

const core = await loadCore();
const engine = await core.loadEngine();
const waiting = new Map<string, { resolve: (v: Json) => void; reject: (e: unknown) => void }>();
let nextCall = 1;
const send = (message: unknown): void => {
  process.send?.(message);
};

process.on("message", (message: FromParent) => {
  if (message.type === "op") {
    const key = `${message.run}:${message.call}`;
    const w = waiting.get(key);
    waiting.delete(key);
    if (message.error) w?.reject(message.error);
    else w?.resolve(message.ok ?? null);
    return;
  }
  if (message.type === "check") {
    const { run, source } = message;
    core.check(engine, { source }).then(
      (result) => send({ type: "checked", run, result }),
      (e: unknown) => send({ type: "failed", run, message: String((e as Error)?.message ?? e) }),
    );
    return;
  }
  const { run, request } = message;
  const executeOp = (op: string, args: Record<string, Json>): Promise<Json> =>
    new Promise((resolve, reject) => {
      const call = nextCall++;
      waiting.set(`${run}:${call}`, { resolve, reject });
      send({ type: "op", run, call, op, args });
    });
  core.execute(engine, request, executeOp).then(
    (done) => send({ type: "done", run, done }),
    (e: unknown) => send({ type: "failed", run, message: String((e as Error)?.message ?? e) }),
  );
});
process.on("disconnect", () => process.exit(0));
send({ type: "ready" });
