// Dev server rows: page members, the visitor API (page-data-host.yaml shapes), POST /_bp/lambda/v1/{name}, the viewer and its JSON API.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDev } from '../dist/dev/index.js';
import { DEV_PATHS } from '../dist/dev/server.js';
import { OP_TEXTS, RUN_CAPS } from '../dist/dev/texts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE = (name) => JSON.parse(readFileSync(join(ROOT, 'lambda/runner/core', name), 'utf8'));

const LAMBDA = `export function beforeWrite(event) { if (event.collection === "guarded" && event.value.no) return { refuse: "No thanks." }; }
export async function onEntry(event, bp) { if (event.collection === "notes") await bp.notify.owner({ title: "New note", text: String(event.entry.value.text) }); }
export const endpoints = {
  async go(req, bp) {
    const op = req.body && req.body.op;
    if (op === "count") return bp.data.count("votes", { countBy: "n" });
    if (op === "throw") throw new Error("boom");
    if (op === "spin") { while (true) {} }
    return { echo: req.body, visitor: req.visitor, page: req.page.url.startsWith("http://localhost:") };
  }
};`;
const STATE = { collections: { menu: { mode: 'shared', write: 'author' }, votes: 'shared', notes: {}, guarded: {}, poll: { mode: 'shared', choices: { pick: ['a', 'b'] } } } };

function project() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-dev-server-'));
  writeFileSync(join(dir, 'index.html'), '<h1>Hi</h1>');
  writeFileSync(join(dir, 'lambda.js'), LAMBDA);
  writeFileSync(join(dir, 'state.json'), JSON.stringify(STATE));
  return dir;
}

async function serve(t) {
  const dev = await createDev({ dir: project() });
  const server = await dev.listen(0);
  t.after(() => dev.close());
  return { dev, base: `http://127.0.0.1:${server.port}`, url: server.url };
}

// One request as the page's SDK sends it: X-BP-State, same-origin Origin on writes, the dev identity cookie when given.
async function send(base, { method = 'GET', path, body, cookie, headers = {}, page = true }) {
  const h = { ...(page ? { 'X-BP-State': '1', Origin: base } : {}), ...(cookie ? { Cookie: `bp-dev-v=${cookie}` } : {}), ...headers };
  const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = norm(JSON.parse(text));
  } catch {}
  return { status: res.status, location: res.headers.get('location'), cookie: res.headers.get('set-cookie'), etag: res.headers.get('etag'), body: parsed };
}

// Volatile values out: instants, 22-char public ids, ev_ ids.
function norm(v, key = '') {
  if (Array.isArray(v)) return v.map((x) => norm(x));
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x, k)]));
  if (typeof v === 'string' && ['timestamp', 'createdAt', 'updatedAt', 'at'].includes(key)) return '<t>';
  if (typeof v === 'string' && key === 'id' && /^[A-Za-z0-9_-]{22}$/.test(v)) return '<id>';
  return v;
}

const err = (status, error, code, message, extra = {}) => ({
  status, error, message, timestamp: '<t>', ...extra, result: { code: 'failed', action: status === 429 ? 'rate_limited' : status === 403 ? 'unavailable' : 'rejected', reason: message }, code,
});
const V = 'v:visitor-1';
const VID = 'v_3e00f4223834b555';
const MEMBER = `v_${createHash('sha256').update('brewpage-dev:member-1').digest('hex').slice(0, 16)}`;
const WRITTEN = { key: 'k1', id: '<id>', version: 1, createdAt: '<t>', updatedAt: '<t>' };

