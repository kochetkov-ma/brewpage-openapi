// createDev() rows: the four 02-api examples, trigger allowlist and caps, outcome texts equal to the synced core, TZ, engine identity.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createDev } from '../dist/dev/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEXTS = JSON.parse(readFileSync(join(ROOT, 'lambda/runner/core/texts.json'), 'utf8'));
const LIMITS = JSON.parse(readFileSync(join(ROOT, 'lambda/runner/core/limits.json'), 'utf8'));
const NO_DIR = join(ROOT, 'test/fixtures/no-such-project');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const V1 = 'v_3e00f4223834b555';
// brewpage-app LambdaErrors.kt: what the page gets from a failed or timed-out endpoint run.
const FAILED = { code: 'lambda_failed', message: "The page's server code could not answer this request." };
const TIMEOUT = { code: 'timeout', message: "The page's server code took too long to answer." };
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));

async function open(t, options) {
  const dev = await createDev({ dir: NO_DIR, ...options });
  t.after(() => dev.close());
  return dev;
}

const failure = (promise) => promise.then(
  (value) => ({ value }),
  (e) => ({ code: e.code, message: e.message }),
);

// 02-api "Examples", verbatim (example 2 takes its closing date as a row parameter).
const EX1 = `const SLOTS = ["mon-10", "mon-11", "tue-10"];
export const endpoints = {
  async book(req, bp) {
    const { slot, name } = req.body || {};
    if (!SLOTS.includes(slot) || !name) return { ok: false, error: "Pick a slot and enter your name." };
    const taken = await bp.data.create("slots", slot, { taken: true });
    if (!taken) return { ok: false, error: "Sorry, this slot was just taken." };
    await bp.data.add("bookings", { slot, name, visitor: req.visitor.id });
    await bp.notify.owner({ title: "New booking", text: \`\${name}, \${slot}\` });
    return { ok: true };
  }
};`;
const EX2 = `export function beforeWrite(event) {
  if (event.collection !== "signups") return;
  if (Date.now() > Date.parse("2026-12-20T18:00:00Z")) {
    return { refuse: "Sign-up closed on 20 December." };
  }
  const email = String(event.value.email || "").trim().toLowerCase();
  if (!email.includes("@")) return { refuse: "Please enter a valid email." };
  return { value: { ...event.value, email } };
}`;
const EX3 = `export async function onEntry(event, bp) {
  if (event.collection !== "orders") return;
  const res = await fetch("https://api.example.com/rates?base=EUR");
  if (!res.ok) { console.warn("rates unavailable", res.status); return; }
  const data = await res.json();
  await bp.data.set("rates", "eur", { usd: data.rates.USD, at: new Date().toISOString() });
}`;
const EX4 = `export async function onComment(event, bp) {
  const text = event.comment.text.toLowerCase();
  if (/casino|giveaway|free money/.test(text)) {
    await bp.comments.remove(event.comment.id);
    console.log("removed comment", event.comment.id);
    return;
  }
  if (!event.comment.parentId) await bp.comments.reply(event.comment.id, "Thanks for your comment!");
}`;
const RATES = 'https://api.example.com/rates?base=EUR';
const values = (dev, list) => dev.data.list(list).map((e) => ({ key: e.key, value: e.value, visitor: e.visitor }));

