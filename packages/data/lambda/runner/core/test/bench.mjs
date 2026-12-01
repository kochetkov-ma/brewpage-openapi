// Information for the perf gate (PG), not a test: per-run cost and tick rates on this machine.
import os from "node:os";
import { check, execute, limitsFor, loadEngine } from "../index.mjs";

const RUNS = 200;
const engine = await loadEngine();
const quantile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
const timed = async (fn) => {
  const t = performance.now();
  await fn();
  return performance.now() - t;
};
const stats = (xs) => ({ p50: +quantile(xs, 0.5).toFixed(2), p95: +quantile(xs, 0.95).toFixed(2), max: +Math.max(...xs).toFixed(2) });

const trivial = { source: "export const endpoints = { go(req) { return { ok: true, n: req.body.n }; } };", trigger: "endpoint", entry: "go", event: { body: { n: 1 } }, limits: limitsFor("endpoint") };
const withOp = { ...trivial, source: "export const endpoints = { async go(req, bp) { return await bp.data.get('l', 'k'); } };" };
const runs = [];
const opRuns = [];
const checks = [];
for (let i = 0; i < RUNS; i++) runs.push(await timed(() => execute(engine, trivial, async () => null)));
for (let i = 0; i < RUNS; i++) opRuns.push(await timed(() => execute(engine, withOp, async () => ({ v: 1 }))));
for (let i = 0; i < RUNS; i++) checks.push(await timed(() => check(engine, { source: trivial.source })));

// Ticks per ms by code shape: a tick is 10,000 interrupt polls, so the rate depends on the work per poll.
const SHAPES = {
  "while (true) {}": "while (true) {}",
  "counted for loop": "for (let i = 0; ; i++) {}",
  "call loop": "const f = () => 1; for (;;) f();",
  "allocating loop": "let a; for (;;) a = { x: [1, 2, 3] };",
  "regex backtracking": "/(a+)+$/.test('a'.repeat(40) + 'b');",
  "await loop": "for (;;) await null;",
};
const rates = {};
for (const [name, code] of Object.entries(SHAPES)) {
  const req = { ...trivial, source: `export const endpoints = { async go() { ${code} } };`, limits: { ...limitsFor("endpoint"), ticks: 1e12, wallMs: 500 } };
  await execute(engine, req, async () => null);
  const done = await execute(engine, req, async () => null);
  rates[name] = +(done.usage.ticks / done.usage.wallMs).toFixed(2);
}

console.log(JSON.stringify({
  machine: `${os.cpus()[0].model}, ${os.arch()}, Node ${process.version}`,
  runs: RUNS,
  coldRunTrivialMs: stats(runs),
  coldRunOneOpMs: stats(opRuns),
  publishCheckMs: stats(checks),
  ticksPerMs: rates,
  configuredTicks: { entry: limitsFor("entry").ticks, before_write: limitsFor("before_write").ticks, endpoint: limitsFor("endpoint").ticks },
}, null, 2));
