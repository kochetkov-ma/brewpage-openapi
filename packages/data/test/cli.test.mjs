// CLI rows: commands and exit codes, `dev` serving, `publish` request shapes and `dev --live` reads against a local stub API (never prod).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { publishRequest } from '../dist/dev/publish.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'dist/dev/cli.js');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const TOKEN = 'test-owner-token-1';
const LAMBDA = 'export const endpoints = { async go(req, bp) { const out = []; for (const f of [() => bp.data.get("menu", "today"), () => bp.data.list("notes").then((p) => p.items.map((i) => [i.key, i.visitor])), () => bp.comments.list().then((p) => p.items.map((c) => c.text)), () => bp.site.list(), () => bp.data.set("menu", "today", 1)]) { try { out.push(await f()); } catch (e) { out.push(e.code + ": " + e.message); } } return out; } };';

function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'bp-cli-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
}

// Local stub of the BrewPage API: records each request, answers by route.
async function stub(t, answer) {
  const seen = [];
  const server = createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(parts);
      const type = req.headers['content-type'] ?? '';
      let parsed = body.toString('utf8');
      if (type.startsWith('application/json')) parsed = JSON.parse(parsed);
      if (type.startsWith('multipart/form-data')) {
        const form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': type }, body }).formData();
        parsed = await Promise.all([...form].map(async ([k, v]) => [k, typeof v === 'string' ? v : `${v.name}:${v.type}:${Buffer.from(await v.arrayBuffer()).toString('base64')}`]));
      }
      seen.push({ method: req.method, url: req.url, token: req.headers['x-owner-token'] ?? null, type: type.split(';')[0], body: parsed });
      const [status, json] = answer(req.method, req.url);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));
  return { base: `http://127.0.0.1:${server.address().port}`, seen };
}

function run(args, { env = {}, cwd = ROOT } = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (code) => done({ code, stdout, stderr }));
  });
}

const COMMANDS = [
  ['--version', () => ({ args: ['--version'] }), { code: 0, stdout: `${VERSION}\n`, stderr: '' }],
  ['an unknown command', () => ({ args: ['deploy'] }), { code: 2, stdout: '', stderrStart: 'Unknown command deploy.' }],
  ['dev on a folder without lambda.js', (dir) => ({ args: ['dev', dir, '--port', '0'] }), { code: 3, stdout: '', stderr: (dir) => `No lambda.js in ${dir}.\n` }],
  ['publish of lambda.js with a syntax error', (dir) => (writeFileSync(join(dir, 'lambda.js'), 'export function onEntry( {'), { args: ['publish', dir], env: { BREWPAGE_OWNER_TOKEN: TOKEN } }), { code: 3, stdout: '', stderr: () => 'lambda.js line 1, column 27 has a syntax error: invalid property name\n' }],
  ['publish of lambda.js without a profile token', (dir) => (writeFileSync(join(dir, 'lambda.js'), LAMBDA), { args: ['publish', dir] }), { code: 2, stdout: '', stderr: () => 'Server code needs your free BrewPage profile: set BREWPAGE_OWNER_TOKEN to a token of the profile that publishes this page. Nothing was sent.\n' }],
  ['a re-publish with no token and no saved receipt', (dir) => (mkdirSync(join(dir, '.brewpage')), writeFileSync(join(dir, '.brewpage/publish.json'), JSON.stringify({ type: 'html', namespace: 'ns1', id: 'abcdefghij', link: 'https://abc.brewpage.app/', lambda: false })), { args: ['publish', dir] }), { code: 2, stdout: '', stderr: (dir) => `Updating https://abc.brewpage.app/ needs its owner proof: set BREWPAGE_OWNER_TOKEN, or keep the receipt of the first publish in ${join(dir, '.state/receipts.jsonl')}. Nothing was sent.\n` }],
];

