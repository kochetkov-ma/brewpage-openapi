// Visitor sign-in of a `signIn` page: settings, what people share, `who`, `onSignIn`, list rights, the picker and the owner's `_users`.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDev } from '../dist/dev/index.js';
import { parseStateConfig } from '../dist/dev/state-config.js';

const NO_DIR = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'test/fixtures/no-such-project');
const hex = (text) => createHash('sha256').update(`brewpage-dev:${text}`).digest('hex').slice(0, 16);
const U = (name) => `u_${hex(name)}`;
const V = (name) => `v_${hex(`user:${name}`)}`;
const GUEST = `v_${hex('visitor-1')}`;

const SIGN_IN = { who: 'anyone', newRole: 'student' };
const USERS = [{ name: 'Ann', nickname: 'Annie', role: 'teacher' }, { name: 'Ben', role: 'student' }, { name: 'Zoé K', nickname: 'Zoé', listed: false }, { name: 'Dan', nickname: 'Dan' }];
const KIM = { name: 'Kim', nickname: 'Kimi', email: 'kim@example.com', firstName: 'Kim', lastName: 'Roe', share: ['email', 'name'], listed: false };
// Listed people show the email they were invited by; Ben and the owner typed no nickname.
const ANN = { id: U('Ann'), nickname: 'Annie', nicknameAuto: false, grants: { role: 'teacher' }, email: 'person-1@example.com' };
const DAN = { id: U('Dan'), nickname: 'Dan', nicknameAuto: false, grants: {}, email: 'person-4@example.com' };
const BEN = { id: U('Ben'), nickname: 'anon-amber-lynx-9396', nicknameAuto: true, grants: { role: 'student' }, email: 'person-2@example.com' };
const ZOE = { id: U('Zoé K'), nickname: 'Zoé', nicknameAuto: false, grants: { role: 'student' } };
const OWNER = { id: U('owner'), nickname: 'anon-quiet-falcon-6698', nicknameAuto: true, grants: {} };
const SHOW = 'export const endpoints = { me: (req) => req.visitor };';
const REFUSED = { code: 'sign_in_refused', status: 403, server: 'STATE_SIGN_IN_REFUSED', message: 'The author of this page has not given you access.' };
const CLOSED = { code: 'unavailable', status: 503, server: 'STATE_UNAVAILABLE', message: 'Saving is not available on this page right now.' };
const CONSENT = { code: 'error', status: 403, server: 'STATE_CONSENT_REQUIRED', message: 'This page needs your agreement to share what it asks for.' };
const BAD_RETURN = 'TypeError: onSignIn must return nothing, { refuse: "text" } or { role: "text" } with a role of 1 to 40 characters, no control characters, not owner, user or visitor (null clears it); the sign-in was refused.';
const timeless = (value) => JSON.parse(JSON.stringify(value).replace(/"\d{4}-\d\d-\d\dT[\d:.]+Z"/g, '"<time>"'));
// What `onSignIn`, `beforeWrite`, `onEntry` and endpoints get of a signed-in [person].
const visitorOf = (name, { id, nickname, nicknameAuto, grants, ...shared }) => ({ id: V(name), signedIn: true, user: id, role: grants.role ?? null, nickname, nicknameAuto, grants, ...shared });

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
  ['a listed user', {}, 'Ann', ANN, []],
  ['a stranger under who anyone', {}, 'Zoé K', ZOE, []],
  ['a stranger under who list', { state: { signIn: { who: 'list' } }, users: [{ name: 'Eve', listed: false }] }, 'Eve', REFUSED, []],
  ['no answer', { source: on('') }, 'Ann', ANN, ['sign_in/onSignIn ok -']],
  ['an empty answer', { source: on('return {};') }, 'Ann', ANN, ['sign_in/onSignIn ok -']],
  ['no nickname', {}, 'Ben', BEN, []],
  ['a role nobody declared', { source: on('return { role: " Head teacher " };') }, 'Ann', { ...ANN, grants: { role: 'Head teacher' } }, ['sign_in/onSignIn ok -']],
  ['a cleared role', { source: on('return { role: null };') }, 'Ann', { ...ANN, grants: {} }, ['sign_in/onSignIn ok -']],
  ['a refusal text', { source: on('return { refuse: " Ask your teacher. " };') }, 'Ann', { ...REFUSED, message: 'Ask your teacher.' }, ['sign_in/onSignIn ok Refused: Ask your teacher.']],
  ['a blank refusal', { source: on('return { refuse: " " };') }, 'Ann', REFUSED, [`sign_in/onSignIn ok Refused: ${REFUSED.message}`]],
  ['a reserved role', { source: on('return { role: "Owner" };') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['a role over 40 characters', { source: on('return { role: "x".repeat(41) };') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['two answers at once', { source: on('return { role: "student", refuse: "No" };') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['an answer JSON cannot carry', { source: on('return NaN;') }, 'Ann', CLOSED, [`sign_in/onSignIn threw ${BAD_RETURN}`]],
  ['a thrown error', { source: on('throw new Error("boom");') }, 'Ann', CLOSED, ['sign_in/onSignIn threw Error: boom']],
  ['a write call', { source: on('await bp.data.set("log", "k", 1);') }, 'Ann', CLOSED, ['sign_in/onSignIn threw LambdaError: bp.data.set is not available in onSignIn: it may only read with bp.data.get, bp.data.list and bp.data.count. Do it in an endpoint your page calls after the sign-in.']],
  ['a name that is not in users.json', {}, 'Nobody', { code: 'invalid_argument', status: 400, server: 'STATE_INVALID', message: 'No user Nobody in users.json. Users: owner, Ann, Ben, Zoé K, Dan.' }, []],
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
    event({ ...visitorOf('Zoé K', ZOE), id: null, user: null }),
    event({ ...visitorOf('Dan', DAN), id: null }),
    event(visitorOf('Zoé K', ZOE)),
    event(visitorOf('Zoé K', { ...ZOE, grants: { role: 'teacher' } })),
  ], 'sign_in events');
});

// `onSignIn` records whom it was told about; a refused person is never among them, their entry stays the guest's.
const REQUIRED = { ask: { email: 'required' } };
const BLOCKED = { users: { Kim: { lastSignInAt: 1, blocked: true } } };
const kim = (shared = {}) => ({ id: U('Kim'), nickname: 'Kimi', nicknameAuto: false, grants: {}, ...shared });
const EMAIL = { email: 'kim@example.com' };
const NAME = { firstName: 'Kim', lastName: 'Roe' };
const ORDER = [
  ['a stranger under who list', { who: 'list' }, {}, 'Kim', REFUSED, [], false],
  ['a stranger under who list who does not agree either', { who: 'list', ...REQUIRED }, { share: [] }, 'Kim', REFUSED, [], false],
  ['a blocked person', REQUIRED, { share: [], saved: BLOCKED }, 'Kim', REFUSED, [], false],
  ['a stranger who does not share the required email', REQUIRED, { share: ['name'] }, 'Kim', CONSENT, [], false],
  ['a stranger who shares the required email', REQUIRED, {}, 'Kim', kim(EMAIL), [{ ...visitorOf('Kim', kim(EMAIL)), id: null, user: null }], true],
  ['an invited person who ticks nothing', { who: 'list', ...REQUIRED }, { share: [], listed: true }, 'Kim', kim(EMAIL), [{ ...visitorOf('Kim', kim(EMAIL)), id: null }], true],
  ['the owner, whatever the rules and the code say', { who: 'list', ...REQUIRED }, { code: 'throw new Error("boom");' }, 'owner', OWNER, [], true],
];
for (const [name, signIn, { code = '', saved = {}, ...kimIs }, user, expected, told, moved] of ORDER) {
  test(`GIVEN ${name} WHEN they sign in THEN block, list and consent come before onSignIn, and the join after it`, async (t) => {
    const stateFile = join(mkdtempSync(join(tmpdir(), 'bp-order-')), 'dev-state.json');
    writeFileSync(stateFile, JSON.stringify(saved));
    const dev = await open(t, { source: on(code), state: { signIn }, users: [{ ...KIM, ...kimIs }], stateFile });
    await dev.entry('notes', 1, { key: 'a' });
    const answer = await outcome(dev.signIn(user));
    assert.deepEqual({ answer, told: dev.runs().map((r) => r.event.visitor), writer: dev.data.list('notes')[0].visitor }, { answer: expected, told, writer: moved ? V(user) : GUEST }, name);
  });
}

const TICKS = [
  ['nothing asked, all ticked', {}, {}, {}],
  ['all asked, nothing ticked', { email: 'optional', name: 'optional' }, { share: [] }, {}],
  ['all asked, all ticked', { email: 'optional', name: 'optional' }, {}, { ...EMAIL, ...NAME }],
  ['all asked, the email ticked', { email: 'optional', name: 'optional' }, { share: ['email'] }, EMAIL],
  ['all asked, the name ticked', { email: 'optional', name: 'optional' }, { share: ['name'] }, NAME],
  ['a required email and a name that is not asked', { email: 'required' }, {}, EMAIL],
  ['a name without a last name', { name: 'optional' }, { lastName: '' }, { firstName: 'Kim' }],
  ['an invited person who ticks nothing', { email: 'optional', name: 'optional' }, { share: [], listed: true }, EMAIL],
];
for (const [name, ask, kimIs, shared] of TICKS) {
  test(`GIVEN ${name} WHEN the person signs in THEN the page, the code and the owner get exactly what they share`, async (t) => {
    const source = `${on('')} ${SHOW} export function beforeWrite() {} export function onEntry() {}`;
    const { dev, send } = await serve(t, { source, state: { signIn: { ask } }, users: [{ ...KIM, ...kimIs }] });
    const signed = (await send('v:visitor-1', 'POST', '/_bp/dev/api/sign-in', '{"user":"Kim"}')).body;
    const ping = (await send('u:Kim', 'GET', '/_bp/state/v1')).body.user;
    await dev.entry('notes', 1, { as: { user: 'Kim' } });
    const me = await dev.call('me', null, { as: { user: 'Kim' } });
    await dev.signIn('owner');
    const { items } = (await send('u:owner', 'GET', '/_bp/state/v1/_users')).body;
    const person = kim(shared);
    const visitor = visitorOf('Kim', person);
    assert.deepEqual({ signed, ping, me, told: dev.runs().map((r) => [r.handler, r.event.visitor]), listed: timeless(items[1]) }, {
      signed: { user: person, role: 'user' }, ping: person, me: visitor,
      told: [['onSignIn', { ...visitor, id: null, user: kimIs.listed ? U('Kim') : null }], ['beforeWrite', visitor], ['onEntry', visitor], ['me', visitor]],
      listed: { ...person, status: 'active', addedAt: '<time>', firstSignInAt: '<time>', lastSignInAt: '<time>' },
    }, name);
  });
}

const NOBODY = { signedIn: false, user: null, role: null, nickname: null, nicknameAuto: false, grants: {} };
const VISITORS = [
  ['a guest on a signIn page', {}, 'visitor-1', { id: GUEST, ...NOBODY }],
  ['a BrewPage visitor who is no user of the page', {}, { name: 'member-1', signedIn: true }, { id: `v_${hex('member-1')}`, ...NOBODY }],
  ['a user with a role', {}, { user: 'Ann' }, visitorOf('Ann', ANN)],
  ['a user without a role', {}, { user: 'Dan' }, visitorOf('Dan', DAN)],
  ['the owner signed in on the page', {}, { user: 'owner' }, { ...visitorOf('owner', OWNER), role: 'owner' }],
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
  ['a blocked teacher', 'u:Cy', { grades: [], stats: own(0), news: [], newsKey: 404, shut: [], saves: ['STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
  ['the owner signed in on the page', 'u:owner', { grades: ['g1', 'g2', 'mine'], stats: ALL, news: ['n1'], newsKey: 200, shut: ['s1'], saves: [200, 200, 200, 'STATE_MODE_FORBIDDEN'] }],
  ['the owner', 'owner', { grades: ['g1', 'g2', 'mine'], stats: ALL, news: ['n1'], newsKey: 200, shut: ['s1'], saves: ['STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_ACCOUNT_REQUIRED', 'STATE_MODE_FORBIDDEN'] }],
];
// Ann, Ben, Cy (now blocked) and the owner signed in before; Ben wrote `mine` while he still could, a guest wrote into `shut`, the author into `news`.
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
    users: { Ann: { lastSignInAt: 1 }, Ben: { lastSignInAt: 1 }, Cy: { lastSignInAt: 1, blocked: true }, owner: { lastSignInAt: 1 } },
  }));
  return file;
}
for (const [name, cookie, expected] of RIGHTS) {
  test(`GIVEN lists with role rules WHEN ${name} reads, counts and saves THEN only what the rules give comes back`, async (t) => {
    const { send } = await serve(t, { stateFile: seeded(), users: [...USERS, { name: 'Cy', role: 'teacher' }] });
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
    signed: [200, 'u:Ann', { user: ANN, role: 'teacher' }],
    ann: { role: 'teacher', identity: 'account', signIn: true, user: ANN },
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
  const account = (name, nickname, row, role, listed) => ({ name, nickname, email: `person-${row}@example.com`, firstName: '', lastName: '', share: [], role, listed, owner: false });
  assert.deepEqual({ signIn: state.signIn, users: state.users, as: as.cookie, role, user }, {
    signIn: { ask: {}, ...SIGN_IN },
    users: [{ ...account('owner', null, 0, null, true), email: null, owner: true }, account('Ann', 'Annie', 1, 'teacher', true), account('Ben', null, 2, 'student', true), account('Zoé K', 'Zoé', 3, null, false), account('Dan', 'Dan', 4, null, true)],
    as: 'u:Zo%C3%A9%20K', role: 'student', user: ZOE,
  }, 'viewer users');
});

const mistake = (what) => ({ code: 'invalid_argument', status: 0, server: null, message: `users.json has a mistake: ${what}.` });
const USER_FILES = [
  ['no file', null, [['Ann', 'teacher', { email: 'ann@example.com', firstName: 'Ann', lastName: 'Lee' }], ['Ben', 'aide', { email: 'ben@example.com' }], ['Cleo', 'student', { email: 'cleo@example.com' }]]],
  ['a role nobody declared', '[{"name":"Kim","role":" Head boss "}]', [['Kim', 'Head boss', { email: 'person-1@example.com' }]]],
  ['a role that is reserved', '[{"name":"Kim","role":"User"}]', mistake('role of Kim must be null or a role of 1 to 40 characters, no control characters, not owner, user or visitor')],
  ['one name twice', '[{"name":"Kim"},{"name":"Kim"}]', mistake('the name Kim is there twice')],
  ['the name of the owner', '[{"name":"owner"}]', mistake("the name owner is the page's owner, who is always there")],
  ['the email of the owner', '[{"name":"Kim","email":"Owner@example.com"}]', mistake("the email owner@example.com is the page's owner's")],
  ['one email twice', '[{"name":"Kim","email":"a@b.cc"},{"name":"Lea","email":"A@b.cc"}]', mistake('the email A@b.cc is there twice')],
  ['a nickname that looks random', '[{"name":"Kim","nickname":"Anon-kim"}]', mistake("nickname of Kim can't start with anon-; leave it out for a random one")],
  ['a tick BrewPage does not have', '[{"name":"Kim","share":["phone"]}]', mistake('share of Kim must be a list of email and name')],
  ['a shared name that is not there', '[{"name":"Kim","share":["name"]}]', mistake('Kim shares a name: give firstName or lastName')],
];
for (const [name, file, expected] of USER_FILES) {
  test(`GIVEN users.json with ${name} WHEN the folder opens THEN its users can sign in, or the mistake is named`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bp-users-'));
    if (file !== null) writeFileSync(join(dir, 'users.json'), file);
    const state = { signIn: { ...SIGN_IN, ask: { email: 'required', name: 'optional' } }, collections: { grades: { mode: 'shared', write: ['teacher'], read: ['aide', 'teacher'] } } };
    const people = await outcome(createDev({ dir, source: SHOW, state }).then(async (dev) => {
      const all = [];
      for (const [user] of expected) {
        const { id: _id, nickname: _nickname, nicknameAuto: _auto, grants, ...shared } = await dev.signIn(user);
        all.push([user, grants.role, shared]);
      }
      await dev.close();
      return all;
    }));
    assert.deepEqual(people, expected, name);
  });
}

test('GIVEN a dev-state file WHEN the server restarts THEN a signed-in user keeps the role onSignIn gave, until a reset brings users.json back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bp-users-'));
  const options = { dir, source: `${on('return { role: "Prefect" };')} ${SHOW}`, state: { signIn: SIGN_IN }, users: USERS, limits: LIMITS, stateFile: join(dir, '.brewpage/dev-state.json') };
  const first = await createDev(options);
  await first.signIn('Ann');
  await first.close();
  const second = await createDev(options);
  const me = await second.as({ user: 'Ann' }).call('me');
  const { addedAt, firstSignInAt, lastSignInAt, ...kept } = JSON.parse(readFileSync(options.stateFile, 'utf8')).users.Ann;
  await second.reset();
  await second.as('visitor-1').signIn('Ann');
  const again = second.runs().map((r) => r.event.visitor);
  await second.close();
  assert.deepEqual({ me, kept, times: [addedAt, firstSignInAt, lastSignInAt].map((at) => typeof at), again }, {
    me: visitorOf('Ann', { ...ANN, grants: { role: 'Prefect' } }), kept: { role: 'Prefect' }, times: ['number', 'number', 'number'],
    again: [{ ...visitorOf('Ann', ANN), id: null }],
  }, 'kept user');
});

