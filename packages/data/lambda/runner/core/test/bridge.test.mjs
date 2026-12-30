import { test } from "node:test";
import assert from "node:assert/strict";
import { check, limitsFor, startRun } from "../index.mjs";
import { endpoint, engine, run, summary } from "./support.mjs";

const request = (source) => ({ source, trigger: "endpoint", entry: "go", event: { body: { n: 2 } }, limits: limitsFor("endpoint") });

test("GIVEN parallel and then sequential ops WHEN the backend steps the run THEN each answer lists exactly the waiting calls (01-runtime wire)", async () => {
  const run = await startRun(engine, request(endpoint(`
    const [a, r] = await Promise.all([bp.data.get('a', 'k'), fetch('https://api.example/x')]);
    const v = (await r.json()).v;
    await bp.notify.owner({ title: 't', text: a.n + ' ' + v });
    return { sum: a.n + v + req.body.n };`)));
  const first = run.answer;
  const second = run.step([
    { id: 1, ok: { n: 1 } },
    { id: 2, ok: { status: 200, statusText: "OK", headers: [["content-type", "application/json"]], url: "https://api.example/x", redirected: false, body: '{"v":2}' } },
  ]);
  const last = run.step([{ id: 3, ok: { sent: true } }]);
  assert.deepEqual(
    { first, second, last: { ...last, done: summary(last.done) } },
    {
      first: { calls: [
        { id: 1, op: "data.get", args: { list: "a", key: "k" } },
        { id: 2, op: "fetch", args: { url: "https://api.example/x", method: "GET", headers: [], redirect: "follow" } },
      ] },
      second: { calls: [{ id: 3, op: "notify.owner", args: { message: { title: "t", text: "1 2" } } }] },
      last: { done: { outcome: "ok", result: { sum: 5 }, error: null } },
    },
    "Promise.all travels in one answer; the next step resumes the run",
  );
});

test("GIVEN a waiting run WHEN the backend steps it wrongly THEN step refuses before touching the engine", async () => {
  const run = await startRun(engine, request(endpoint("return await bp.data.get('a', 'k');")));
  const refusals = [];
  for (const results of [[], [{ id: 2, ok: 1 }], [{ id: 1, ok: 1 }, { id: 1, ok: 1 }], [{ id: 1 }], [{ id: 1, ok: 1, error: { code: "x", message: "y" } }]]) {
    try {
      run.step(results);
    } catch (e) {
      refusals.push(`${e.name}: ${e.message}`);
    }
  }
  const done = run.step([{ id: 1, ok: "v" }]).done;
  try {
    run.step([]);
  } catch (e) {
    refusals.push(`${e.name}: ${e.message}`);
  }
  assert.deepEqual(
    { refusals, done: summary(done) },
    {
      refusals: [...Array(5).fill("TypeError: results must answer every waiting call exactly once with ok or error"), "Error: run is finished"],
      done: { outcome: "ok", result: "v", error: null },
    },
    "protocol errors are host exceptions (E2 answers 400/410), the run itself stays intact",
  );
});

// Op answers and refusals as the guest sees them (d2 LambdaError codes).
const ANSWERS = [
  ["bp.* error", "try { await bp.data.create('slots', 'a', {}); } catch (e) { return [e.name, e.code, e.message, e instanceof Error]; }",
    { "data.create": { error: { code: "conflict", message: "taken" } } }, ["LambdaError", "conflict", "taken", true]],
  ["fetch error", "try { await fetch('http://10.0.0.5/'); } catch (e) { return [e.name, e.code, e.message]; }",
    { fetch: { error: { code: "refused", message: "fetch refused: http://10.0.0.5/ is not a public https:// address. Only public https:// URLs work." } } },
    ["TypeError", "refused", "fetch refused: http://10.0.0.5/ is not a public https:// address. Only public https:// URLs work."]],
  ["unknown backend code", "try { await bp.site.list(); } catch (e) { return [e.code, e.message]; }", { "site.list": { error: { code: "Bad Code", message: "x" } } }, ["unavailable", "x"]],
  ["answer over 1 MiB", "try { await bp.account.read({ type: 'html', namespace: 'n', id: 'i' }); } catch (e) { return [e.code, e.message]; }",
    { "account.read": { text: "x".repeat(1 << 20) } }, ["too_large", "The answer is larger than 1048576 bytes."]],
  ["arguments over 1 MiB", "try { await bp.site.write('a.txt', 'x'.repeat(1 << 20)); } catch (e) { return [e.code, e.message]; }", {}, ["too_large", "The call's arguments are larger than 1048576 bytes."]],
  ["account data handle", "return await bp.account.data({ type: 'html', namespace: 'n', id: 'i' }).count('votes', { countBy: 'pick' });", { "account.data.count": { count: 3 } }, { count: 3 }],
  ["top-level call refused while loading", "return await globalThis.early;", {}, "bp.* and fetch calls are not available while lambda.js loads; call them inside a handler."],
];