for (const [name, make, expected] of COMMANDS) {
  test(`GIVEN brewpage-data WHEN ${name} THEN the exit code and output are exact and nothing is sent`, async (t) => {
    const api = await stub(t, () => [500, {}]);
    const dir = folder({ 'index.html': '<h1>Hi</h1>' });
    const { args, env = {} } = make(dir);
    const out = await run(args, { env: { BREWPAGE_URL: api.base, BREWPAGE_STATE_DIR: join(dir, '.state'), ...env } });
    const want = { code: expected.code, stdout: expected.stdout, stderr: typeof expected.stderr === 'function' ? expected.stderr(dir) : expected.stderr ?? out.stderr, requests: 0 };
    assert.deepEqual({ code: out.code, stdout: out.stdout, stderr: out.stderr, requests: api.seen.length }, want, name);
    assert.equal(out.stderr.startsWith(expected.stderrStart ?? ''), true, `stderr starts with ${expected.stderrStart}`);
  });
}

const CREATED = { link: 'https://abc.brewpage.app/', namespace: 'ns1', id: 'abcdefghij', ownerToken: TOKEN, manageUrl: 'https://brewpage.app/manage/x#k=secret', expiresAt: '2026-12-31T00:00:00Z', notices: [{ code: 'lambda-off', message: 'Server code is saved but switched off.' }] };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]);
const PUBLISH_ROWS = [
  ['an HTML page with state and lambda, public', { 'index.html': '<h1>Hi</h1>', 'lambda.js': LAMBDA, 'state.json': '{"collections":{"notes":{}}}' }, ['--public'], [
    { method: 'POST', url: '/api/html?ns=public', token: TOKEN, type: 'application/json', body: { content: '<h1>Hi</h1>', state: { collections: { notes: {} } }, lambda: LAMBDA } },
  ]],
  ['a page with signIn and fake users', { 'index.html': '<h1>Hi</h1>', 'state.json': '{"signIn":{"who":"list","roles":["teacher"],"users":"own"}}', 'users.json': '[{"name":"Ann"}]' }, [], [
    { method: 'POST', url: '/api/html', token: TOKEN, type: 'application/json', body: { content: '<h1>Hi</h1>', state: { signIn: { who: 'list', roles: ['teacher'], users: 'own' } } } },
  ]],
  ['a site without signIn that has a users.json of its own', { 'index.html': '<h1>Hi</h1>', 'users.json': '[1]' }, [], [
    { method: 'POST', url: '/api/sites', token: TOKEN, type: 'application/json', body: { files: [{ path: 'index.html', content: '<h1>Hi</h1>' }, { path: 'users.json', content: '[1]' }] } },
  ]],
  ['a text-only site', { 'index.html': '<h1>Hi</h1>', 'data/menu.json': '{"tea":2}', 'lambda.js': LAMBDA }, [], [
    { method: 'POST', url: '/api/sites', token: TOKEN, type: 'application/json', body: { files: [{ path: 'data/menu.json', content: '{"tea":2}' }, { path: 'index.html', content: '<h1>Hi</h1>' }], lambda: LAMBDA } },
  ]],
  ['a site with a binary file', { 'index.html': '<h1>Hi</h1>', 'logo.png': PNG, 'state.json': '{}' }, [], [
    { method: 'POST', url: '/api/sites', token: TOKEN, type: 'multipart/form-data', body: [['files', `index.html:text/html:${Buffer.from('<h1>Hi</h1>').toString('base64')}`], ['paths', 'index.html'], ['files', `logo.png:image/png:${PNG.toString('base64')}`], ['paths', 'logo.png'], ['state', '{}']] },
  ]],
  ['an anonymous HTML page with state, no BREWPAGE_OWNER_TOKEN (the PUT reuses the receipt token)', { 'index.html': '<h1>Hi</h1>', 'state.json': '{}' }, [], [
    { method: 'POST', url: '/api/html', token: null, type: 'application/json', body: { content: '<h1>Hi</h1>', state: {} } },
  ], {}],
];