const ROLE = '1 to 40 characters, no control characters, not owner, user or visitor';
const ROLES = `a list of up to 8 roles, each ${ROLE}`;
const NO_ROLE = `Setting signIn.newRole must be a role of ${ROLE}; dropped.`;
const PLAIN = { ask: {}, who: 'anyone', newRole: null };
const LATER = 'needs signIn; kept as sent, it lets nobody in until then.';
const PRIVATE = 'needs mode "shared"; dropped, the list stays private.';
const shared = (rule) => ({ mode: 'shared', ...rule });
// [signIn, rule of the list `l`] -> sign-in as read, [write, read] of `l`, notices.
const CONFIGS = [
  ['every key', { ask: { email: 'required', name: 'optional' }, who: ' List ', newRole: ' Head teacher ', users: 'own' }, {}, { ask: { email: 'required', name: 'optional' }, who: 'list', newRole: 'Head teacher' }, ['visitors', 'everyone'], []],
  ['true', true, {}, PLAIN, ['visitors', 'everyone'], []],
  ['false', false, {}, null, ['visitors', 'everyone'], []],
  ['every key null', { ask: null, who: null, newRole: null, users: null }, {}, PLAIN, ['visitors', 'everyone'], []],
  ['a text for signIn', 'yes', {}, null, ['visitors', 'everyone'], ['Setting signIn must be an object, true, false or null; left as it was.']],
  ['an unknown who', { who: 'friends' }, {}, { ...PLAIN, who: 'list' }, ['visitors', 'everyone'], ['Setting signIn.who must be "anyone" or "list"; read as "list".']],
  ['a text for ask', { ask: 'email' }, {}, PLAIN, ['visitors', 'everyone'], ['Setting signIn.ask must be an object; dropped, nothing is asked.']],
  ['a required name, an unknown word and an unknown key in ask', { ask: { name: 'required', email: 'must', phone: 'optional' } }, {}, { ...PLAIN, ask: { name: 'optional' } }, ['visitors', 'everyone'], [
    'Unknown `state` key signIn.ask.phone ignored.', 'Setting signIn.ask.name must be "optional"; read as "optional".', 'Setting signIn.ask.email must be "optional" or "required"; dropped, it is not asked.']],
  ['roles, a key of the first version', { roles: ['teacher'], newRole: 'student' }, {}, { ...PLAIN, newRole: 'student' }, ['visitors', 'everyone'], ['Unknown `state` key signIn.roles ignored.']],
  ['a page link that is no text', { users: 5 }, {}, PLAIN, ['visitors', 'everyone'], ['Setting signIn.users must be a page link or "own"; dropped.']],
  ['a role of 40 characters', { newRole: 'ы'.repeat(40) }, {}, { ...PLAIN, newRole: 'ы'.repeat(40) }, ['visitors', 'everyone'], []],
  ...[['of 41 characters', 'x'.repeat(41)], ['that is blank', ' '], ['with a control character', 'a\tb'], ['that is reserved', 'Visitor'], ['that is a number', 5]].map(([what, newRole]) =>
    [`a role ${what}`, { newRole }, {}, PLAIN, ['visitors', 'everyone'], [NO_ROLE]]),
  ['undeclared roles on a list', true, shared({ write: [' Head teacher ', 'Head teacher'], read: ['a', 'A'] }), PLAIN, [['Head teacher'], ['a', 'A']], []],
  ['nine roles and a reserved one on a list', true, shared({ write: [...'abcdefghi'], read: ['USER'] }), PLAIN, [[], []], [
    `Setting write of list l must be ${ROLES}; read as [], nobody but the author.`, `Setting read of list l must be "everyone", "accounts" or ${ROLES}; read as [], nobody but the author.`]],
  ['an unknown write word beside signIn', true, shared({ write: 'friends' }), PLAIN, [[], 'everyone'], ['Setting write of list l must be "visitors", "author" or "accounts"; read as [], nobody but the author.']],
  ['role rules without signIn', null, shared({ write: ['teacher'], read: ['teacher'] }), null, [['teacher'], ['teacher']], [`Setting write of list l ${LATER}`, `Setting read of list l ${LATER}`]],
  ['read on a private list', true, { read: 'accounts' }, PLAIN, ['visitors', 'everyone'], [`Setting read of list l ${PRIVATE}`]],
  ['read everyone on a private list', null, { read: 'everyone' }, null, ['visitors', 'everyone'], [`Setting read of list l ${PRIVATE}`]],
  ['read everyone on a shared list', null, shared({ read: 'everyone' }), null, ['visitors', 'everyone'], []],
];
for (const [name, signIn, rule, expected, list, notices] of CONFIGS) {
  test(`GIVEN state.json with ${name} WHEN it is read THEN sign-in, the list and the publish notices are BrewPage's`, () => {
    const read = parseStateConfig({ signIn, collections: { l: rule } });
    const { write, read: readers } = read.rules.get('l');
    assert.deepEqual({ signIn: read.signIn, list: [write, readers], notices: [...read.ignored, ...read.signInInvalid] }, { signIn: expected, list, notices }, name);
  });
}