for (const [name, body, answers, result] of ANSWERS) {
  test(`GIVEN ${name} WHEN the handler awaits it THEN the guest sees the exact value`, async () => {
    const source = name.startsWith("top-level") ? `globalThis.early = fetch('https://a.example/').catch((e) => e.message);\n${endpoint(body)}` : endpoint(body);
    const { done } = await run(source, { answers });
    assert.deepEqual(summary(done), { outcome: "ok", result, error: null }, `op answer: ${name}`);
  });
}

test("GIVEN more calls in flight than the cap or calls left unawaited WHEN the run ends THEN the cap names itself and the log says what did not run", async () => {
  const capped = await run(endpoint("const p = []; for (let i = 0; i < 9; i++) p.push(bp.data.get('l', String(i))); await Promise.all(p);"));
  const floating = await run(endpoint("bp.notify.owner({ title: 'a' }); return 1;"));
  assert.deepEqual(
    [capped, floating].map(({ done, ops }) => ({ ...summary(done), logs: done.logs, ops: ops.length })),
    [
      { outcome: "threw", result: null, error: "TypeError: Too many bp.* and fetch calls waiting at once (limit 8); await some before starting more.", logs: [{ level: "warn", text: "8 bp.* or fetch calls were still waiting when the handler returned; they did not run. Use await." }], ops: 0 },
      { outcome: "ok", result: 1, error: null, logs: [{ level: "warn", text: "1 bp.* or fetch calls were still waiting when the handler returned; they did not run. Use await." }], ops: 0 },
    ],
    "pendingCalls is a catchable TypeError; floating calls never execute",
  );
});

// Each trigger calls its export with the event; only sync triggers return a result.
const TRIGGERS = [
  ["entry", "export async function onEntry(event, bp) { console.log(event.collection, event.entry.value.name); return 'ignored'; }", { collection: "orders", entry: { value: { name: "Ana" } } },
    { outcome: "ok", result: null, error: null, logs: [{ level: "log", text: "orders Ana" }] }],
  ["comment", "export function onEntry() {}", { comment: { text: "hi" } },
    { outcome: "threw", result: null, error: "TypeError: lambda.js has no onComment handler.", logs: [] }],
  ["before_write", "export function beforeWrite(event) { return { value: { ...event.value, email: event.value.email.trim().toLowerCase() } }; }", { value: { email: " Ana@Example.org " } },
    { outcome: "ok", result: { value: { email: "ana@example.org" } }, error: null, logs: [] }],
  ["sign_in", "export function onSignIn(event) { return event.visitor.nickname === 'Ana' ? { role: 'teacher' } : { refuse: 'Ask your teacher.' }; }", { visitor: { nickname: "Ana" } },
    { outcome: "ok", result: { role: "teacher" }, error: null, logs: [] }],
  ["endpoint", "export const endpoints = { other() {} };", { body: null },
    { outcome: "threw", result: null, error: "TypeError: lambda.js has no endpoint go in export const endpoints.", logs: [] }],
];

for (const [trigger, source, event, expected] of TRIGGERS) {
  test(`GIVEN trigger ${trigger} WHEN the run starts THEN its export gets the event`, async () => {
    const { done } = await run(source, { trigger, event });
    assert.deepEqual({ ...summary(done), logs: done.logs }, expected, `trigger ${trigger}`);
  });
}

// The host lets in on null and {} only: a return JSON cannot carry must not turn into one of them.
const SIGN_IN_RETURNS = [
  ["", null],
  ["null", null],
  ["{}", {}],
  ["{ role: null }", { role: null }],
  ["NaN", false],
  ["() => {}", false],
  ["Symbol('no')", false],
  ["new Error('no')", false],
  ["new Map([['refuse', 'no']])", false],
  ["{ refuse: undefined }", { refuse: false }],
  ["{ role: NaN }", { role: false }],
];

