import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { endpoint } from "./support.mjs";

const STACK = "LimitError: Run stopped: call stack limit reached (recursion or nesting too deep).";
const ROWS = [
  [endpoint("return (await bp.data.get('l', 'k')).v + 1;"), { outcome: "ok", result: 2, error: null }],
  [endpoint("while (true) {}"), { outcome: "cpu", result: null, error: "LimitError: Run stopped: CPU limit reached (200 ticks). Look for an endless loop or do less work per run." }],
  [endpoint("const a = []; for (;;) a.push(new Array(1e6).fill(1));"), { outcome: "memory", result: null, error: "LimitError: Run stopped: memory limit of 16 MiB reached." }],
  [endpoint("function f() { f(); } f();"), { outcome: "stack", result: null, error: STACK }],
  [endpoint("return JSON.parse('['.repeat(1e5));"), { outcome: "stack", result: null, error: STACK }],
  [`export const endpoints = { go() { return ${"[".repeat(15000)}${"]".repeat(15000)}; } };`, { outcome: "stack", result: null, error: STACK }],
  [endpoint("return 'after a host stack fault';"), { outcome: "ok", result: "after a host stack fault", error: null }],
];

test("GIVEN a worker with the D9 resource limits WHEN it runs the core rows THEN outcomes equal the main-thread rows and the worker survives", async () => {
  const worker = new Worker(new URL("./worker-fixture.mjs", import.meta.url), {
    workerData: { sources: ROWS.map((r) => r[0]) },
    resourceLimits: { maxOldGenerationSizeMb: 32, stackSizeMb: 4 },
  });
  const [summaries] = await once(worker, "message");
  await worker.terminate();
  assert.deepEqual(summaries, ROWS.map((r) => r[1]), "core is runnable in a worker_threads worker (D9, E2)");
});
