// Worker side of worker.test.mjs: runs each row on its own core instance and posts the summaries.
import { parentPort, workerData } from "node:worker_threads";
import { execute, limitsFor, loadEngine } from "../index.mjs";

const engine = await loadEngine();
const out = [];
for (const source of workerData.sources) {
  const done = await execute(engine, { source, trigger: "endpoint", entry: "go", event: null, limits: { ...limitsFor("endpoint"), ticks: 200, wallMs: 60000 } }, async () => ({ v: 1 }));
  out.push({ outcome: done.outcome, result: done.result, error: done.error === null ? null : `${done.error.name}: ${done.error.message}` });
}
parentPort.postMessage(out);