test('GIVEN an unknown write word without signIn WHEN state.json is read THEN it is refused as on BrewPage', () => {
  assert.throws(() => parseStateConfig({ collections: { l: { write: 'friends' } } }),
    { code: 'invalid_argument', message: 'The data settings has a mistake: write of list l must be "visitors", "author" or "accounts". Nothing was changed.' }, 'write word');
});

test('GIVEN settings with mistakes WHEN the page opens THEN each notice carries its publish code', async (t) => {
  const dev = await open(t, { state: { signIn: { roles: ['x'], who: 'friends' } }, users: [] });
  assert.deepEqual(dev.warnings, ['notice state-config-ignored: Unknown `state` key signIn.roles ignored.', 'notice sign-in-invalid: Setting signIn.who must be "anyone" or "list"; read as "list".'], 'warnings');
});

test('GIVEN onSignIn on a page without signIn WHEN it opens THEN one warning says it never runs', async (t) => {
  const dev = await open(t, { source: on(''), state: {} });
  assert.deepEqual(dev.warnings, ['notice lambda-needs-sign-in: onSignIn is saved but does not run: this page has no sign-in. Turn it on with `signIn` in `state`.'], 'warnings');
});

// The owner signed in on the page and their `_users` calls; [saved] = a dev-state file.
async function owned(t, { saved, ...options }) {
  const stateFile = saved === undefined ? null : join(mkdtempSync(join(tmpdir(), 'bp-people-')), 'dev-state.json');
  if (stateFile !== null) writeFileSync(stateFile, JSON.stringify(saved));
  const served = await serve(t, { ...options, stateFile });
  await served.dev.signIn('owner');
  const users = async (method, path = '', body = undefined, headers = {}, cookie = 'u:owner') => {
    const { status, body: answer } = await served.send(cookie, method, `/_bp/state/v1/_users${path}`, body === undefined || typeof body === 'string' ? body : JSON.stringify(body), headers);
    return status === 200 ? timeless(answer) : [status, answer.code, answer.message].filter((v) => v !== undefined);
  };
  return { ...served, users };
}
const listed = (person, status) => ({ ...person, status, addedAt: '<time>', firstSignInAt: status === 'invited' ? null : '<time>', lastSignInAt: status === 'invited' ? null : '<time>' });
const invited = (person) => listed({ ...person, nickname: null, nicknameAuto: false }, 'invited');
const byEmail = (email, role) => ({ id: U(email), grants: role === undefined ? {} : { role }, email });
const OWN_ROW = { ...listed(OWNER, 'active'), owner: true };