const EXAMPLES = [
  {
    name: 'example 1: atomic slot booking endpoint',
    options: { source: EX1, state: { collections: { slots: { mode: 'shared', write: 'author' } } } },
    act: async (dev) => ({
      answers: [
        await dev.call('book', { slot: 'mon-10', name: 'Ada' }),
        await dev.call('book', { slot: 'mon-10', name: 'Bob' }, { as: 'visitor-2' }),
        await dev.call('book', { slot: 'wed-10', name: 'Cy' }),
      ],
      slots: values(dev, 'slots'),
      bookings: dev.data.list('bookings').map((e) => e.value),
      notices: dev.notices(),
      visitorSave: await failure(dev.entry('slots', { taken: true }, { key: 'tue-10' })),
    }),
    expected: {
      answers: [{ ok: true }, { ok: false, error: 'Sorry, this slot was just taken.' }, { ok: false, error: 'Pick a slot and enter your name.' }],
      slots: [{ key: 'mon-10', value: { taken: true }, visitor: null }],
      bookings: [{ slot: 'mon-10', name: 'Ada', visitor: V1 }],
      notices: [{ title: 'New booking', text: 'Ada, mon-10' }],
      visitorSave: { code: 'mode_forbidden', message: "Only the page's author can change this list." },
    },
  },
  {
    name: 'example 2: open form normalises the email, refuses a bad one, ignores other lists',
    options: { source: EX2.replace('2026-12-20T18:00:00Z', '2099-12-20T18:00:00Z') },
    act: async (dev) => ({
      saved: await failure(dev.entry('signups', { email: ' Ana@Example.org ' }, { key: 'ana' }).then((r) => r.key)),
      bad: await failure(dev.entry('signups', { email: 'nope' })),
      other: await failure(dev.entry('notes', { text: 'hi' }, { key: 'n1' }).then((r) => r.key)),
      signups: values(dev, 'signups'),
      notes: values(dev, 'notes'),
    }),
    expected: {
      saved: { value: 'ana' },
      bad: { code: 'refused', message: 'Please enter a valid email.' },
      other: { value: 'n1' },
      signups: [{ key: 'ana', value: { email: 'ana@example.org' }, visitor: V1 }],
      notes: [{ key: 'n1', value: { text: 'hi' }, visitor: V1 }],
    },
  },
  {
    name: 'example 2: closed form refuses with the owner text',
    options: { source: EX2.replace('2026-12-20T18:00:00Z', '2020-12-20T18:00:00Z') },
    act: async (dev) => ({ save: await failure(dev.entry('signups', { email: 'ana@example.org' })), signups: values(dev, 'signups') }),
    expected: { save: { code: 'refused', message: 'Sign-up closed on 20 December.' }, signups: [] },
  },
  {
    name: 'example 3: fetch and store after an order',
    options: { source: EX3, fetch: { [RATES]: { body: { rates: { USD: 1.08 } } } } },
    act: async (dev) => {
      await dev.entry('orders', { item: 'tea' });
      const [rate] = values(dev, 'rates');
      return { rate: { ...rate, value: { ...rate.value, at: ISO.test(rate.value.at) } }, calls: dev.runs()[0].calls.map((c) => c.op), logs: dev.logs() };
    },
    expected: { rate: { key: 'eur', value: { usd: 1.08, at: true }, visitor: null }, calls: ['fetch', 'data.set'], logs: [] },
  },
  {
    name: 'example 3: rates down logs a warning and stores nothing',
    options: { source: EX3, fetch: { [RATES]: { status: 503, body: 'down' } } },
    act: async (dev) => {
      await dev.entry('orders', { item: 'tea' });
      return { rates: values(dev, 'rates'), logs: dev.logs(), outcome: dev.runs()[0].outcome };
    },
    expected: { rates: [], logs: [{ level: 'warn', text: 'rates unavailable 503' }], outcome: 'ok' },
  },
  {
    name: 'example 4: comment moderation removes spam and thanks the rest',
    options: { source: EX4 },
    act: async (dev) => {
      const spam = await dev.comment('Win FREE MONEY now');
      const kind = await dev.comment('Lovely page');
      return {
        comments: dev.comments().map((c) => ({ parent: c.parentId === kind.id ? 'kind' : c.parentId, author: c.author, text: c.text })),
        logs: dev.logs().map((l) => l.text === `removed comment ${spam.id}`),
        visitors: dev.runs().map((r) => r.event.visitor),
      };
    },
    expected: {
      comments: [{ parent: null, author: 'visitor', text: 'Lovely page' }, { parent: 'kind', author: 'owner', text: 'Thanks for your comment!' }],
      logs: [true],
      visitors: [{ id: null, signedIn: false, role: null }, { id: null, signedIn: false, role: null }],
    },
  },
];

for (const row of EXAMPLES) {
  test(`GIVEN 02-api ${row.name} WHEN it runs on createDev THEN answers, data and notices are exact`, async (t) => {
    const dev = await open(t, row.options);
    assert.deepEqual(await row.act(dev), row.expected, row.name);
  });
}

// One endpoint `go` per row; the answer is what the call returned or `code: message` of what it threw.
const tryIt = (body) => `export const endpoints = { async go(req, bp) { try { return await (async () => { ${body} })(); } catch (e) { return e.code + ": " + e.message; } } };`;
const refused = (url) => `not_allowed: fetch refused: ${url} is not a public https:// address. Only public https:// URLs work.`;
const BW_ONLY = (op) => `not_allowed: ${op} is not available in beforeWrite: it may only read with bp.data.get, bp.data.list and bp.data.count. Do it in onEntry, which runs after the save.`;
const BAD_CHANNELS = 'invalid_argument: bp.notify.owner: channels must be a list of "telegram" and "email", or left out.';

