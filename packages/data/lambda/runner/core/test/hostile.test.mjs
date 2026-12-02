import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { limitsFor, startRun } from "../index.mjs";
import { endpoint, engine, run, summary } from "./support.mjs";

// A tick is 10,000 interrupt polls; slow-polling shapes (await floods) need a small cap so ticks, not the wall, decide.
const TICKS = 200;
const LIMITS = { ticks: TICKS, wallMs: 60000 };
const CPU = `LimitError: Run stopped: CPU limit reached (${TICKS} ticks). Look for an endless loop or do less work per run.`;
const MEMORY = "LimitError: Run stopped: memory limit of 16 MiB reached.";
const STACK = "LimitError: Run stopped: call stack limit reached (recursion or nesting too deep).";

// d4 I6-I13, I21 and d1's hostile plan: guest code -> exact outcome and error line.
const HOSTILE = [
  ["I6 tight loop", endpoint("while (true) {}"), "cpu", CPU],
  ["I6 loop that catches the interrupt", endpoint("for (;;) { try { while (true) {} } catch (e) {} }"), "cpu", CPU],
  ["I7 memory bomb", endpoint("const a = []; for (;;) a.push(new Array(1e6).fill(1));"), "memory", MEMORY],
  ["I7 memory bomb that catches", endpoint("const a = []; try { for (;;) a.push(new Array(1e6).fill(1)); } catch (e) { return 'caught'; }"), "memory", MEMORY],
  ["I8 unbounded recursion", endpoint("function f() { f(); } f();"), "stack", STACK],
  ["I9 giant string", endpoint("return 'x'.repeat(2 ** 29).length;"), "memory", MEMORY],
  ["I9 giant JSON.stringify", endpoint("const o = { s: 'x'.repeat(1 << 20) }; return JSON.stringify(Array.from({ length: 200 }, () => o)).length;"), "memory", MEMORY],
  ["giant array fill", endpoint("return new Array(1e8).fill(0).length;"), "memory", MEMORY],
  ["array length past the maximum", endpoint("return new Array(2 ** 32).length;"), "threw", "RangeError: invalid array length"],
  ["deep JSON.parse (host stack)", endpoint("return JSON.parse('['.repeat(1e5));"), "stack", STACK],
  ["I21 15k nested literal at parse (32 KiB source cap)", `export const endpoints = { go() { return ${"[".repeat(15000)}${"]".repeat(15000)}; } };`, "stack", STACK],
  ["I21 source over 32 KiB", `export const endpoints = { go() {} }; //${"x".repeat(32768)}`, "threw", "RangeError: lambda.js is larger than 32768 bytes."],
  ["I11 await loop", endpoint("for (;;) await null;"), "cpu", CPU],
  ["I11 promise chain (exhausts linear memory first)", endpoint("return Promise.resolve().then(function l() { return Promise.resolve().then(l); });"), "memory", MEMORY],
  ["I13 regex backtracking", endpoint("return /(a+)+$/.test('a'.repeat(40) + 'b');"), "cpu", CPU],
  ["never settles", endpoint("await new Promise(() => {});"), "threw", "Error: Handler never settled: it awaits a promise that nothing resolves."],
  ["host calls over the cap", endpoint("for (let i = 0; i < 31; i++) await bp.data.get('l', 'k' + i);"), "host_calls", "LimitError: Run stopped: more than 30 bp.* and fetch calls in one run."],
  ["host calls cap caught", endpoint("for (let i = 0; i < 40; i++) { try { await bp.data.get('l', 'k' + i); } catch (e) {} } return 1;"), "host_calls", "LimitError: Run stopped: more than 30 bp.* and fetch calls in one run."],
  ["answer over 64 KiB", endpoint("return 'x'.repeat(70000);"), "output", "RangeError: Run stopped: the handler returned 70002 bytes of JSON; the limit is 65536 bytes."],
  ["answer not JSON", endpoint("return 1n;"), "output", "TypeError: Run stopped: the handler's return value is not JSON (BigInt are forbidden in JSON.stringify)."],
  ["circular answer", endpoint("const a = {}; a.a = a; return a;"), "output", "TypeError: Run stopped: the handler's return value is not JSON (circular reference)."],
  ["owner throw", endpoint("throw new Error('closed');"), "threw", "Error: closed"],
  ["owner throws a non-error", endpoint("throw { code: 1 };"), "threw", 'Error: Uncaught {"code":1}'],
  ["top-level throw", "throw new Error('top'); export const endpoints = { go() {} };", "threw", "Error: top"],
];

