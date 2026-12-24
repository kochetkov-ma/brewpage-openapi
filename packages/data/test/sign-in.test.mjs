// Visitor sign-in of a `signIn` page: fake users, `who`, `onSignIn`, event fields, list rights, the picker and its routes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDev } from '../dist/dev/index.js';

const NO_DIR = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'test/fixtures/no-such-project');
const hex = (text) => createHash('sha256').update(`brewpage-dev:${text}`).digest('hex').slice(0, 16);
const U = (name) => `u_${hex(name)}`;
const V = (name) => `v_${hex(`user:${name}`)}`;
const GUEST = `v_${hex('visitor-1')}`;

const SIGN_IN = { who: 'anyone', roles: ['teacher', 'student'], newRole: 'student' };
const USERS = [{ name: 'Ann', role: 'teacher' }, { name: 'Ben', role: 'student' }, { name: 'Zoé K', listed: false }, { name: 'Dan' }];
const SHOW = 'export const endpoints = { me: (req) => req.visitor };';
const REFUSED = { code: 'sign_in_refused', status: 403, server: 'STATE_SIGN_IN_REFUSED', message: 'The author of this page has not given you access.' };
const CLOSED = { code: 'unavailable', status: 503, server: 'STATE_UNAVAILABLE', message: 'Saving is not available on this page right now.' };
const BAD_RETURN = 'TypeError: onSignIn must return nothing, { refuse: "text" } or { role: "name" } with a role from signIn.roles (null clears it); the sign-in was refused.';

// A raised wall limit: a busy machine must not turn an answer into a timeout.
const LIMITS = { sign_in: { wallMs: 10000 }, before_write: { wallMs: 10000 } };

async function open(t, options) {
  const dev = await createDev({ dir: NO_DIR, source: SHOW, state: { signIn: SIGN_IN }, users: USERS, limits: LIMITS, ...options });
  t.after(() => dev.close());
  return dev;
}
const outcome = (promise) => promise.then((ok) => ok, (e) => ({ code: e.code, status: e.status, server: e.serverCode, message: e.message }));
const on = (body) => `export async function onSignIn(event, bp) { ${body} }`;
const line = (r) => `${r.trigger}/${r.handler} ${r.outcome} ${r.error === null ? '-' : `${r.error.name}: ${r.error.message}`}`;

