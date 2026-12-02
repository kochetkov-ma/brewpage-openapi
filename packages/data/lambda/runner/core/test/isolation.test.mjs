import { test } from "node:test";
import assert from "node:assert/strict";
import { endpoint, run, summary } from "./support.mjs";

const SHAPE = "invalid_argument The call's arguments must be plain JSON nested at most 64 levels deep, with member names of at most 10000 characters.";
const PENDING = "too_large The calls waiting at once carry more than 1048576 bytes of arguments; await some before starting more.";
const nested = (levels) => `let v = []; for (let i = 0; i < ${levels}; i++) v = [v];`;
const sendSet = "try { await bp.data.set('l', 'k', v); return 'sent'; } catch (e) { return e.code + ' ' + e.message; }";

// a-security-1: op arguments the backend wire cannot carry are refused in the guest before they cross (args at depth 1).
const ARGS = [
  ["a value 64 levels deep", `${nested(62)} ${sendSet}`, "sent", 1],
  ["a value 65 levels deep", `${nested(63)} ${sendSet}`, SHAPE, 0],
  ["a value 600 levels deep", `${nested(600)} ${sendSet}`, SHAPE, 0],
  ["a member name of 10000 chars", `const v = { ['n'.repeat(10000)]: 1 }; ${sendSet}`, "sent", 1],
  ["a member name of 10001 chars", `const v = { a: [{ ['n'.repeat(10001)]: 1 }] }; ${sendSet}`, SHAPE, 0],
];

for (const [name, body, result, sent] of ARGS) {
  test(`GIVEN ${name} in op arguments WHEN the guest calls bp.data.set THEN it is ${sent ? "sent" : "refused invalid_argument in the guest"}`, async () => {
    const { done, ops } = await run(endpoint(body));
    assert.deepEqual({ done: summary(done), sent: ops.length }, { done: { outcome: "ok", result, error: null }, sent }, `op argument shape: ${name}`);
  });
}

test("GIVEN three 512 KiB argument calls at once WHEN the guest awaits them THEN calls past 1 MiB of pending arguments are refused too_large (a-arch-1)", async () => {
  const body = `const k = 'k'.repeat(524267);
    const r = await Promise.allSettled([0, 1, 2].map(() => bp.data.get('l', k)));
    return r.map((x) => (x.status === 'fulfilled' ? 'ok' : x.reason.code + ' ' + x.reason.message));`;
  const { done, ops } = await run(endpoint(body));
  assert.deepEqual({ done: summary(done), sent: ops.length }, { done: { outcome: "ok", result: ["ok", "ok", PENDING], error: null }, sent: 2 },
    "one {calls} answer carries at most pendingArgsMaxBytes of arguments");
});

test("GIVEN a guest that installs Error.prepareStackTrace WHEN host and prelude code throw THEN no hook runs and no function object reaches it (a-security-2)", async () => {
  const body = `let hooked = 0; let fns = 0;
    Error.prepareStackTrace = (e, sites) => { hooked++; for (const s of sites) if (typeof s.getFunction() === 'function') fns++; return 'hooked'; };
    const stacks = await Promise.all(Array.from({ length: 9 }, (_, i) => bp.data.get('l', 'k' + i).then(() => 'ok', (e) => typeof e.stack)));
    try { new TextDecoder('nope'); } catch (e) { stacks.push(typeof e.stack); }
    const o = {}; Error.captureStackTrace(o);
    return { hooked, fns, stacks: [...new Set(stacks)], captured: typeof o.stack };`;
  const { done } = await run(endpoint(body));
  assert.deepEqual(summary(done), { outcome: "ok", result: { hooked: 0, fns: 0, stacks: ["ok", "string"], captured: "string" }, error: null },
    "CallSite objects (and getFunction) never reach the guest");
});

test("GIVEN guest code that hits each sandbox refusal WHEN the run ends THEN usage.refusals counts them per api (D11 _sandbox_refusal_total)", async () => {
  const body = `const tries = [() => eval('1'), () => new Function(''), () => (async () => {}).constructor(''), () => setTimeout('x'), () => setTimeout(() => {}),
      () => require('fs'), () => crypto.subtle, () => Intl.Collator, () => import('x')];
    for (const t of tries) { try { await t(); } catch {} }
    return 1;`;
  const { done } = await run(endpoint(body));
  assert.deepEqual({ done: summary(done), refusals: done.usage.refusals },
    { done: { outcome: "ok", result: 1, error: null }, refusals: { dynamic_code: 4, timer: 1, require: 1, crypto_subtle: 1, intl: 1, import: 1 } },
    "each refused api counted once per call");
});