const ENDPOINT_ROWS = [
  ['private and non-https fetch targets', "const out = []; for (const u of ['http://example.com/', 'https://example.com:8443/', 'https://127.0.0.1/', 'https://2130706433/', 'https://10.0.0.5/', 'https://169.254.169.254/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://localhost/', 'https://postgres/', 'https://user:pw@example.com/']) { try { await fetch(u); out.push('ok'); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", {}, [
    refused('http://example.com/'), refused('https://example.com:8443/'), refused('https://127.0.0.1/'), refused('https://2130706433/'), refused('https://10.0.0.5/'),
    refused('https://169.254.169.254/'), refused('https://[::1]/'), refused('https://[::ffff:127.0.0.1]/'), refused('https://localhost/'), refused('https://postgres/'), refused('https://user:pw@example.com/'),
  ]],
  ['own host fetch', "await fetch('https://localdev.example/x');", { url: 'https://localdev.example/' }, "not_allowed: fetch refused: https://localdev.example/x is this page's own address; use a relative path such as ./data.json for your own site."],
  ['unstubbed fetch without network', "await fetch('https://api.example.com/none');", {}, 'unavailable: fetch: https://api.example.com/none has no stub answer in createDev({ fetch }); add one, or pass network: true (CLI: --network) to call the real address.'],
  ['4th fetch in an endpoint', "const out = []; for (let i = 0; i < 4; i++) { try { out.push((await fetch('https://api.example.com/x')).status); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", { fetch: { 'https://api.example.com/x': { status: 204 } } }, [204, 204, 204, 'quota: fetch: at most 3 per run of go.']],
  ['4th owner notice', "const out = []; for (let i = 0; i < 4; i++) { try { out.push(await bp.notify.owner({ title: 't' + i, text: 'x' })); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", {}, [{ sent: true }, { sent: true }, { sent: true }, 'quota: bp.notify.owner: at most 3 per run of go.']],
  ['owner notices with only whitespace, controls or line breaks (B3)', "const out = []; for (const m of [{ title: ' \\t ', text: 'x' }, { title: 't', text: '\\u202e \\n' }, { title: ' Hi\\nthere ', text: '\\u0007ok' }]) { try { out.push(await bp.notify.owner(m)); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", {}, [
    'invalid_argument: bp.notify.owner needs {title, text}: title 1-80 and text 1-500 characters.',
    'invalid_argument: bp.notify.owner needs {title, text}: title 1-80 and text 1-500 characters.',
    { sent: true },
  ]],
  ['bp.account on a kv store and a json document (B3)', "const out = []; for (const f of [() => bp.account.read({ type: 'kv', namespace: 'ns1', id: 'k1' }), () => bp.account.data({ type: 'json', namespace: 'ns1', id: 'j1' }).get('l', 'k'), () => bp.account.read({ type: 'json', namespace: 'ns1', id: 'j1' })]) { try { out.push(await f()); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", {
    accountRead: true, account: [{ type: 'kv', namespace: 'ns1', id: 'k1' }, { type: 'json', namespace: 'ns1', id: 'j1', contentType: 'application/json', text: '{"a":1}' }],
  }, [
    'not_found: bp.account: ref must be {type, namespace, id} from bp.account.list() of your own profile.',
    'not_found: bp.account: ref must be {type, namespace, id} from bp.account.list() of your own profile.',
    { type: 'json', contentType: 'application/json', text: '{"a":1}' },
  ]],
  ['notify channels refused before the other fields and never counted', "const out = []; for (const m of [{ channels: ['mail'] }, { channels: 'email', title: 't', text: 'x' }, { channels: { 0: 'email' }, title: 't', text: 'x' }, { channels: ['email', null], title: 't', text: 'x' }, { channels: ['Email'], title: 't', text: 'x', link: 'https://other.example/' }, { channels: ['email'], text: 'x', link: 'https://other.example/' }, { channels: ['email'], title: 't', text: 'x' }]) { try { out.push(await bp.notify.owner(m)); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", {}, [
    BAD_CHANNELS, BAD_CHANNELS, BAD_CHANNELS, BAD_CHANNELS, BAD_CHANNELS,
    'invalid_argument: bp.notify.owner needs {title, text}: title 1-80 and text 1-500 characters.',
    { sent: true },
  ]],
  ['notice links with a user part, whitespace or a control character, then an encoded one', "const out = []; for (const link of ['https://paypal.com@localdev.example/', 'https://:pw@localdev.example/', 'https://localdev.example/a b', ' https://localdev.example/', 'https://localdev.example/a\\nb', 'https://localdev.example/\\u0001', 'https://localdev.example/\\u0085', 'https://localdev.example/\\u00a0', 'https://localdev.example/a%20b?day=1#x']) { try { out.push(await bp.notify.owner({ title: 't', text: 'x', link })); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", { url: 'https://localdev.example/' }, [
    ...Array(8).fill("invalid_argument: bp.notify.owner: link must be an address on this page's own host."), { sent: true },
  ]],
  ['site write on an HTML page', "return await bp.site.write('data/a.json', '{}');", {}, 'not_allowed: bp.site.write works only on sites; this page is one HTML page.'],
  ['account read without the owner setting', 'return await bp.account.list();', {}, 'not_granted: bp.account needs the owner switch "Reads your other pages" for this page: turn it on in the manage page or with publication_settings lambda.accountRead.'],
  ['account read with the owner setting', "const l = await bp.account.list(); return [l, await bp.account.read(l.items[0]), await bp.account.data(l.items[0]).get('votes', 'a')];", {
    accountRead: true, account: [{ type: 'html', namespace: 'cornfield', id: 'aB3dE5fG7h', title: 'Poll', createdAt: '2026-12-01T00:00:00Z', text: '<h1>Poll</h1>', data: { votes: { a: { n: 2 } } } }],
  }, [
    { items: [{ type: 'html', namespace: 'cornfield', id: 'aB3dE5fG7h', title: 'Poll', url: 'https://brewpage.app/cornfield/aB3dE5fG7h', createdAt: '2026-12-01T00:00:00Z', expiresAt: null }], next: null },
    { type: 'html', contentType: 'text/html', text: '<h1>Poll</h1>' },
    { n: 2 },
  ]],
  ['shared-list value check and doc cap', "const out = []; for (const v of [{ img: 'data:image/png;base64,AAAA' }, { blob: 'A'.repeat(1025) }, { big: 'x'.repeat(16400) }, { ok: 'A'.repeat(1024) }]) { try { out.push((await bp.data.set('board', 'k', v)).version); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", { state: { collections: { board: 'shared' } } }, [
    "refused: This can't be saved in a shared list. Use text and numbers, and link to files instead of embedding them.",
    "refused: This can't be saved in a shared list. Use text and numbers, and link to files instead of embedding them.",
    'too_large: This is too big to save in one entry. Make it shorter.',
    1,
  ]],
  ['list, count and remove over author entries', "for (const [k, c] of [['a', 'red'], ['b', 'blue'], ['c', 'red']]) await bp.data.set('votes', k, { c }); return [await bp.data.list('votes', { where: { c: 'red' }, order: '-createdAt', limit: 1 }).then((p) => [p.items.map((i) => i.key), p.next]), await bp.data.count('votes', { countBy: 'c' }), await bp.data.remove('votes', 'a'), await bp.data.remove('votes', 'a'), await bp.data.create('votes', 'b', {}), await bp.data.get('votes', 'zz')];", {}, [
    [['c'], '1'], { count: 3, by: { red: 2, blue: 1 } }, true, false, null, null,
  ]],
  ['bad list name and key', "const out = []; for (const f of [() => bp.data.get('Bad', 'k'), () => bp.data.get('ok', '_k')]) { try { await f(); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;", {}, [
    'invalid_argument: list name "Bad" is not allowed: use a-z first, then a-z, 0-9, _ or -, at most 32 characters.',
    'invalid_argument: entry name "_k" is not allowed: use A-Z, a-z, 0-9, _, . and -, not starting with _ and not . or .., up to 128 characters.',
  ]],
];