for (const [name, files, flags, requests, tokenEnv = { BREWPAGE_OWNER_TOKEN: TOKEN }] of PUBLISH_ROWS) {
  test(`GIVEN ${name} WHEN published twice THEN one create, one PUT to the same address with owner proof, notices verbatim, receipt private`, async (t) => {
    const api = await stub(t, (method) => [method === 'POST' ? 201 : 200, method === 'POST' ? CREATED : { ...CREATED, ownerToken: undefined, manageUrl: undefined, notices: [] }]);
    const dir = folder(files);
    const env = { BREWPAGE_URL: api.base, BREWPAGE_STATE_DIR: join(dir, '.state'), ...tokenEnv };
    const first = await run(['publish', dir, ...flags], { env });
    const second = await run(['publish', dir], { env });
    const kind = requests[0].url.startsWith('/api/html') ? 'html' : 'sites';
    assert.deepEqual(
      { first, second, seen: api.seen, receipts: readFileSync(join(dir, '.state/receipts.jsonl'), 'utf8'), published: JSON.parse(readFileSync(join(dir, '.brewpage/publish.json'), 'utf8')) },
      {
        first: { code: 0, stderr: '', stdout: `notice lambda-off: Server code is saved but switched off.\nManagement link and owner token saved to ${join(dir, '.state/receipts.jsonl')} (private: never share them).\nPublished: https://abc.brewpage.app/\nRun history: the manage page, or MCP read_publication view lambda.\n` },
        second: { code: 0, stderr: '', stdout: 'Updated: https://abc.brewpage.app/\nRun history: the manage page, or MCP read_publication view lambda.\n' },
        seen: [...requests, { ...requests[0], method: 'PUT', url: `/api/${kind}/ns1/abcdefghij`, token: TOKEN }],
        receipts: `${JSON.stringify({ link: CREATED.link, manageUrl: CREATED.manageUrl, ownerToken: TOKEN, expiresAt: CREATED.expiresAt, namespace: 'ns1', id: 'abcdefghij' })}\n`,
        published: { type: kind === 'html' ? 'html' : 'site', namespace: 'ns1', id: 'abcdefghij', link: CREATED.link, lambda: 'lambda.js' in files },
      },
      name,
    );
  });
}

test('GIVEN a binary site published with lambda.js WHEN lambda.js is deleted and it is published again THEN the bundle PUT is followed by the code-only {"lambda": null} PUT', async (t) => {
  const api = await stub(t, (method) => [method === 'POST' ? 201 : 200, method === 'POST' ? CREATED : { ...CREATED, ownerToken: undefined, manageUrl: undefined, notices: [] }]);
  const dir = folder({ 'index.html': '<h1>Hi</h1>', 'logo.png': PNG, 'lambda.js': LAMBDA });
  const env = { BREWPAGE_URL: api.base, BREWPAGE_STATE_DIR: join(dir, '.state'), BREWPAGE_OWNER_TOKEN: TOKEN };
  await run(['publish', dir], { env });
  rmSync(join(dir, 'lambda.js'));
  const second = await run(['publish', dir], { env });
  assert.deepEqual(
    { second, seen: api.seen.map((r) => [r.method, r.url, r.type, r.type === 'application/json' ? r.body : r.body.map(([k]) => k)]), published: JSON.parse(readFileSync(join(dir, '.brewpage/publish.json'), 'utf8')).lambda },
    {
      second: { code: 0, stderr: '', stdout: 'Updated: https://abc.brewpage.app/\nRun history: the manage page, or MCP read_publication view lambda.\n' },
      seen: [
        ['POST', '/api/sites', 'multipart/form-data', ['files', 'paths', 'files', 'paths', 'lambda']],
        ['PUT', '/api/sites/ns1/abcdefghij', 'multipart/form-data', ['files', 'paths', 'files', 'paths']],
        ['PUT', '/api/sites/ns1/abcdefghij', 'application/json', { lambda: null }],
      ],
      published: false,
    },
    'a form cannot send null: the code goes with the code-only JSON update, never kept silently',
  );
});