const bad = (what) => [400, 'STATE_INVALID', `The request has a mistake: ${what}. Nothing was changed.`];
const GONE = [404, 'STATE_NOT_FOUND', 'Not found in this list.'];
const OFF = [404, 'STATE_UNAVAILABLE', 'Saving is not available on this page right now.'];
const NOT_OWNER = [403, 'STATE_OWNER_REQUIRED', "Only the page's owner can do this."];
const one = (row) => ({ users: [row] });
const REFUSALS = [
  ['a search over 100 characters', ['GET', `?q=${'x'.repeat(101)}`], bad('q is longer than 100 characters')],
  ['a search with a zero character', ['GET', '?q=a%00b'], bad('q must be text')],
  ['a role nobody can have', ['GET', '?role=visitor'], bad(`role must be owner, user or a role of ${ROLE}`)],
  ['a made-up cursor', ['GET', '?cursor=zzz'], bad('the cursor is not valid')],
  ['a body that is no object', ['POST', '', '[]'], bad('the body must be an object')],
  ['a body that is not JSON', ['POST', '', '{'], bad('it is not valid JSON')],
  ['no body', ['POST', '', ''], bad('the body must be an object')],
  ['no people', ['POST', '', { users: [] }], bad('send users with 1 to 100 people')],
  ['101 people', ['POST', '', { users: Array(101).fill({ email: 'a@b.cc' }) }], bad('send users with 1 to 100 people')],
  ['a person with a name', ['POST', '', one({ email: 'a@b.cc', name: 'A' })], bad('users[0] takes only email and grants')],
  ['a good row before a bad email', ['POST', '', { users: [{ email: 'a@b.cc' }, { email: 'b' }] }], bad('users[1].email is not an email address')],
  ['an email that is no text', ['POST', '', one({ email: 5 })], bad('users[0].email must be text')],
  ['no email', ['POST', '', one({ grants: {} })], bad('users[0].email is not an email address')],
  ['a bad email before a row of a wrong shape', ['POST', '', { users: [{ email: 'b' }, 5] }], bad('users[1] must be an object')],
  ['a role that is no text', ['POST', '', one({ email: 'a@b.cc', grants: { role: 5 } })], bad('users[0].grants.role must be text')],
  ["the owner's address", ['POST', '', one({ email: 'Owner@example.com' })], bad("users[0].email is the page owner's own address")],
  ['a reserved role for a new person', ['POST', '', one({ email: 'a@b.cc', grants: { role: 'owner' } })], bad(`users[0].grants.role must be null or a role of ${ROLE}`)],
  ['a body over 64 KiB', ['POST', '', `"${'x'.repeat(65536)}"`], [413, 'STATE_TOO_LARGE', 'This is too big to save in one entry. Make it shorter.']],
  ['a change of the owner', ['PATCH', `/${U('owner')}`, { grants: {} }], bad("the page's owner has every right here and can't be changed")],
  ['an empty change', ['PATCH', `/${U('Ann')}`, {}], bad('send grants or blocked in the body')],
  ['a grant BrewPage does not have', ['PATCH', `/${U('Ann')}`, { grants: { level: 1 } }], bad('grants takes only role')],
  ['blocked as a text', ['PATCH', `/${U('Ann')}`, { blocked: 'yes' }], bad('blocked in the body must be true or false')],
  ['a block of an invited person', ['PATCH', `/${U('Ann')}`, { blocked: true }], bad("an invited person who never signed in can't be blocked. Delete the invitation instead")],
  ['a role that is a number', ['PATCH', `/${U('Ann')}`, { grants: { role: 5 } }], bad('grants.role must be text')],
  ['an empty change of nobody', ['PATCH', `/${U('Nobody')}`, {}], bad('send grants or blocked in the body')],
  ['a change of nobody', ['PATCH', `/${U('Nobody')}`, { blocked: true }], GONE],
  ['a change of a stranger who never came', ['PATCH', `/${U('Zoé K')}`, { grants: {} }], GONE],
  ['a delete of the owner', ['DELETE', `/${U('owner')}`], bad("the page's owner can't be deleted")],
  ['a delete of nobody', ['DELETE', `/${U('Nobody')}`], GONE],
  ['a method that is not there', ['PUT', '', '{}'], OFF],
  ['a guest', ['GET', '', undefined, {}, 'v:visitor-1'], NOT_OWNER],
  ['a user', ['GET', '', undefined, {}, 'u:Dan'], NOT_OWNER],
  ['the owner who did not sign in here', ['GET', '', undefined, {}, 'owner'], NOT_OWNER],
  ['the owner looking as a visitor', ['GET', '', undefined, { 'X-BP-View': 'visitor' }], NOT_OWNER],
  ['no cookie', ['GET', '', undefined, {}, null], [403, 'STATE_COOKIE_REQUIRED', 'Saving is not available on this page right now.']],
  ['another origin', ['POST', '', '{}', { Origin: 'https://evil.example' }], [403, 'STATE_CROSS_ORIGIN', 'Page data can be used only from the page itself.']],
];
test('GIVEN a signIn page WHEN _users is called wrongly or by somebody else THEN each answer names the reason and nobody changes', async (t) => {
  const { dev, users } = await owned(t, {});
  await dev.as('visitor-1').signIn('Dan');
  const before = await users('GET');
  const answers = {};
  for (const [name, call] of REFUSALS) answers[name] = await users(...call);
  assert.deepEqual({ answers, after: await users('GET') }, { answers: Object.fromEntries(REFUSALS.map(([name, , expected]) => [name, expected])), after: before }, 'refused calls');
});