for (const [name, body, options, expected] of ENDPOINT_ROWS) {
  test(`GIVEN an endpoint with ${name} WHEN the page calls it THEN the op answers as the server spec says`, async (t) => {
    const dev = await open(t, { source: tryIt(body), ...options });
    assert.deepEqual(await dev.call('go', null), expected, name);
  });
}

// The contract corpus compares a notice's title and text only: the captured channels are asserted here.
const NOTICE_ROWS = [
  ['channels left out', '', {}],
  ['channels null', 'channels: null', {}],
  ['channels an empty list', 'channels: []', { channels: [] }],
  ['channels telegram', "channels: ['telegram']", { channels: ['telegram'] }],
  ['channels email', "channels: ['email']", { channels: ['email'] }],
  ['channels both, repeated, beside an address and a chat id', "channels: ['email', 'telegram', 'email'], to: 'x@example.com', email: 'x@example.com', chatId: 1", { channels: ['email', 'telegram'] }],
  ['every kind of line break in title and text', "title: 'New\\rbooking\\r\\nnow', text: 'a\\nb\\rc\\r\\nd\\u000Be\\u000Cf\\u0085g\\u2028h\\u2029i'", { title: 'New booking now', text: 'a b c d e f g h i' }],
];

for (const [name, field, captured] of NOTICE_ROWS) {
  test(`GIVEN notify ${name} WHEN the endpoint notifies the owner THEN the captured notice is exact, on one line, with channels only when given`, async (t) => {
    const dev = await open(t, { source: tryIt(`return await bp.notify.owner({ title: 't', text: 'x', ${field} });`) });
    assert.deepEqual({ answer: await dev.call('go'), notices: dev.notices() }, { answer: { sent: true }, notices: [{ title: 't', text: 'x', ...captured }] }, name);
  });
}