const ROWS = [
  ['a page navigation without bp-local', [], { path: '/', headers: { Accept: 'text/html' }, page: false }, { status: 302, location: '/?bp-local=dev', cookie: null, etag: null, body: '' }],
  ['the page with bp-local=dev', [], { path: '/?bp-local=dev', headers: { Accept: 'text/html' }, page: false }, { status: 200, location: null, cookie: null, etag: null, body: '<h1>Hi</h1>' }],
  ['lambda.js on the page origin', [], { path: '/lambda.js', page: false }, { status: 404, location: null, cookie: null, etag: null, body: 'Not found' }],
  ['state.json on the page origin', [], { path: '/state.json', page: false }, { status: 404, location: null, cookie: null, etag: null, body: 'Not found' }],
  ['a ping without X-BP-State', [], { path: '/_bp/state/v1', page: false }, { status: 403, location: null, cookie: null, etag: null, body: err(403, 'Forbidden', 'STATE_CROSS_ORIGIN', 'Page data can be used only from the page itself.') }],
  ['the first ping POST', [], { method: 'POST', path: '/_bp/state/v1' }, { status: 200, location: null, cookie: 'bp-dev-v=v:visitor-1; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000', etag: null, body: { v: 1, visitor: true, storageMaxBytes: 16384, role: 'visitor', statsEvery: 5, identity: 'anonymous', saved: false } }],
  ['a save without the visitor cookie', [], { method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '{"text":"hi"}' }, { status: 403, location: null, cookie: null, etag: null, body: err(403, 'Forbidden', 'STATE_COOKIE_REQUIRED', 'Saving is not available on this page right now.') }],
  ['a visitor save', [], { method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '{"text":"hi"}', cookie: V }, { status: 200, location: null, cookie: `bp-dev-v=${V}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000`, etag: '"1"', body: WRITTEN }],
  ['a save into an author list', [], { method: 'PUT', path: '/_bp/state/v1/menu/k1', body: '{}', cookie: V }, { status: 403, location: null, cookie: null, etag: null, body: err(403, 'Forbidden', 'STATE_MODE_FORBIDDEN', "Only the page's author can change this list.") }],
  ['a body with a byte order mark', [], { method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '﻿{}', cookie: V }, { status: 400, location: null, cookie: null, etag: null, body: err(400, 'Bad Request', 'STATE_INVALID', 'The request has a mistake: it starts with a byte order mark. Nothing was changed.') }],
  ['a save beforeWrite refuses', [], { method: 'PUT', path: '/_bp/state/v1/guarded/k1', body: '{"no":true}', cookie: V }, { status: 422, location: null, cookie: null, etag: null, body: err(422, 'Unprocessable Entity', 'STATE_REFUSED', 'No thanks.') }],
  ["the owner's own save beforeWrite refuses", [], { method: 'PUT', path: '/_bp/state/v1/guarded/k1', body: '{"no":true}', cookie: 'owner' }, { status: 422, location: null, cookie: null, etag: null, body: err(422, 'Unprocessable Entity', 'STATE_REFUSED', 'No thanks.') }],
  ['a stale If-Match', [{ method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '1', cookie: V }], { method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '2', cookie: V, headers: { 'If-Match': '"7"' } }, { status: 409, location: null, cookie: null, etag: null, body: err(409, 'Conflict', 'STATE_CONFLICT', 'This entry changed since you read it. Read it again, then save.') }],
  ['own entries of a private list', [{ method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '{"text":5.0}', cookie: V }, { method: 'PUT', path: '/_bp/state/v1/notes/k2', body: '{}', cookie: 'v:visitor-2' }], { path: '/_bp/state/v1/notes', cookie: V }, { status: 200, location: null, cookie: null, etag: null, body: { items: [{ key: 'k1', id: '<id>', value: { text: 5 }, version: 1, mine: true, createdAt: '<t>', updatedAt: '<t>' }], next: null } }],
  ['the owner all-view', [{ method: 'PUT', path: '/_bp/state/v1/notes/k1', body: '{}', cookie: V }], { path: '/_bp/state/v1/notes?scope=all', cookie: 'owner' }, { status: 200, location: null, cookie: null, etag: null, body: { items: [{ key: 'k1', id: '<id>', value: {}, version: 1, mine: false, visitor: VID.slice(2, 8), createdAt: '<t>', updatedAt: '<t>' }], next: null, role: 'owner' } }],
  ['totals by declared choices', [{ method: 'PUT', path: '/_bp/state/v1/poll/k1', body: '{"pick":"a"}', cookie: V }, { method: 'PUT', path: '/_bp/state/v1/poll/k1', body: '{"pick":"z"}', cookie: 'v:visitor-2' }], { path: '/_bp/state/v1/poll/_stats?countBy=pick', cookie: V }, { status: 200, location: null, cookie: null, etag: null, body: { count: 2, scope: 'all', countBy: { field: 'pick', counts: { a: 1, b: 0, other: 1 } } } }],
  ['an endpoint answer', [], { method: 'POST', path: '/_bp/lambda/v1/go', body: '{"x":1}', cookie: V }, { status: 200, location: null, cookie: null, etag: null, body: { echo: { x: 1 }, visitor: { id: VID, signedIn: false, role: null }, page: true } }],
  ['an endpoint of a signed-in visitor', [], { method: 'POST', path: '/_bp/lambda/v1/go', cookie: 'm:member-1' }, { status: 200, location: null, cookie: null, etag: null, body: { echo: null, visitor: { id: MEMBER, signedIn: true, role: null }, page: true } }],
  ['an unknown endpoint', [], { method: 'POST', path: '/_bp/lambda/v1/nope', cookie: V }, { status: 404, location: null, cookie: null, etag: null, body: err(404, 'Not Found', 'STATE_UNAVAILABLE', 'Saving is not available on this page right now.') }],
  ['an endpoint that throws', [], { method: 'POST', path: '/_bp/lambda/v1/go', body: '{"op":"throw"}', cookie: V }, { status: 502, location: null, cookie: null, etag: null, body: err(502, 'Bad Gateway', 'LAMBDA_FAILED', "The page's server code could not answer this request.") }],
  ['an endpoint over its CPU limit', [], { method: 'POST', path: '/_bp/lambda/v1/go', body: '{"op":"spin"}', cookie: V }, { status: 504, location: null, cookie: null, etag: null, body: err(504, 'Gateway Timeout', 'LAMBDA_TIMEOUT', "The page's server code took too long to answer.") }],
  ['an endpoint body that is not JSON', [], { method: 'POST', path: '/_bp/lambda/v1/go', body: '{x', cookie: V }, { status: 400, location: null, cookie: null, etag: null, body: err(400, 'Bad Request', 'STATE_INVALID', 'The request has a mistake: it is not valid JSON. Nothing was changed.') }],
  ['an endpoint body over 16 KiB', [], { method: 'POST', path: '/_bp/lambda/v1/go', body: `"${'x'.repeat(16400)}"`, cookie: V }, { status: 413, location: null, cookie: null, etag: null, body: err(413, 'Payload Too Large', 'STATE_TOO_LARGE', 'This is too big to save in one entry. Make it shorter.') }],
  ['an endpoint call from another origin', [], { method: 'POST', path: '/_bp/lambda/v1/go', cookie: V, headers: { Origin: 'https://evil.example' } }, { status: 403, location: null, cookie: null, etag: null, body: err(403, 'Forbidden', 'STATE_CROSS_ORIGIN', 'Page data can be used only from the page itself.') }],
  ['countBy over numbers as written (B3)', ['{"n":5.0}', '{"n":5}', '{"n":5.00}', '{"n":1.50e1}', '{"n":"5"}'].map((body, i) => ({ method: 'PUT', path: `/_bp/state/v1/votes/k${i}`, body, cookie: V })), { method: 'POST', path: '/_bp/lambda/v1/go', body: '{"op":"count"}', cookie: V }, { status: 200, location: null, cookie: null, etag: null, body: { count: 5, by: { 5: 2, '5.0': 1, '5.00': 1, '15.0': 1 } } }],
];