test('GIVEN the owner signed in WHEN they add, change, block and delete people THEN each answer, the list and the person follow', async (t) => {
  const { dev, users, send } = await owned(t, { state: { signIn: {} }, users: [USERS[0], KIM] });
  await dev.as('visitor-1').signIn('Kim');
  const seen = async () => (({ role, user }) => ({ role, user }))((await send('u:Kim', 'GET', '/_bp/state/v1')).body);
  const enter = () => outcome(dev.as('visitor-1').signIn('Kim'));
  const [kimId, fresh] = ['Kim', 'new@example.com'].map((name) => `/${U(name)}`);
  const helper = kim({ grants: { role: 'Helper' } });
  const steps = {
    add: await users('POST', '', { users: [{ email: ' New@Example.com ', grants: { role: ' Head teacher ' } }, { email: 'person-1@example.com' }] }),
    keep: await users('POST', '', one({ email: 'new@example.com' })),
    clear: await users('POST', '', one({ email: 'person-1@example.com', grants: {} })),
    grant: await users('PATCH', kimId, { grants: { role: 'Helper' } }),
    granted: await seen(),
    block: await users('PATCH', kimId, { blocked: true }),
    blocked: [await seen(), await enter()],
    unblock: await users('PATCH', kimId, { blocked: false }),
    ungrant: await users('PATCH', kimId, { grants: { role: null } }),
    list: await users('GET'),
    remove: [(await send('u:owner', 'DELETE', `/_bp/state/v1/_users${kimId}`)).status, (await send('u:owner', 'DELETE', `/_bp/state/v1/_users${fresh}`)).status, await users('DELETE', kimId)],
    removed: await seen(),
    rest: await users('GET'),
  };
  const back = await enter();
  const rowOfAnn = (role) => ({ ...invited(byEmail('person-1@example.com', role)), id: U('Ann') });
  const freshRow = invited(byEmail('new@example.com', 'Head teacher'));
  assert.deepEqual({ ...steps, back: [/^u_[0-9a-f]{16}$/.test(back.id), back.id === U('Kim'), { ...back, id: '' }] }, {
    add: { added: 1, updated: 1, items: [freshRow, rowOfAnn('teacher')] },
    keep: { added: 0, updated: 1, items: [freshRow] },
    clear: { added: 0, updated: 1, items: [rowOfAnn()] },
    grant: listed(helper, 'active'),
    granted: { role: 'Helper', user: helper },
    block: listed(helper, 'blocked'),
    blocked: [{ role: 'visitor', user: null }, REFUSED],
    unblock: listed(helper, 'active'),
    ungrant: listed(kim(), 'active'),
    list: { items: [OWN_ROW, freshRow, listed(kim(), 'active'), rowOfAnn()], next: null, roles: ['Head teacher'] },
    remove: [204, 204, GONE],
    removed: { role: 'visitor', user: null },
    rest: { items: [OWN_ROW, rowOfAnn()], next: null, roles: [] },
    back: [true, false, { ...kim(), id: '' }],
  }, 'people of the page');
});