test("GIVEN a return of onSignIn WHEN the run ends THEN only nothing and an empty object read as allowed", async () => {
  const seen = [];
  for (const [value] of SIGN_IN_RETURNS) {
    const { done } = await run(`export function onSignIn() { return ${value}; }`, { trigger: "sign_in", event: {} });
    seen.push([value, done.outcome, done.result]);
  }
  assert.deepEqual(seen, SIGN_IN_RETURNS.map(([value, result]) => [value, "ok", result]), "value returned, outcome, result given to the host");
});

// Publish check (A1, A2, S-10): exports or the exact refusal with its position.
const CHECKS = [
  ["export function onEntry() {}\nexport const beforeWrite = async () => {};\nexport const endpoints = { book() {}, cancel_2: async () => {} };", { exports: { handlers: ["onEntry", "beforeWrite"], endpoints: ["book", "cancel_2"] } }],
  ["export function onSignIn() {}", { exports: { handlers: ["onSignIn"], endpoints: [] } }],
  ["export const x = ;", { syntaxError: { message: "unexpected token in expression: ';'", line: 1, column: 18 } }],
  ["export function onEntry() {}\n\nthrow new Error('top');", { error: { outcome: "threw", name: "Error", message: "top", stack: "    at <anonymous> (lambda.js:3:11)\n", line: 3, column: 11 } }],
  ["export const endpoints = { a() {}, b() {}, c() {} };", { error: { outcome: "threw", name: "TypeError", message: "endpoints has 3 keys; at most 2 are allowed.", stack: "", line: null, column: null } }],
  ["export const endpoints = { Book() {} };", { error: { outcome: "threw", name: "TypeError", message: 'Endpoint name "Book" is not allowed: use a letter a-z first, then letters, digits or _, at most 32 characters.', stack: "", line: null, column: null } }],
  ["export const endpoints = { book: 1 };", { error: { outcome: "threw", name: "TypeError", message: "endpoints.book must be a function.", stack: "", line: null, column: null } }],
  ["export const onEntry = 1;", { error: { outcome: "threw", name: "TypeError", message: "onEntry must be a function.", stack: "", line: null, column: null } }],
  ["export const x = 1;", { error: { outcome: "threw", name: "TypeError", message: "lambda.js exports no handler: export onEntry, onComment, beforeWrite, onSignIn or endpoints.", stack: "", line: null, column: null } }],
  ["import x from 'y';\nexport function onEntry() {}", { error: { outcome: "threw", name: "TypeError", message: "import is not available: Brew Lambda has no modules; use fetch() and bp.*.", stack: "", line: null, column: null } }],
  ["await fetch('https://a.example/');\nexport function onEntry() {}", { error: { outcome: "threw", name: "TypeError", message: "bp.* and fetch calls are not available while lambda.js loads; call them inside a handler.", stack: "", line: null, column: null } }],
  ["for (;;) {}\nexport function onEntry() {}", { error: { outcome: "cpu", name: "LimitError", message: "Run stopped: CPU limit reached (9600 ticks). Look for an endless loop or do less work per run.", stack: "    at <anonymous> (lambda.js:1:1)\n", line: 1, column: 1 } }],
  [`export function onEntry() {} //${"x".repeat(32768)}`, { error: { outcome: "threw", name: "RangeError", message: "lambda.js is larger than 32768 bytes.", stack: "", line: null, column: null } }],
];

for (const [source, expected] of CHECKS) {
  test(`GIVEN ${JSON.stringify(source.slice(0, 60))} WHEN checked at publish THEN the answer is exact`, async () => {
    const limits = { ...limitsFor("endpoint"), wallMs: 60000 };
    assert.deepEqual(await check(engine, { source, limits }), expected, "publish check answer (wall lifted so ticks decide on a loaded host)");
  });
}

test("GIVEN malformed run requests WHEN a run starts THEN each is refused as a protocol error", async () => {
  const base = request("export const endpoints = { go() {} };");
  const bad = [{ ...base, source: 1 }, { ...base, trigger: "cron" }, { ...base, entry: "Go" }, { ...base, trigger: "entry", entry: "onComment" }, { ...base, limits: { ...base.limits, ticks: -1 } }];
  const refusals = [];
  for (const r of bad) await startRun(engine, r).catch((e) => refusals.push(`${e.name}: ${e.message}`));
  assert.deepEqual(
    refusals,
    [
      "TypeError: source must be a string",
      "TypeError: trigger must be one of entry, comment, before_write, sign_in, endpoint",
      "TypeError: endpoint entry must be an endpoint name",
      "TypeError: entry for entry must be onEntry",
      "TypeError: limits.ticks must be a non-negative integer",
    ],
    "request validation",
  );
});