for (const [name, setup, request, expected] of ROWS) {
  test(`GIVEN the dev server WHEN ${name} THEN the answer is the server's`, async (t) => {
    const { base } = await serve(t);
    for (const step of setup) assert.equal((await send(base, step)).status, 200, `setup ${step.path}`);
    assert.deepEqual(await send(base, request), expected, name);
  });
}

test('GIVEN the dev server WHEN one visitor calls an endpoint 21 times in an hour THEN the 21st is 429 rate_limited (lambda-run-visitor 20/h)', async (t) => {
  const { base } = await serve(t);
  const statuses = [];
  for (let i = 0; i < 21; i++) statuses.push((await send(base, { method: 'POST', path: '/_bp/lambda/v1/go', cookie: V })).status);
  const last = await send(base, { method: 'POST', path: '/_bp/lambda/v1/go', cookie: 'v:visitor-2' });
  assert.deepEqual({ statuses, other: last.status }, { statuses: [...Array(20).fill(200), 429], other: 200 }, 'per-visitor bucket');
});

test('GIVEN the viewer JSON API WHEN an assistant saves, comments, calls, switches to owner and resets THEN each answer and the state are exact', async (t) => {
  const { base, url } = await serve(t);
  const api = async (path, body) => send(base, body === undefined ? { path: `/_bp/dev/api/${path}`, page: false } : { method: 'POST', path: `/_bp/dev/api/${path}`, body: JSON.stringify(body), page: false, headers: { 'Content-Type': 'application/json' } });
  const out = {
    viewer: (await send(base, { path: '/_bp/dev/', page: false })).body.includes('<title>Brew Lambda dev</title>'),
    state: (await api('state')).body,
    entry: (await api('entry', { list: 'notes', key: 'n1', value: { text: 'Ada' } })).body,
    refused: (await api('entry', { list: 'guarded', value: { no: 1 } })).body.code,
    comment: (await api('comment', { text: ' Nice page ' })).body,
    call: (await api('call', { name: 'go', body: { a: 1 }, as: { name: 'member-1', signedIn: true } })).body,
    notices: (await api('notices')).body,
    entries: (await api('entries')).body,
    site: (await api('site')).body,
    runs: (await api('runs')).body.map((r) => `${r.handler}:${r.outcome}`),
    as: await api('as', { visitor: 'owner' }),
    reset: (await api('reset', {})).body,
    after: (await api('entries')).body,
  };
  assert.deepEqual(out, {
    viewer: true,
    state: { page: { url, kind: 'html' }, handlers: ['onEntry', 'beforeWrite'], endpoints: ['go'], as: V },
    entry: { id: '<id>', key: 'n1', version: 1 },
    refused: 'STATE_REFUSED',
    comment: { id: '<id>', parentId: null, author: 'visitor', authorName: null, text: 'Nice page', createdAt: '<t>' },
    call: { echo: { a: 1 }, visitor: { id: MEMBER, signedIn: true, role: null }, page: true },
    notices: [{ title: 'New note', text: 'Ada' }],
    entries: { guarded: [], menu: [], notes: [{ id: '<id>', key: 'n1', value: { text: 'Ada' }, visitor: VID, createdAt: '<t>', updatedAt: '<t>', version: 1 }], poll: [], votes: [] },
    site: { members: [{ path: 'index.html', contentType: 'text/html', sizeBytes: 11 }], excluded: [{ path: 'lambda.js', reason: 'server code, published as the lambda field' }, { path: 'state.json', reason: 'Page data settings, published as the state field' }] },
    runs: ['beforeWrite:ok', 'onEntry:ok', 'beforeWrite:ok', 'go:ok'],
    as: { status: 200, location: null, cookie: 'bp-dev-v=owner; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000', etag: null, body: { as: 'owner' } },
    reset: { reset: true },
    after: { guarded: [], menu: [], notes: [], poll: [], votes: [] },
  }, 'viewer API');
});