test('GIVEN a page for listed people WHEN the owner invites an account and a new address THEN both sign in as the invited person', async (t) => {
  const { dev, users } = await owned(t, { state: { signIn: { who: 'list' } }, users: [KIM] });
  const enter = (name) => outcome(dev.as('visitor-1').signIn(name));
  const before = await enter('Kim');
  await users('POST', '', { users: [{ email: 'KIM@example.com', grants: { role: 'Helper' } }, { email: 'new@example.com' }] });
  const { nickname, ...fresh } = await enter('new@example.com');
  const person = { ...byEmail('kim@example.com', 'Helper'), nickname: 'Kimi', nicknameAuto: false };
  assert.deepEqual({ before, kim: await enter('Kim'), fresh, random: /^anon-[a-z]+-[a-z]+-[0-9]{4}$/.test(nickname), rows: (await users('GET', '?role=Helper')).items }, {
    before: REFUSED, kim: person, fresh: { ...byEmail('new@example.com'), nicknameAuto: true }, random: true, rows: [listed(person, 'active')],
  }, 'taken invitations');
});

test('GIVEN 120 people added in groups of one moment WHEN the owner reads page after page and adds one between THEN nobody is missing or twice', async (t) => {
  const people = Array.from({ length: 120 }, (_, i) => ({ email: `p${i}@example.com`, listed: true, role: `role ${i % 60}`, addedAt: 1000 * (1 + Math.floor(i / 7)) }));
  const { users } = await owned(t, { users: [], saved: { users: Object.fromEntries(people.map((p) => [p.email, p])) } });
  const first = await users('GET');
  await users('POST', '', one({ email: 'late@example.com' }));
  const second = await users('GET', `?cursor=${first.next}`);
  const third = await users('GET', `?cursor=${second.next}`);
  const order = [...people].sort((a, b) => b.addedAt - a.addedAt || (U(a.email) < U(b.email) ? -1 : 1)).map((p) => U(p.email));
  assert.deepEqual([first, second, third].map(({ items, next, ...rest }) => ({ ids: items.map((p) => p.id), more: next !== null, ...rest })), [
    { ids: [U('owner'), ...order.slice(0, 50)], more: true, roles: people.slice(0, 60).map((p) => p.role).sort().slice(0, 50) },
    { ids: order.slice(50, 100), more: true },
    { ids: order.slice(100), more: false },
  ], 'pages');
});