const SIGN_INS = [
  ['a listed user', {}, 'Ann', { id: U('Ann'), name: 'Ann', role: 'teacher' }, []],
  ['a stranger under who anyone', {}, 'Zoé K', { id: U('Zoé K'), name: 'Zoé K', role: 'student' }, []],
  ['a stranger under who list', { state: { signIn: { who: 'list' } }, users: [{ name: 'Eve', listed: false }] }, 'Eve', REFUSED, []],
  ['no answer', { source: on('') }, 'Ann', { id: U('Ann'), name: 'Ann', role: 'teacher' }, ['sign_in/onSignIn ok -']],
  ['an empty answer', { source: on('return {};') }, 'Ann', { id: U('Ann'), name: 'Ann', role: 'teacher' }, ['sign_in/onSignIn ok -']],
  ['a role', { source: on('return { role: "student" };') }, 'Ann', { id: U('Ann'), name: 'Ann', role: 'student' }, ['sign_in/onSignIn ok -']],
  ['a cleared role', { source: on('return { role: null };') }, 'Ann', { id: U('Ann'), name: 'Ann', role: null }, ['sign_in/onSignIn ok -']],
  ['a refusal text', { source: on('return { refuse: " Ask your teacher. " };') }, 'Ann', { ...REFUSED, message: 'Ask your teacher.' }, ['sign_in/onSignIn ok Refused: Ask your teacher.']],
  ['a blank refusal', { source: on('return { refuse: " " };') }, 'Ann', REFUSED, [`sign_in/onSignIn ok Refused: ${REFUSED.message}`]],
  ['an unknown role', { source: on('return { role: "boss" };') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['two answers at once', { source: on('return { role: "student", refuse: "No" };') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['an answer JSON cannot carry', { source: on('return NaN;') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['a thrown error', { source: on('throw new Error("boom");') }, 'Ann', CLOSED, ['sign_in/onSignIn threw Error: boom']],
  ['a write call', { source: on('await bp.data.set("log", "k", 1);') }, 'Ann', CLOSED, ['sign_in/onSignIn threw LambdaError: bp.data.set is not available in onSignIn: it may only read with bp.data.get, bp.data.list and bp.data.count. Do it in an endpoint your page calls after the sign-in.']],
  ['a name that is not in users.json', {}, 'Nobody', { code: 'invalid_argument', status: 400, server: 'STATE_INVALID', message: 'No user Nobody in users.json. Users: Ann, Ben, Zoé K, Dan.' }, []],
  ['a page without signIn', { state: {} }, 'Ann', { code: 'invalid_argument', status: 400, server: 'STATE_INVALID', message: 'This page has no visitor sign-in: add signIn to state.json.' }, []],
];
for (const [name, options, user, expected, runs] of SIGN_INS) {
  test(`GIVEN a sign-in with ${name} WHEN it ends THEN the answer and the run history are the server's`, async (t) => {
    const dev = await open(t, options);
    assert.deepEqual({ answer: await outcome(dev.signIn(user)), runs: dev.runs().map(line) }, { answer: expected, runs }, name);
  });
}

test('GIVEN onSignIn WHEN a new person, a listed one and a returning one sign in THEN each event tells who they are without the handler', async (t) => {
  const dev = await open(t, { source: on('return event.visitor.id === null ? undefined : { role: "teacher" };') });
  for (const name of ['Zoé K', 'Dan', 'Zoé K', 'Zoé K']) await dev.signIn(name);
  const page = { type: 'html', id: 'localdev01', url: 'http://localhost:8787/' };
  const event = (visitor) => ({ type: 'sign_in', page, visitor: { signedIn: true, ...visitor } });
  assert.deepEqual(dev.runs().map((r) => r.event), [
    event({ id: null, user: null, role: 'student', name: 'Zoé K' }),
    event({ id: null, user: U('Dan'), role: null, name: 'Dan' }),
    event({ id: V('Zoé K'), user: U('Zoé K'), role: 'student', name: 'Zoé K' }),
    event({ id: V('Zoé K'), user: U('Zoé K'), role: 'teacher', name: 'Zoé K' }),
  ], 'sign_in events');
});

const VISITORS = [
  ['a guest on a signIn page', {}, 'visitor-1', { id: GUEST, signedIn: false, user: null, role: null, name: null }],
  ['a BrewPage visitor who is no user of the page', {}, { name: 'member-1', signedIn: true }, { id: `v_${hex('member-1')}`, signedIn: false, user: null, role: null, name: null }],
  ['a user with a role', {}, { user: 'Ann' }, { id: V('Ann'), signedIn: true, user: U('Ann'), role: 'teacher', name: 'Ann' }],
  ['a user without a role', {}, { user: 'Dan' }, { id: V('Dan'), signedIn: true, user: U('Dan'), role: null, name: 'Dan' }],
  ['a signed-in visitor without signIn', { state: {} }, { name: 'member-1', signedIn: true }, { id: `v_${hex('member-1')}`, signedIn: true, role: null }],
];
for (const [name, options, as, expected] of VISITORS) {
  test(`GIVEN ${name} WHEN an endpoint, beforeWrite and onEntry run THEN each gets the same visitor`, async (t) => {
    const source = `${SHOW} export function beforeWrite() {} export function onEntry() {}`;
    const dev = await open(t, { source, ...options });
    const me = await dev.as(as).call('me');
    await dev.entry('notes', 1);
    assert.deepEqual([me, ...dev.runs().slice(1).map((r) => r.event.visitor)], [expected, expected, expected], name);
  });
}

test('GIVEN a guest with entries WHEN they sign in THEN the entries become theirs, and stay the guest\'s when one key is on both sides', async (t) => {
  const dev = await open(t, {});
  const owners = () => dev.data.list('notes').map((e) => [e.key, e.visitor]);
  await dev.entry('notes', 1, { key: 'a' });
  await dev.signIn('Ann');
  const moved = owners();
  await dev.as('visitor-1').entry('notes', 2, { key: 'a' });
  await dev.entry('notes', 3, { key: 'b' });
  await dev.signIn('Ann');
  assert.deepEqual({ moved, kept: owners() }, { moved: [['a', V('Ann')]], kept: [['a', V('Ann')], ['a', GUEST], ['b', GUEST]] }, 'writers after each sign-in');
});

const LISTS = {
  grades: { mode: 'shared', write: ['teacher'], read: ['teacher'], choices: { mark: ['a', 'b'] } },
  news: { mode: 'shared', write: 'author', read: 'accounts' },
  wall: { mode: 'shared', write: 'accounts' },
  shut: { mode: 'shared', write: [], read: [] },
};

async function serve(t, options) {
  const dev = await open(t, { state: { signIn: SIGN_IN, collections: LISTS }, ...options });
  const { port } = await dev.listen(0);
  const base = `http://127.0.0.1:${port}`;
  const send = async (cookie, method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, body, redirect: 'manual', headers: { 'X-BP-State': '1', Origin: base, ...(cookie ? { Cookie: `bp-dev-v=${cookie}` } : {}), ...headers } });
    const text = await res.text();
    return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0].slice('bp-dev-v='.length) ?? null, body: text.startsWith('{') ? JSON.parse(text) : text };
  };
  return { dev, base, send };
}

const ALL = { count: 3, scope: 'all', countBy: { field: 'mark', counts: { a: 1, b: 2, other: 0 } } };
const own = (count) => ({ count, scope: 'own', countBy: { field: 'mark', counts: { a: 0, b: count, other: 0 } } });
const RIGHTS = [
  ['a teacher', 'u:Ann', { grades: ['g1', 'g2', 'mine'], stats: ALL, news: ['n1'], newsKey: 200, shut: [], saves: [200, 200, 'STATE_ROLE_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
  ['a student', 'u:Ben', { grades: ['mine'], stats: own(1), news: ['n1'], newsKey: 200, shut: [], saves: ['STATE_ROLE_REQUIRED', 200, 'STATE_ROLE_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
  ['a user who never signed in', 'u:Dan', { grades: [], stats: own(0), news: [], newsKey: 404, shut: [], saves: ['STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
  ['a BrewPage visitor who is no user', 'm:member-1', { grades: [], stats: own(0), news: [], newsKey: 404, shut: [], saves: ['STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
  ['no cookie', null, { grades: [], stats: own(0), news: [], newsKey: 404, shut: [], saves: Array(4).fill('STATE_COOKIE_REQUIRED') }],
  ['the owner', 'owner', { grades: ['g1', 'g2', 'mine'], stats: ALL, news: ['n1'], newsKey: 200, shut: ['s1'], saves: ['STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
];
// Ann and Ben signed in before; Ben wrote `mine` while he still could, a guest wrote into `shut`, the author into `news`.
function seeded() {
  const file = join(mkdtempSync(join(tmpdir(), 'bp-rights-')), 'dev-state.json');
  const entry = (seq, key, visitor, value) => ({ id: `${key}`.padEnd(22, 'x'), key, raw: JSON.stringify(value), value, visitor, signedIn: true, createdAt: seq, updatedAt: seq, version: 1, seq, sortNum: null });
  writeFileSync(file, JSON.stringify({
    lists: {
      grades: [entry(1, 'g1', V('Ann'), { mark: 'a' }), entry(2, 'g2', V('Ann'), { mark: 'b' }), entry(3, 'mine', V('Ben'), { mark: 'b' })],
      news: [entry(4, 'n1', null, 'hi')],
      shut: [entry(5, 's1', GUEST, 1)],
    },
    seq: 5,
    users: { Ann: {}, Ben: {} },
  }));
  return file;
}
for (const [name, cookie, expected] of RIGHTS) {
  test(`GIVEN lists with role rules WHEN ${name} reads, counts and saves THEN only what the rules give comes back`, async (t) => {
    const { send } = await serve(t, { stateFile: seeded() });
    const keys = async (list) => (await send(cookie, 'GET', `/_bp/state/v1/${list}?order=createdAt`)).body.items.map((e) => e.key);
    const save = async (list) => {
      const r = await send(cookie, 'PUT', `/_bp/state/v1/${list}/new`, '{"mark":"a"}');
      return r.status === 200 ? 200 : r.body.code;
    };
    const actual = {
      grades: await keys('grades'),
      stats: (await send(cookie, 'GET', '/_bp/state/v1/grades/_stats?countBy=mark')).body,
      news: await keys('news'),
      newsKey: (await send(cookie, 'GET', '/_bp/state/v1/news/n1')).status,
      shut: await keys('shut'),
      saves: [await save('grades'), await save('wall'), await save('shut'), await save('news')],
    };
    assert.deepEqual(actual, expected, name);
  });
}

test('GIVEN a signIn page WHEN a guest opens the picker, signs in, is refused as another and signs out THEN ping and cookie follow each step', async (t) => {
  const { base, send } = await serve(t, { state: { signIn: { ...SIGN_IN, who: 'list' } } });
  const ping = async (cookie) => (({ role, identity, signIn, user }) => ({ role, identity, signIn, user }))((await send(cookie, 'GET', '/_bp/state/v1')).body);
  const pick = (cookie, user) => send(cookie, 'POST', '/_bp/dev/api/sign-in', JSON.stringify({ user }));
  const start = await send('v:visitor-1', 'POST', '/_bp/state/v1/_account/start', undefined, { 'X-BP-Return': '/?bp-local=dev' });
  const picker = await send('v:visitor-1', 'GET', '/_bp/dev/sign-in');
  const guest = await ping('v:visitor-1');
  const signed = await pick('v:visitor-1', 'Ann');
  const refused = await pick('v:visitor-1', 'Zoé K');
  const out = await send(signed.cookie, 'DELETE', '/_bp/state/v1/_account');
  assert.deepEqual({
    start: start.body, picker: [picker.status, picker.body.includes('<title>Sign in (local)</title>')], guest,
    signed: [signed.status, signed.cookie, signed.body], ann: await ping(signed.cookie), unsigned: await ping('u:Ben'), owner: await ping('owner'),
    refused: [refused.status, refused.cookie, refused.body.code, refused.body.message], out: [out.status, out.cookie],
  }, {
    start: { url: `${base}/_bp/dev/sign-in?return=%2F%3Fbp-local%3Ddev`, expiresIn: 1800 },
    picker: [200, true],
    guest: { role: 'visitor', identity: 'anonymous', signIn: true, user: null },
    signed: [200, 'u:Ann', { user: { id: U('Ann'), name: 'Ann' }, role: 'teacher' }],
    ann: { role: 'teacher', identity: 'account', signIn: true, user: { id: U('Ann'), name: 'Ann' } },
    unsigned: { role: 'visitor', identity: 'account', signIn: true, user: null },
    owner: { role: 'owner', identity: 'anonymous', signIn: true, user: null },
    refused: [403, null, 'STATE_SIGN_IN_REFUSED', REFUSED.message],
    out: [204, 'v:visitor-1'],
  }, 'sign-in on the page host');
});

test('GIVEN the viewer API WHEN it lists the users and switches to one with a space in the name THEN the cookie is that user', async (t) => {
  const { send } = await serve(t);
  const state = (await send(null, 'GET', '/_bp/dev/api/state')).body;
  const as = await send(null, 'POST', '/_bp/dev/api/as', JSON.stringify({ visitor: { user: 'Zoé K' } }));
  const { role, user } = (await send(as.cookie, 'GET', '/_bp/state/v1')).body;
  assert.deepEqual({ signIn: state.signIn, users: state.users, as: as.cookie, role, user }, {
    signIn: SIGN_IN,
    users: [{ name: 'Ann', role: 'teacher', listed: true }, { name: 'Ben', role: 'student', listed: true }, { name: 'Zoé K', role: null, listed: false }, { name: 'Dan', role: null, listed: true }],
    as: 'u:Zo%C3%A9%20K', role: 'student', user: { id: U('Zoé K'), name: 'Zoé K' },
  }, 'viewer users');
});

const USER_FILES = [
  ['no file', null, [['Ann', 'teacher'], ['Ben', 'student'], ['Cleo', 'student']]],
  ['a file', '[{"name":"Kim","role":"student"}]', [['Kim', 'student']]],
  ['a file that is not JSON', '[', /^users\.json is not JSON: /],
  ['an unknown role', '[{"name":"Kim","role":"boss"}]', /^users\.json has a mistake: role of Kim must be one of signIn\.roles or null\.$/],
  ['one name twice', '[{"name":"Kim"},{"name":"Kim"}]', /^users\.json has a mistake: the name Kim is there twice\.$/],
];
for (const [name, file, expected] of USER_FILES) {
  test(`GIVEN users.json with ${name} WHEN the folder opens THEN its users can sign in, or the mistake is named`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bp-users-'));
    if (file !== null) writeFileSync(join(dir, 'users.json'), file);
    const opened = createDev({ dir, source: SHOW, state: { signIn: SIGN_IN } });
    if (expected instanceof RegExp) return assert.rejects(opened, { message: expected }, name);
    const dev = await opened;
    const people = [];
    for (const [user] of expected) people.push(await dev.signIn(user));
    await dev.close();
    assert.deepEqual(people.map((p) => [p.name, p.role]), expected, name);
  });
}

test('GIVEN a dev-state file WHEN the server restarts THEN a signed-in user stays one with the role onSignIn gave', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bp-users-'));
  const options = { dir, source: `${on('return { role: "student" };')} ${SHOW}`, state: { signIn: SIGN_IN }, users: USERS, limits: LIMITS, stateFile: join(dir, '.brewpage/dev-state.json') };
  const first = await createDev(options);
  await first.signIn('Ann');
  await first.close();
  const second = await createDev(options);
  const me = await second.as({ user: 'Ann' }).call('me');
  await second.close();
  assert.deepEqual([me.role, JSON.parse(readFileSync(options.stateFile, 'utf8')).users], ['student', { Ann: { role: 'student' } }], 'kept user');
});

const NOTICES = [
  ['usable rules', { signIn: SIGN_IN, collections: { grades: { mode: 'shared', write: ['teacher'], read: 'accounts' } } }, []],
  ['unusable signIn values', { signIn: { who: 'friends', roles: ['Owner'], newRole: 'x' } }, [
    'signIn.who must be "anyone" or "list"; read as "list".',
    'signIn.roles must be a list of at most 8 names of a-z, 0-9 and -, starting with a letter, up to 24 characters, not owner, visitor or user; read as no roles.',
    'signIn.newRole must be one of signIn.roles; dropped.',
  ]],
  ['role rules without signIn', { collections: { grades: { mode: 'shared', write: ['teacher'], read: ['teacher'] } } }, [
    'write of list grades needs signIn; kept as sent, it lets nobody in until then.', 'read of list grades needs signIn; kept as sent, it lets nobody in until then.',
  ]],
  ['read on a private list', { signIn: true, collections: { diary: { read: 'accounts' } } }, ['read of list diary needs mode "shared"; dropped, the list stays private.']],
  ['read everyone on a private list', { collections: { diary: { read: 'everyone' } } }, ['read of list diary needs mode "shared"; dropped, the list stays private.']],
  ['read everyone on a shared list and none on a private one', { collections: { news: { mode: 'shared', read: 'everyone' }, diary: { read: null } } }, []],
  ['a role missing from signIn.roles', { signIn: SIGN_IN, collections: { grades: { mode: 'shared', read: ['boss'] } } }, ['read of list grades names a role that is not in signIn.roles; kept as sent, that role lets nobody in until then.']],
];
for (const [name, state, expected] of NOTICES) {
  test(`GIVEN state.json with ${name} WHEN it is read THEN the publish notices are BrewPage's`, async (t) => {
    const dev = await open(t, { state, users: [] });
    assert.deepEqual(dev.warnings, expected.map((n) => `notice sign-in-invalid: Setting ${n}`), name);
  });
}

test('GIVEN onSignIn on a page without signIn WHEN it opens THEN one warning says it never runs', async (t) => {
  const dev = await open(t, { source: on(''), state: {} });
  assert.deepEqual(dev.warnings, ['notice lambda-needs-sign-in: onSignIn is saved but does not run: this page has no sign-in. Turn it on with `signIn` in `state`.'], 'warnings');
});