for (const [name, source, outcome, error] of HOSTILE) {
  test(`GIVEN ${name} WHEN it runs THEN the run ends ${outcome} with the exact text`, async () => {
    const { done } = await run(source, { limits: LIMITS });
    assert.deepEqual(summary(done), { outcome, result: null, error }, `hostile row: ${name}`);
  });
}

test("GIVEN three loop shapes WHEN each runs twice THEN ticks are deterministic at the cap + 1 (D23, d5 L6)", async () => {
  const shapes = ["while (true) {}", "for (let i = 0; ; i++) {}", "const f = () => 1; for (;;) f();"];
  const seen = [];
  for (const shape of shapes) {
    for (let i = 0; i < 2; i++) seen.push((await run(endpoint(shape), { limits: { ticks: 500, wallMs: 60000 } })).done.usage.ticks);
  }
  assert.deepEqual(seen, [501, 501, 501, 501, 501, 501], "the interrupt counts ticks, not time");
});

test("GIVEN wall caps WHEN a loop outruns the wall or an op answer comes after it THEN both runs end wall", async () => {
  const loop = await run(endpoint("while (true) {}"), { limits: { ticks: 1e12, wallMs: 50 } });
  const late = await run(endpoint("await bp.data.get('l', 'k'); return 1;"), { limits: { wallMs: 0 } });
  assert.deepEqual(
    [summary(loop.done), summary(late.done)],
    [
      { outcome: "wall", result: null, error: "LimitError: Run stopped: time limit of 50 ms reached." },
      { outcome: "wall", result: null, error: "LimitError: Run stopped: time limit of 0 ms reached." },
    ],
    "wall deadline in the interrupt and at each step",
  );
});

test("GIVEN run A pollutes globals and prototypes WHEN run B reads them THEN B sees a fresh engine (I14, I15)", async () => {
  await run(endpoint("globalThis.leak = 1; Object.prototype.polluted = 1; JSON.parse = null; fetch.call = null; return 'a';"));
  const { done } = await run(endpoint("return [typeof leak, String(({}).polluted), typeof JSON.parse, typeof fetch.call];"));
  assert.deepEqual(summary(done), { outcome: "ok", result: ["undefined", "undefined", "function", "function"], error: null }, "no state survives a run");
});

test("GIVEN an engine whose memory shape cannot link WHEN a run starts THEN it ends crash at once instead of hanging (E0 warning)", { timeout: 5000 }, async () => {
  const bad = { ...engine, initialPages: engine.initialPages - 1 };
  const runs = await Promise.all([bad, { ...engine, maximumPages: engine.maximumPages + 1 }].map((e) => startRun(e, { source: "export function onEntry() {}", trigger: "entry", event: null, limits: limitsFor("entry") })));
  assert.deepEqual(
    runs.map((r) => summary(r.answer.done)),
    Array(2).fill({ outcome: "crash", result: null, error: "LimitError: Run stopped: the runtime failed; this was not caused by your code." }),
    "a LinkError rejects engine creation; the run never hangs",
  );
});

test("GIVEN the committed engine WHEN the runner loads it THEN its SHA-256 equals the engine.sha256 line (D21 identity row)", () => {
  const line = readFileSync(new URL("../../../engine/dist/engine.sha256", import.meta.url), "utf8")
    .split("\n")
    .find((row) => row.endsWith("  emscripten-module.wasm"));
  assert.equal(`${engine.wasmSha256}  emscripten-module.wasm`, line, "runner engine identity");
});