test('GIVEN a site folder WHEN an endpoint lists, reads and writes members THEN only data members are written, 2 per run', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bp-dev-site-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'index.html'), '<h1>Menu</h1>');
  writeFileSync(join(dir, 'data/menu.json'), '{"tea":2}');
  writeFileSync(join(dir, 'lambda.js'), tryIt("const out = [await bp.site.list(), await (await fetch('./data/menu.json')).json(), (await fetch('./missing.json')).status]; for (const p of ['../x.json', '_bp/a.json', 'page.html', 'lambda.js', 'out/a.json', 'out/b.csv', 'out/c.txt']) { try { out.push(await bp.site.write(p, 'v')); } catch (e) { out.push(e.code + ': ' + e.message); } } return out;"));
  writeFileSync(join(dir, 'state.json'), '{}');
  const dev = await open(t, { dir });
  const refusedPath = (p) => `not_allowed: bp.site.write: "${p}" is not allowed; write only .json, .txt or .csv files, never lambda.js or under _bp/.`;
  assert.deepEqual(
    { answer: await dev.call('go'), site: dev.site() },
    {
      answer: [
        [{ path: 'data/menu.json', contentType: 'application/json', sizeBytes: 9 }, { path: 'index.html', contentType: 'text/html', sizeBytes: 13 }],
        { tea: 2 },
        404,
        refusedPath('../x.json'), refusedPath('_bp/a.json'), refusedPath('page.html'), refusedPath('lambda.js'),
        { path: 'out/a.json', sizeBytes: 1 }, 'quota: bp.site.write: at most 2 per run of go.', 'quota: bp.site.write: at most 2 per run of go.',
      ],
      site: { 'data/menu.json': '{"tea":2}', 'index.html': '<h1>Menu</h1>', 'out/a.json': 'v' },
    },
    'members exclude lambda.js and state.json; "../x.json" passes the plausibility check and spends a write as on the server',
  );
});

test('GIVEN beforeWrite calling a write, fetch, notify and site op WHEN a visitor saves THEN each call is refused not_allowed and the save goes on', async (t) => {
  const dev = await open(t, {
    source: "export async function beforeWrite(event, bp) { for (const f of [() => bp.data.set('l', 'k', 1), () => fetch('https://api.example.com/'), () => bp.notify.owner({ title: 't', text: 'x' }), () => bp.site.list(), () => bp.data.get('l', 'k')]) { try { await f(); } catch (e) {} } }",
    limits: { before_write: { wallMs: 10000 } },
  });
  const saved = await dev.entry('notes', { text: 'hi' }, { key: 'n1' });
  assert.deepEqual(
    { saved: saved.key, calls: dev.runs()[0].calls.map((c) => c.error ? `${c.error.code}: ${c.error.message}` : c.ok) },
    { saved: 'n1', calls: [BW_ONLY('bp.data.set'), BW_ONLY('fetch'), BW_ONLY('bp.notify.owner'), BW_ONLY('bp.site.list'), null] },
    'per-trigger allowlist: beforeWrite reads bp.data only (run.before-write.* = 0)',
  );
});