test('GIVEN dev on a project with onComment and an unknown state key WHEN it starts THEN it prints both warnings after the code line', async (t) => {
  const dir = folder({ 'index.html': '<h1>Hi</h1>', 'lambda.js': 'export async function onComment(event, bp) {}', 'state.json': '{"bookings":{"mode":"shared"}}' });
  const child = spawn(process.execPath, [CLI, 'dev', dir, '--port', '0', '--memory'], { env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  t.after(() => child.kill('SIGKILL'));
  let stdout = '';
  await new Promise((found) => child.stdout.on('data', (c) => {
    stdout += c;
    if (stdout.includes('Nothing reaches BrewPage')) found();
  }));
  assert.deepEqual(stdout.split('\n').slice(2), [
    'Server code: onComment',
    'notice state-config-ignored: Unknown `state` key bookings ignored.',
    'onComment: on BrewPage it runs only where visitors can comment (public pages, else turn comments on: manage page Comments or MCP publication_settings comments); here comments are always on.',
    'Nothing reaches BrewPage; notices are printed, never sent.',
    '',
  ], 'dev start lines');
});

// Named part of a multipart body as sent on the wire: its header lines and its exact bytes.
async function sentPart(body, name) {
  const response = new Response(body);
  const boundary = response.headers.get('content-type').split('boundary=')[1];
  const raw = Buffer.from(await response.arrayBuffer()).toString('latin1');
  const parts = raw.split(`--${boundary}`).slice(1, -1).map((chunk) => chunk.slice(2, -2)).map((chunk) => {
    const at = chunk.indexOf('\r\n\r\n');
    return { headers: chunk.slice(0, at).split('\r\n'), bytes: Buffer.from(chunk.slice(at + 4), 'latin1') };
  });
  return parts.filter((part) => part.headers[0].includes(`name="${name}"`)).map(({ headers, bytes }) => ({ headers, text: bytes.toString('utf8'), size: bytes.length }));
}

const MULTIPART_CODE_ROWS = [
  ['LF line breaks', 'export function onEntry() {\n  return 1;\n}'],
  ['CRLF line breaks', 'export function onEntry() {\r\n  return 1;\r\n}'],
  ['a trailing newline and UTF-8 text', '// café\nexport function onEntry() {}\n'],
];

for (const [name, code] of MULTIPART_CODE_ROWS) {
  test(`GIVEN lambda.js with ${name} beside a binary file WHEN the multipart publish is built THEN the lambda part holds exactly its bytes`, async () => {
    const request = publishRequest({ members: new Map([['index.html', Buffer.from('<h1>Hi</h1>')], ['logo.png', PNG]]), state: null, lambda: code, removeLambda: false, previous: null, public: false, token: TOKEN });
    assert.deepEqual(await sentPart(request.body, 'lambda'), [{ headers: ['Content-Disposition: form-data; name="lambda"; filename="lambda.js"', 'Content-Type: text/javascript'], text: code, size: Buffer.byteLength(code) }],
      'FormData text fields turn line breaks into CRLF; the code must arrive as sent');
  });
}

test('GIVEN the API refuses a publish WHEN publish runs THEN the refusal text is shown as the API words it, exit 3', async (t) => {
  const api = await stub(t, () => [400, { status: 400, error: 'Bad Request', code: 'LAMBDA_INVALID', message: 'lambda.js was not accepted: endpoints has 3 keys; at most 2 are allowed.' }]);
  const dir = folder({ 'index.html': '<h1>Hi</h1>' });
  const out = await run(['publish', dir], { env: { BREWPAGE_URL: api.base, BREWPAGE_STATE_DIR: join(dir, '.state') } });
  assert.deepEqual({ ...out, requests: api.seen.map((r) => [r.method, r.url, r.token]) }, { code: 3, stdout: '', stderr: 'LAMBDA_INVALID: lambda.js was not accepted: endpoints has 3 keys; at most 2 are allowed.\n', requests: [['POST', '/api/html', null]] }, 'refusal');
});

// The real page as the stub serves it: one author entry, one visitor entry (6-hex alias), a comment and the HTML source.
const LIVE_ANSWERS = (method, url) => {
  if (url.startsWith('/api/ns1/abcdefghij/state/menu')) return [200, { items: [{ id: 'A'.repeat(22), key: 'today', value: { soup: 'tomato' }, visitor: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', version: 1, sizeBytes: 18 }], next: null }];
  if (url.startsWith('/api/ns1/abcdefghij/state/notes')) return [200, { items: [{ id: 'B'.repeat(22), key: 'n1', value: 'hi', visitor: 'a1b2c3', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', version: 1, sizeBytes: 4 }], next: null }];
  if (url.startsWith('/api/account/comments/ns1/abcdefghij')) return [200, { items: [{ id: 'C'.repeat(22), parentId: null, author: 'visitor', authorName: null, text: 'Lovely', createdAt: '2026-12-01T10:00:00Z' }, { id: 'D'.repeat(22), parentId: null, author: null, authorName: null, text: null, createdAt: '2026-12-01T10:00:00Z', deleted: true }], next: null }];
  if (url === '/api/html/ns1/abcdefghij/source') return [200, { content: '<h1>Live</h1>', format: 'html', namespace: 'ns1', id: 'abcdefghij' }];
  return [404, { code: 'NOT_FOUND', message: 'no' }];
};

test('GIVEN dev --live on a published page WHEN its endpoint reads and writes THEN reads come from the real page with owner proof and the write is refused', async (t) => {
  const api = await stub(t, LIVE_ANSWERS);
  const dir = folder({ 'index.html': '<h1>Local</h1>', 'lambda.js': LAMBDA, '.brewpage/publish.json': JSON.stringify({ type: 'html', namespace: 'ns1', id: 'abcdefghij', link: 'https://abc.brewpage.app/', lambda: true }) });
  const child = spawn(process.execPath, [CLI, 'dev', dir, '--port', '0', '--live', 'https://abc.brewpage.app/'], { env: { PATH: process.env.PATH, HOME: process.env.HOME, BREWPAGE_URL: api.base, BREWPAGE_STATE_DIR: join(dir, '.state'), BREWPAGE_OWNER_TOKEN: TOKEN } });
  t.after(() => child.kill('SIGKILL'));
  let stdout = '';
  const base = await new Promise((found) => child.stdout.on('data', (c) => {
    stdout += c;
    const m = /Viewer: http:\/\/localhost:(\d+)\//.exec(stdout);
    if (m) found(`http://127.0.0.1:${m[1]}`);
  }));
  const answer = await (await fetch(`${base}/_bp/dev/api/call`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'go' }) })).json();
  const exit = new Promise((r) => child.on('close', r));
  child.kill('SIGINT');
  assert.deepEqual(
    { answer, exit: await exit, reads: api.seen.map((r) => [r.method, r.url.split('?')[0], r.token]), banner: stdout.split('\n').filter((l) => l.startsWith('Live:')) },
    {
      answer: [
        { soup: 'tomato' },
        [['n1', 'v_a1b2c3']],
        ['Lovely'],
        [{ path: 'index.html', contentType: 'text/html', sizeBytes: 13 }],
        'not_allowed: bp.data.set is not available in live mode: it reads the real page and never changes it.',
      ],
      exit: 0,
      reads: [['GET', '/api/ns1/abcdefghij/state/menu', TOKEN], ['GET', '/api/ns1/abcdefghij/state/notes', TOKEN], ['GET', '/api/account/comments/ns1/abcdefghij', null], ['GET', '/api/html/ns1/abcdefghij/source', TOKEN]],
      banner: ['Live: reads https://abc.brewpage.app/; writes are refused. Notices are printed, never sent.'],
    },
    'live mode',
  );
});

test('GIVEN dev on a project whose endpoint notifies the owner WHEN it is called THEN the terminal shows each notice with its channels', async (t) => {
  const dir = folder({ 'index.html': '<h1>Hi</h1>', 'lambda.js': 'export const endpoints = { async go(req, bp) { for (const m of [{}, { channels: [] }, { channels: ["telegram", "email", "telegram"] }]) await bp.notify.owner({ title: "Booking", text: "Ann,\\nmon-10", ...m }); return 1; } };' });
  const child = spawn(process.execPath, [CLI, 'dev', dir, '--port', '0', '--memory'], { env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  t.after(() => child.kill('SIGKILL'));
  let stdout = '';
  const base = await new Promise((found) => child.stdout.on('data', (c) => {
    stdout += c;
    const m = /Viewer: http:\/\/localhost:(\d+)\//.exec(stdout);
    if (m) found(`http://127.0.0.1:${m[1]}`);
  }));
  const call = await fetch(`${base}/_bp/dev/api/call`, { method: 'POST', body: '{"name":"go"}' }).then((r) => r.json());
  const exit = new Promise((r) => child.on('close', r));
  child.kill('SIGINT');
  assert.deepEqual({ call, exit: await exit, notices: stdout.split('\n').filter((l) => l.startsWith('  notice')) }, {
    call: 1,
    exit: 0,
    notices: [
      '  notice (captured, not sent): Booking: Ann, mon-10',
      '  notice (captured, not sent; channels: none): Booking: Ann, mon-10',
      '  notice (captured, not sent; channels: telegram, email): Booking: Ann, mon-10',
    ],
  }, 'notice lines');
});

test('GIVEN dev on a project WHEN the page and the viewer are opened and the process gets SIGINT THEN both answer and it exits 0 with its state file', async (t) => {
  const dir = folder({ 'index.html': '<h1>Hi</h1>', 'lambda.js': 'export const endpoints = { async go(req, bp) { await bp.data.set("menu", "k", 1); console.log("set"); return 1; } };' });
  const child = spawn(process.execPath, [CLI, 'dev', dir, '--port', '0'], { env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  t.after(() => child.kill('SIGKILL'));
  let stdout = '';
  const base = await new Promise((found) => child.stdout.on('data', (c) => {
    stdout += c;
    const m = /Viewer: http:\/\/localhost:(\d+)\//.exec(stdout);
    if (m) found(`http://127.0.0.1:${m[1]}`);
  }));
  const page = await fetch(`${base}/?bp-local=dev`).then((r) => r.text());
  const viewer = (await fetch(`${base}/_bp/dev/`)).status;
  const call = await fetch(`${base}/_bp/dev/api/call`, { method: 'POST', body: '{"name":"go"}' }).then((r) => r.json());
  const exit = new Promise((r) => child.on('close', r));
  child.kill('SIGINT');
  const code = await exit;
  const state = JSON.parse(readFileSync(join(dir, '.brewpage/dev-state.json'), 'utf8'));
  const port = /localhost:(\d+)/.exec(stdout)[1];
  assert.deepEqual(
    { page, viewer, call, code, menu: state.lists.menu.map((e) => [e.key, e.raw]), stdout: stdout.split('\n').map((l) => l.replace(/\(\d+ ticks, \d+ ms\)/, '(<usage>)')) },
    {
      page: '<h1>Hi</h1>', viewer: 200, call: 1, code: 0, menu: [['k', '1']],
      stdout: [`Page:   http://localhost:${port}/?bp-local=dev`, `Viewer: http://localhost:${port}/_bp/dev/`, 'Server code: endpoints.go', 'Nothing reaches BrewPage; notices are printed, never sent.', 'run go ok (<usage>)', '  data.set ok', '  console.log: set', ''],
    },
    'dev command',
  );
});
