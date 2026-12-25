// Contract corpus of brewpage-app (synced with the core): every run row on createDev, normalized as the server IT normalizes it.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDev } from '../dist/dev/index.js';
import { identityValue } from '../dist/dev/server.js';

const CONTRACT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'lambda/runner/core/test/contract');
const CORPUS = JSON.parse(readFileSync(join(CONTRACT, 'corpus.json'), 'utf8'));
const IDS = [...Array.from({ length: 24 }, (_, i) => `I${i}`), ...Array.from({ length: 8 }, (_, i) => `B${i + 1}`), ...Array.from({ length: 11 }, (_, i) => `P${i + 1}`),
  ...Array.from({ length: 7 }, (_, i) => `S${i + 1}`)];
const RUN_ROWS = CORPUS.rows.filter((row) => row.class !== 'witness');
// Rows left out by name -> reason; any other row with a step unknown here fails.
const NOT_LOCAL = {
  'S3 files of a list with a read rule open for its readers and their uploader only': 'the local SDK has no visitor files',
};
// A row that ends at the CPU cap must not meet the wall limit first on a busy machine.
const limitsOf = (row) => ((row.runs ?? []).some((run) => run.includes(' cpu LimitError')) ? { entry: { wallMs: 60000 } } : undefined);
const nameOf = (row) => `${row.id} ${row.name}`;

// Corpus rule `fetch`: *.lambda-test.net answers as the server IT's TLS target; nothing else is stubbed.
const TARGET = new Proxy({}, {
  get(_, url) {
    if (typeof url !== 'string' || !URL.canParse(url) || !new URL(url).hostname.endsWith('.lambda-test.net')) return undefined;
    return (req) => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: new URL(url).pathname === '/echo' ? `${req.method} ${req.body ?? ''}` : 'ok' });
  },
});

function source(row) {
  const text = row.lambdaFile !== undefined ? readFileSync(join(CONTRACT, row.lambdaFile), 'utf8')
    : row.endpoint !== undefined ? CORPUS.templates.probe.replace('{body}', () => row.endpoint) : row.lambda;
  return Object.entries(row.repeat ?? {}).reduce((s, [name, { unit, times }]) => s.replace(`{${name}}`, () => unit.repeat(times)), text);
}

function folder(row) {
  const dir = mkdtempSync(join(tmpdir(), 'bp-contract-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Contract</title><h1>Contract</h1>');
  for (const [path, text] of Object.entries(row.files ?? {})) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const refusal = (e) => ({ error: { status: e.status, code: e.serverCode, message: e.message } });
const line = (row) => (r) => ((row.cut ?? []).includes(r.outcome) ? `${r.trigger}/${r.handler} cut -`
  : `${r.trigger}/${r.handler} ${r.outcome} ${r.error === null ? '-' : `${r.error.name}: ${r.error.message}`.split('\n')[0]}`);
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// A request of [visitor]'s browser to the dev server: the body told as the corpus states it, or the refusal.
async function send(dev, visitor, method, path, body, told) {
  const { port } = await dev.listen(0);
  const Origin = `http://127.0.0.1:${port}`;
  const res = await fetch(Origin + path, { method, body, headers: { 'X-BP-State': '1', Origin, Cookie: `bp-dev-v=${identityValue(visitor)}` } });
  const answer = await res.json();
  return res.ok ? { ok: told(answer) } : { error: { status: answer.status, code: answer.code, message: answer.message } };
}

// [browsers]: who each `as` is now, a guest of their own until signed in; steps without `as` share one guest.
async function step(dev, s, browsers) {
  const visitor = browsers.get(s.as) ?? (s.as === undefined ? 'visitor-1' : `guest-${s.as}`);
  const read = (path, told) => send(dev, visitor, 'GET', `/_bp/state/v1/${path}`, undefined, told);
  if (s.signIn !== undefined) {
    const answer = await send(dev, visitor, 'POST', '/_bp/dev/api/sign-in', JSON.stringify({ user: s.signIn }), (a) => ({ role: a.role, nickname: a.user.nickname }));
    if (answer.ok !== undefined) browsers.set(s.as, { user: s.signIn });
    return answer;
  }
  if (s.list !== undefined) return read(s.list, (a) => a.items.map((e) => e.key).sort());
  if (s.get !== undefined) return read(`${s.get}/${s.key}`, (a) => a.value);
  if (s.count !== undefined) return read(`${s.count}/_stats?countBy=${s.by}`, (a) => a);
  try {
    if (s.call !== undefined) return { ok: await dev.call(s.call, Object.hasOwn(s, 'body') ? s.body : null, { as: visitor }) };
    assert.notEqual(s.save, undefined, `unknown corpus step ${JSON.stringify(s)}`);
    await dev.entry(s.save, s.value, { key: s.key, as: visitor });
    return 'ok';
  } catch (e) {
    if (e?.name !== 'DevError') throw e;
    return refusal(e);
  }
}

// What a row compares: the publish refusal, or each step's answer, then runs, the named lists and notices.
async function observe(row) {
  let dev;
  try {
    dev = await createDev({ dir: folder(row), source: source(row), state: row.state ?? {}, users: row.users?.map((u) => ({ ...u, nickname: u.name })), fetch: TARGET, limits: limitsOf(row) });
  } catch (e) {
    if (e?.name !== 'DevError') throw e;
    return { publishError: refusal(e).error };
  }
  try {
    const answers = [];
    const browsers = new Map();
    for (const s of row.steps) answers.push(await step(dev, s, browsers));
    return {
      answers,
      runs: dev.runs().map(line(row)),
      data: Object.fromEntries(Object.keys(row.data ?? {}).map((list) => [list,
        dev.data.list(list).map((e) => ({ key: e.key, value: e.value, by: e.visitor === null ? 'lambda' : 'visitor' })).sort(byKey)])),
      notices: dev.notices().map(({ title, text }) => ({ title, text })),
    };
  } finally {
    await dev.close();
  }
}

const expected = (row) => (row.publishError !== undefined ? { publishError: row.publishError } : {
  answers: row.steps.map((s) => s.answer), runs: row.runs ?? [], data: row.data ?? {}, notices: row.notices ?? [],
});

// Witness names are checked against the test files by brewpage-app LambdaContractIntegrationTest; this package has no app checkout.
test('GIVEN the contract corpus WHEN its ids are read THEN it holds every row I0-I23, B1-B8, P1-P11, S1-S7, each row left out here, and each witness has a path#name shape', () => {
  const ids = [...new Set(CORPUS.rows.map((r) => r.id))];
  const witnesses = CORPUS.rows.filter((r) => r.class === 'witness').map((r) => [r.id, r.witness.every((w) => /^[a-z].*#.+/.test(w))]);
  const leftOut = RUN_ROWS.map(nameOf).filter((name) => Object.hasOwn(NOT_LOCAL, name));
  assert.deepEqual({ ids: ids.sort(), leftOut, witnesses }, {
    ids: [...IDS].sort(),
    leftOut: Object.keys(NOT_LOCAL),
    witnesses: ['I0', 'I10', 'I18', 'I19', 'I22', 'I23'].map((id) => [id, true]),
  }, 'one corpus row set; rows no single run shows name their proving tests');
});

for (const row of RUN_ROWS) {
  test(`GIVEN contract row ${row.id} (${row.name}) WHEN it runs on createDev THEN publish, answers, runs, data and notices equal the corpus`, { skip: NOT_LOCAL[nameOf(row)] }, async () => {
    assert.deepEqual(await observe(row), expected(row), nameOf(row));
  });
}