test('GIVEN 9,999 people WHEN more are added THEN the 10,000th fits, the next is refused, and known ones still change', async (t) => {
  const { users } = await owned(t, { users: [], saved: { users: Object.fromEntries(Array.from({ length: 9999 }, (_, i) => [`p${i}@example.com`, { email: `p${i}@example.com`, listed: true, addedAt: 1 }])) } });
  const full = [409, 'STATE_USERS_FULL', 'This user list is full (10,000 people).'];
  const added = async (...emails) => {
    const answer = await users('POST', '', { users: emails.map((email) => ({ email })) });
    return Array.isArray(answer) ? answer : [answer.added, answer.updated];
  };
  assert.deepEqual([await added('a@b.cc', 'b@b.cc'), await added('a@b.cc'), await added('b@b.cc'), await added('a@b.cc', 'p1@example.com')], [full, [1, 0], full, [0, 2]], 'cap');
});

const SEEKERS = [
  { name: '1', nickname: 'Per%cent', email: 'hidden@example.com', firstName: 'Secret', share: [], listed: false }, { name: '2', nickname: 'Perxcent', listed: false },
  { name: '3', nickname: 'Under_score', listed: false }, { name: '4', nickname: 'Underxscore', listed: false },
  { name: '5', nickname: 'Annie', email: 'ann@school.example', firstName: 'Ann', lastName: 'Lee', share: ['email', 'name'], role: 'Head teacher', listed: false },
];
const SEARCHES = [
  ['a percent sign', { q: 'r%c' }, ['Per%cent']],
  ['an underscore', { q: 'r_s' }, ['Under_score']],
  ['a nickname in another case with spaces around', { q: ' ANNIE ' }, ['Annie']],
  ['both names', { q: 'ann lee' }, ['Annie']],
  ['a shared email', { q: '@school' }, ['Annie']],
  ['a role', { q: 'head' }, ['Annie']],
  ['an id', { q: U('5') }, ['Annie']],
  ['an email that was not shared', { q: 'hidden@example.com' }, []],
  ['a name that was not shared', { q: 'secret' }, []],
  ['the role filter', { role: 'Head teacher' }, ['Annie']],
  ['the role filter in another case', { role: 'head teacher' }, []],
  ['people without a role', { role: 'user' }, ['Under_score', 'Underxscore', 'Per%cent', 'Perxcent']],
  ['the owner', { role: 'owner' }, [OWNER.nickname]],
  ['a search among people without a role', { q: 'under', role: 'user' }, ['Under_score', 'Underxscore']],
];
test('GIVEN people who shared different things WHEN the owner searches THEN only shared texts are found, letter for letter', async (t) => {
  const { dev, users } = await owned(t, { state: { signIn: { ask: { email: 'optional', name: 'optional' } } }, users: SEEKERS });
  for (const { name } of SEEKERS) await dev.as('visitor-1').signIn(name);
  await users('PATCH', `/${U('5')}`, { grants: { role: 'Head teacher' } });
  const found = {};
  for (const [name, query] of SEARCHES) found[name] = (await users('GET', `?${new URLSearchParams(query)}`)).items.map((p) => p.nickname).sort();
  assert.deepEqual(found, Object.fromEntries(SEARCHES.map(([name, , expected]) => [name, [...expected].sort()])), 'searches');
});