// brewpage-app StateCode.REFUSED and LambdaBeforeWrite: the save's answer, and the run's outcome and error in the owner history.
const GENERIC = { code: 'refused', message: 'This page could not accept that right now. Please try again.' };
const TOO_LARGE = 'This is too big to save in one entry. Make it shorter.';
const BEFORE_WRITE_ROWS = [
  ['a throw', 'throw new Error("boom");', GENERIC, { outcome: 'threw', error: 'Error: boom' }],
  // The tick cap trips first only off the 300 ms wall race (a loaded host reaches the wall): the row raises the wall, as the core's own tests.
  ['an endless loop', 'while (true) {}', GENERIC, { outcome: 'cpu', error: `LimitError: ${fill(TEXTS.limit.cpu, LIMITS.trigger.before_write)}` }, { limits: { before_write: { wallMs: 60000 } } }],
  ['a bad return', 'return { ok: false };', GENERIC, { outcome: 'threw', error: 'TypeError: beforeWrite must return nothing, { refuse: "text" } or { value: json }; the save was refused.' }],
  ['an owner text with controls over 200 chars', `return { refuse: "\\u0007\\u200eNo" + "!".repeat(300) + " " };`, { code: 'refused', message: 'No' + '!'.repeat(198) }, { outcome: 'ok', error: 'Refused: No' + '!'.repeat(198) }],
  ['an owner text of only controls and spaces', 'return { refuse: " \\u202e\\t " };', GENERIC, { outcome: 'ok', error: `Refused: ${GENERIC.message}` }],
  ['a replacement over the doc cap', 'return { value: "x".repeat(20000) };', { code: 'too_large', message: TOO_LARGE }, { outcome: 'threw', error: `TypeError: beforeWrite returned a value this list cannot save: ${TOO_LARGE}` }],
];

for (const [name, body, expected, run, options = {}] of BEFORE_WRITE_ROWS) {
  test(`GIVEN beforeWrite with ${name} WHEN a visitor saves THEN the save and the run record are as on the server (A7, B5)`, async (t) => {
    const dev = await open(t, { source: `export function beforeWrite(event) { ${body} }`, ...options });
    const save = await failure(dev.entry('notes', { text: 'hi' }));
    const [r] = dev.runs();
    assert.deepEqual({ save, notes: dev.data.list('notes'), run: { outcome: r.outcome, error: r.error && `${r.error.name}: ${r.error.message}` } }, { save: expected, notes: [], run }, name);
  });
}

test('GIVEN beforeWrite WHEN a visitor adds and sets entries THEN event.op is "set" for both, as the server cannot tell them apart (B5)', async (t) => {
  const dev = await open(t, { source: 'export function beforeWrite(event) { console.log(event.op, event.type, event.collection); }' });
  await dev.entry('notes', { text: 'a' });
  await dev.entry('notes', { text: 'b' }, { key: 'k1' });
  assert.deepEqual(dev.logs().map((l) => l.text), ['set write notes', 'set write notes'], 'event.op');
});

// Outcome rows: the stored run error must be the synced core's text (the server's runner returns the same bytes).
const ep = LIMITS.trigger.endpoint;
const limitText = (outcome) => ({ name: 'LimitError', message: fill(TEXTS.limit[outcome], { ...ep, ...LIMITS.run, memoryMiB: LIMITS.run.memoryBytes / 1048576 }) });
const OUTCOME_ROWS = [
  ['cpu', 'while (true) {}', { limits: { endpoint: { wallMs: 60000 } } }, limitText('cpu'), TIMEOUT],
  ['memory', 'const a = []; for (;;) a.push(new Array(1e6).fill(1));', {}, limitText('memory'), FAILED],
  ['stack', 'function f() { f(); } f();', {}, limitText('stack'), FAILED],
  ['host_calls', "for (let i = 0; i < 40; i++) await bp.data.get('l', 'k');", {}, limitText('host_calls'), FAILED],
  ['threw', 'throw new RangeError("boom");', {}, { name: 'RangeError', message: 'boom' }, FAILED],
  ['output', 'return 10n;', {}, { name: 'TypeError', message: fill(TEXTS.outputNotJson, { reason: 'BigInt are forbidden in JSON.stringify' }) }, FAILED],
  ['wall', "await fetch('https://api.example.com/slow');", { fetch: { 'https://api.example.com/slow': () => new Promise((r) => setTimeout(() => r({ body: 'late' }), ep.wallMs + 100)) } }, limitText('wall'), TIMEOUT],
];

