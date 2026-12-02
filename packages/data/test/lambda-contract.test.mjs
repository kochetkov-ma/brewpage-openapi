// Contract corpus of brewpage-app (synced with the core): every run row on createDev, normalized as the server IT normalizes it.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDev } from '../dist/dev/index.js';

const CONTRACT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'lambda/runner/core/test/contract');
const CORPUS = JSON.parse(readFileSync(join(CONTRACT, 'corpus.json'), 'utf8'));
const IDS = [...Array.from({ length: 24 }, (_, i) => `I${i}`), ...Array.from({ length: 8 }, (_, i) => `B${i + 1}`), ...Array.from({ length: 11 }, (_, i) => `P${i + 1}`)];
const RUN_ROWS = CORPUS.rows.filter((row) => row.class !== 'witness');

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

async function step(dev, s) {
  try {
    if (s.call !== undefined) return { ok: await dev.call(s.call, Object.hasOwn(s, 'body') ? s.body : null) };
    await dev.entry(s.save, s.value, { key: s.key });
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
    dev = await createDev({ dir: folder(row), source: source(row), state: row.state ?? {}, fetch: TARGET });
  } catch (e) {
    if (e?.name !== 'DevError') throw e;
    return { publishError: refusal(e).error };
  }
  try {
    const answers = [];
    for (const s of row.steps) answers.push(await step(dev, s));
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
test('GIVEN the contract corpus WHEN its ids are read THEN it holds every row I0-I23, B1-B8, P1-P11 and each witness has a path#name shape', () => {
  const ids = [...new Set(CORPUS.rows.map((r) => r.id))];
  const witnesses = CORPUS.rows.filter((r) => r.class === 'witness').map((r) => [r.id, r.witness.every((w) => /^[a-z].*#.+/.test(w))]);
  assert.deepEqual({ ids: ids.sort(), witnesses }, {
    ids: [...IDS].sort(),
    witnesses: ['I0', 'I10', 'I18', 'I19', 'I22', 'I23'].map((id) => [id, true]),
  }, 'one corpus row set; rows no single run shows name their proving tests');
});

for (const row of RUN_ROWS) {
  test(`GIVEN contract row ${row.id} (${row.name}) WHEN it runs on createDev THEN publish, answers, runs, data and notices equal the corpus`, async () => {
    assert.deepEqual(await observe(row), expected(row), `${row.id} ${row.name}`);
  });
}