// A page without `signIn`: no sign-in route answers; only the viewer switch sets who the page is.
const SWITCH_ROWS = [
  ['the page starts a sign-in', { method: 'POST', path: '/_bp/state/v1/_account/start', cookie: V, headers: { 'X-BP-Return': '/' } }, { status: 404, code: 'STATE_UNAVAILABLE' }],
  ['the page exchanges a sign-in code', { method: 'POST', path: '/_bp/state/v1/_account', cookie: V, headers: { 'X-BP-Code': 'x'.repeat(43) } }, { status: 404, code: 'STATE_UNAVAILABLE' }],
  ['the page claims progress', { method: 'POST', path: '/_bp/state/v1/_account/claim', cookie: V }, { status: 404, code: 'STATE_UNAVAILABLE' }],
  ['a browser opens the picker', { path: '/_bp/dev/sign-in', page: false }, { status: 404, code: 'STATE_UNAVAILABLE' }],
  ['a browser opens the old sign-in page', { path: '/_bp/dev/signin?return=%2F', page: false }, { status: 404, code: 'STATE_UNAVAILABLE' }],
];
for (const [name, request, expected] of SWITCH_ROWS) {
  test(`GIVEN the dev server WHEN ${name} THEN it is unavailable and sets no identity`, async (t) => {
    const { base } = await serve(t);
    const r = await send(base, request);
    assert.deepEqual({ status: r.status, code: r.body.code, cookie: r.cookie, location: r.location }, { ...expected, cookie: null, location: null }, name);
  });
}

test('GIVEN the viewer visitor switch WHEN it picks a signed-in visitor, then the owner THEN the page ping reports each', async (t) => {
  const { base } = await serve(t);
  const as = async (visitor) => {
    const r = await send(base, { method: 'POST', path: '/_bp/dev/api/as', body: JSON.stringify({ visitor }), page: false, headers: { 'Content-Type': 'application/json' } });
    const cookie = r.cookie.split(';')[0].slice('bp-dev-v='.length);
    const ping = (await send(base, { path: '/_bp/state/v1', cookie })).body;
    return { cookie, role: ping.role, identity: ping.identity };
  };
  assert.deepEqual(
    { member: await as({ name: 'member-1', signedIn: true }), owner: await as('owner') },
    { member: { cookie: 'm:member-1', role: 'visitor', identity: 'account' }, owner: { cookie: 'owner', role: 'owner', identity: 'anonymous' } },
    'switch -> ping',
  );
});

test('GIVEN the dev paths for F1 WHEN read THEN they are the published page paths of spec 05', () => {
  assert.deepEqual(DEV_PATHS, { state: '/_bp/state/v1', lambda: '/_bp/lambda/v1/', viewer: '/_bp/dev/', api: '/_bp/dev/api/', signIn: '/_bp/dev/sign-in' }, 'F1 targets these same-origin paths');
});

test('GIVEN the synced core WHEN the dev runtime texts and caps are read THEN they are the core tables, never a copy', () => {
  assert.deepEqual({ texts: OP_TEXTS, caps: RUN_CAPS }, { texts: CORE('texts.json').ops.texts, caps: CORE('limits.json').opCaps }, 'texts.ts reads core texts.json ops and limits.json opCaps');
});