for (const [outcome, body, options, error, page] of OUTCOME_ROWS) {
  test(`GIVEN an endpoint ending ${outcome} WHEN called THEN the run text equals the core text and the page gets ${page.code}`, async (t) => {
    const dev = await open(t, { source: `export const endpoints = { async go(req, bp) { ${body} } };`, ...options });
    const answer = await failure(dev.call('go'));
    const [run] = dev.runs();
    assert.deepEqual({ answer, outcome: run.outcome, error: { name: run.error.name, message: run.error.message } }, { answer: page, outcome, error }, outcome);
  });
}

test('GIVEN a lambda.js that does not pass the publish check WHEN createDev starts THEN it rejects with the check text', async () => {
  const rows = await Promise.all(['export const x = 1;', 'export function onEntry( {', 'export const endpoints = { a() {}, b() {}, c() {} };'].map((source) => failure(createDev({ source, dir: NO_DIR }))));
  assert.deepEqual(rows, [
    { code: 'invalid_argument', message: `lambda.js was not accepted: ${TEXTS.exportsNone}` },
    { code: 'invalid_argument', message: 'lambda.js line 1, column 27 has a syntax error: invalid property name' },
    { code: 'invalid_argument', message: `lambda.js was not accepted: ${fill(TEXTS.exportsEndpointCount, { count: 3, max: 2 })}` },
  ], 'publish check messages (brewpage-app LambdaErrors.syntax/refused)');
});

// brewpage-app StateConfigValidator: unknown keys -> `state-config-ignored`, first 5 named, then one summary.
const IGNORED = (key) => `notice state-config-ignored: Unknown \`state\` key ${key} ignored.`;
const COMMENTS = 'onComment: on BrewPage it runs only where visitors can comment (public pages, else turn comments on: manage page Comments or MCP publication_settings comments); here comments are always on.';
const WARNING_ROWS = [
  ['a bare list rule and a misspelt rule key', 'export function onEntry() {}', { bookings: { mode: 'shared' }, collections: { a: { mode: 'shared', wirte: 'author' } } }, [IGNORED('bookings'), IGNORED('a.wirte')]],
  ['six unknown keys', 'export function onEntry() {}', { k1: 1, k2: 1, k3: 1, k4: 1, k5: 1, k6: 1 }, [...[1, 2, 3, 4, 5].map((n) => IGNORED(`k${n}`)), 'notice state-config-ignored: 1 more unknown `state` key ignored.']],
  ['onComment', 'export function onComment() {}', { collections: { bookings: { mode: 'shared', write: 'author' } }, maxDocBytes: 2048 }, [COMMENTS]],
  ['known keys only', 'export function onEntry() {}', { collections: { a: { mode: 'shared', write: 'author', index: 'n' } }, captcha: 'auto' }, []],
];
for (const [name, source, state, expected] of WARNING_ROWS) {
  test(`GIVEN ${name} WHEN createDev starts THEN warnings name what BrewPage would ignore or skip`, async (t) => {
    const dev = await open(t, { source, state });
    assert.deepEqual(dev.warnings, expected, name);
  });
}

const TZ_ANSWER = [0, 0, 'Wed Jul 01 2026 00:00:00 GMT+0000', '2026-07-01T00:00:00.000Z'];
for (const [tz, host] of [['UTC', 0], ['Asia/Tokyo', 9], ['America/New_York', 20]]) {
  test(`GIVEN host TZ ${tz} WHEN a handler reads local time THEN it sees UTC as the server runner does`, () => {
    const out = execFileSync(process.execPath, [join(ROOT, 'test/fixtures/dev-tz.mjs')], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(out), { host, answer: TZ_ANSWER }, `host ${tz}`);
  });
}

test('GIVEN the synced engine WHEN hashed THEN each dist file matches engine.sha256 (identity row, design D21)', () => {
  const dist = join(ROOT, 'lambda/engine/dist');
  const rows = readFileSync(join(dist, 'engine.sha256'), 'utf8').split('\n').filter(Boolean).map((l) => l.split(/\s+/));
  assert.deepEqual(
    rows.map(([, name]) => [createHash('sha256').update(readFileSync(join(dist, name))).digest('hex'), name]),
    rows.map(([hash, name]) => [hash, name]),
    'engine bytes equal the app build',
  );
});