test('GIVEN entries of a user and a guest WHEN the owner reads them all THEN each names its person, and nobody else gets that', async (t) => {
  const { dev, send } = await owned(t, {});
  await dev.entry('notes', 1, { as: { user: 'Ann' }, key: 'a' });
  await dev.entry('notes', 2, { as: 'visitor-1', key: 'g' });
  const all = async (cookie) => (await send(cookie, 'GET', '/_bp/state/v1/notes?scope=all&order=createdAt')).body.items.map(({ key, visitor, user }) => ({ key, visitor, user }));
  const [ann, guest] = [V('Ann'), GUEST].map((id) => id.slice(2, 8));
  const named = [{ key: 'a', visitor: ann, user: U('Ann') }, { key: 'g', visitor: guest, user: null }];
  assert.deepEqual({ signedIn: await all('u:owner'), session: await all('owner'), ann: await all('u:Ann') }, { signedIn: named, session: named, ann: [{ key: 'a', visitor: undefined, user: undefined }] }, 'writers');
});

test('GIVEN a page without signIn WHEN its data, viewer and code are read THEN every byte is as before visitor sign-in', async (t) => {
  const source = `${SHOW} export function beforeWrite() {} export function onEntry() {}`;
  const { dev, base } = await serve(t, { source, state: {} });
  await dev.entry('notes', 1, { key: 'k' });
  await dev.call('me', null, { as: { name: 'member-1', signedIn: true } });
  const raw = async (cookie, path) => (await (await fetch(base + path, { headers: { 'X-BP-State': '1', 'X-BP-View': 'visitor', Cookie: `bp-dev-v=${cookie}` } })).text())
    .replace(/"\d{4}-\d\d-\d\dT[\d:.]+Z"/g, '"<time>"').replace(/"id":"[\w-]{22}"/g, '"id":"<id>"').replace(/localhost:\d+/, 'localhost');
  const guest = `{"id":"${GUEST}","signedIn":false,"role":null}`;
  assert.deepEqual({
    ping: await raw('v:visitor-1', '/_bp/state/v1'), member: await raw('m:member-1', '/_bp/state/v1'), owner: await raw('owner', '/_bp/state/v1'),
    all: await raw('owner', '/_bp/state/v1/notes?scope=all'), state: await raw('v:visitor-1', '/_bp/dev/api/state'), entries: await raw('v:visitor-1', '/_bp/dev/api/entries'),
    told: dev.runs().map((r) => JSON.stringify(r.event.visitor)),
  }, {
    ping: '{"v":1,"visitor":true,"storageMaxBytes":16384,"role":"visitor","statsEvery":5,"identity":"anonymous","saved":true}',
    member: '{"v":1,"visitor":true,"storageMaxBytes":16384,"role":"visitor","statsEvery":5,"identity":"account","saved":false}',
    owner: '{"v":1,"visitor":true,"storageMaxBytes":16384,"role":"owner","statsEvery":5,"identity":"anonymous","saved":false}',
    all: `{"items":[{"key":"k","id":"<id>","value":1,"version":1,"mine":false,"visitor":"${GUEST.slice(2, 8)}","createdAt":"<time>","updatedAt":"<time>"}],"next":null,"role":"owner"}`,
    state: '{"page":{"url":"http://localhost/","kind":"html"},"handlers":["onEntry","beforeWrite"],"endpoints":["me"],"as":"v:visitor-1"}',
    entries: `{"notes":[{"id":"<id>","key":"k","value":1,"visitor":"${GUEST}","createdAt":"<time>","updatedAt":"<time>","version":1}]}`,
    told: [guest, guest, `{"id":"v_${hex('member-1')}","signedIn":true,"role":null}`],
  }, 'plain page');
});
