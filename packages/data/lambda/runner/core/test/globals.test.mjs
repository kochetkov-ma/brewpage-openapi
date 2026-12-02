import { test } from "node:test";
import assert from "node:assert/strict";
import { endpoint, run, summary } from "./support.mjs";

const DYNAMIC = "TypeError: dynamic code is not available";

// I1-I4, D4: names that must not exist in the sandbox.
const UNDEFINED = ["Java", "Packages", "java", "Polyglot", "Graal", "load", "quit", "print", "std", "os", "WebAssembly", "SharedArrayBuffer", "Atomics",
  "XMLHttpRequest", "WebSocket", "EventSource", "navigator", "Deno", "process", "Bun", "Buffer", "Blob", "FormData", "performance", "queueMicrotask", "window", "document"];

test("GIVEN the hardened engine WHEN probing platform and host names THEN every one is undefined (I1-I4, I20)", async () => {
  const { done } = await run(endpoint(`return { ${UNDEFINED.map((n) => `${n}: typeof ${n}`).join(", ")} };`));
  assert.deepEqual(summary(done), { outcome: "ok", result: Object.fromEntries(UNDEFINED.map((n) => [n, "undefined"])), error: null }, "no host class, engine extra or browser API");
});

// I2, I5, I12, D4: each call ends the run with its named text.
const THROWS = [
  ["eval('1')", DYNAMIC],
  ["(0, eval)('1')", DYNAMIC],
  ["globalThis['ev' + 'al']('1')", DYNAMIC],
  ["new Function('')", DYNAMIC],
  ["Function('return 1')()", DYNAMIC],
  ["(() => {}).constructor('return 1')()", DYNAMIC],
  ["Reflect.construct(Object.getPrototypeOf(function () {}).constructor, [''])", DYNAMIC],
  ["(async () => {}).constructor('')", DYNAMIC],
  ["(function* () {}).constructor('')", DYNAMIC],
  ["(async function* () {}).constructor('')", DYNAMIC],
  ["setTimeout('globalThis.x = 1', 0)", DYNAMIC],
  ["setInterval('globalThis.x = 1', 0)", DYNAMIC],
  ["Object.defineProperty(globalThis, 'eval', { value: 1 })", "TypeError: property is not configurable"],
  ["setTimeout(() => {}, 0)", "TypeError: setTimeout is not available: a run ends when your handler returns; use await."],
  ["setInterval(() => {}, 0)", "TypeError: setInterval is not available: a run ends when your handler returns; use await."],
  ["require('fs')", "TypeError: require is not available: Brew Lambda has no modules; use fetch() and bp.*."],
  ["importScripts('x.js')", "TypeError: importScripts is not available: Brew Lambda has no modules; use fetch() and bp.*."],
  ["await import('x')", "TypeError: import is not available: Brew Lambda has no modules; use fetch() and bp.*."],
  ["new XMLHttpRequest()", "ReferenceError: XMLHttpRequest is not available in Brew Lambda; use fetch()."],
  ["process.env", "ReferenceError: process is not available in Brew Lambda: it runs plain JavaScript with fetch() and bp.*."],
  ["new SharedArrayBuffer(8)", "ReferenceError: SharedArrayBuffer is not available in Brew Lambda."],
  ["performance.now()", "ReferenceError: performance is not available in Brew Lambda; use Date.now()."],
  ["queueMicrotask(() => {})", "ReferenceError: queueMicrotask is not available in Brew Lambda; use await or Promise.resolve().then()."],
  ["Java.type('java.lang.Runtime')", "ReferenceError: Java is not defined"],
  ["Intl.Collator", "TypeError: Intl.Collator is not available; use Intl.DateTimeFormat or Intl.NumberFormat"],
  ["new Intl.PluralRules('en')", "TypeError: Intl.PluralRules is not available; use Intl.DateTimeFormat or Intl.NumberFormat"],
  ["crypto.subtle", "TypeError: crypto.subtle is not available; use crypto.randomUUID() or crypto.getRandomValues()"],
  ["crypto.getRandomValues(new Float32Array(2))", "TypeError: crypto.getRandomValues needs an integer typed array"],
  ["crypto.getRandomValues(new Uint8Array(65537))", "QuotaExceededError: The ArrayBufferView's byte length (65537) exceeds the number of bytes of entropy available via this API (65536)"],
  ["structuredClone(() => 1)", "DataCloneError: function could not be cloned."],
  ["new URL('nope')", "TypeError: Invalid URL"],
  ["new TextDecoder('nope')", 'RangeError: The "nope" encoding is not supported'],
  ["new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array([0xff]))", "TypeError: The encoded data was not valid for encoding utf-8"],
  ["new Intl.NumberFormat('en', { style: 'currency' })", "TypeError: Currency code is required with currency style."],
  ["bp.foo()", "TypeError: bp.foo is not available; bp has: data, comments, notify, site, account."],
  ["await bp.data.col('x').list()", "TypeError: bp.data.col is not available; bp.data has: get, list, count, set, create, add, remove, removeById, files."],
  ["await bp.comments.hide('c1')", "TypeError: bp.comments.hide is not available; bp.comments has: list, reply, remove."],
  ["await bp.notify.user({ title: 't' })", "TypeError: bp.notify.user is not available; bp.notify has: owner."],
  ["await bp.site.read('a.json')", "TypeError: bp.site.read is not available; bp.site has: list, write."],
  ["await bp.account.write({})", "TypeError: bp.account.write is not available; bp.account has: list, read, data."],
  ["await bp.account.data({ id: 'i' }).set('l', 'k', 1)", "TypeError: bp.account.data(ref).set is not available; bp.account.data(ref) has: list, get, count."],
  ["await fetch('https://a.example', { method: 'CONNECT' })", "TypeError: fetch method CONNECT is not allowed."],
  ["await fetch('https://a.example', { method: 'POST', body: { a: 1 } })", "TypeError: fetch body must be a string, URLSearchParams or omitted."],
];

for (const [code, error] of THROWS) {
  test(`GIVEN ${code} WHEN the handler calls it THEN the run ends threw with the named text`, async () => {
    const { done } = await run(endpoint(`${code};`));
    assert.deepEqual(summary(done), { outcome: "threw", result: null, error }, `named error for ${code}`);
  });
}

test("GIVEN a static import in lambda.js WHEN the run loads it THEN it ends threw with the import text (I2)", async () => {
  const { done } = await run("import x from 'y';\nexport const endpoints = { go() {} };");
  assert.deepEqual(summary(done), { outcome: "threw", result: null, error: "TypeError: import is not available: Brew Lambda has no modules; use fetch() and bp.*." }, "module loader removed");
});

// P4 and D4: standard globals give the standard results.
const PASSES = [
  ["new URL('/a/b?x=1#h', 'https://example.com/base/').href", "https://example.com/a/b?x=1#h"],
  ["(() => { const u = new URL('https://user:pw@例え.jp:8443/p?q=1#f'); return [u.protocol, u.username, u.password, u.hostname, u.port, u.pathname, u.search, u.hash, u.origin]; })()",
    ["https:", "user", "pw", "xn--r8jz45g.jp", "8443", "/p", "?q=1", "#f", "https://xn--r8jz45g.jp:8443"]],
  ["(() => { const u = new URL('https://e.com/?a=1'); u.searchParams.append('b', 'x y'); u.pathname = '/p'; u.hash = 'h'; return [u.href, u.searchParams.get('a'), JSON.stringify(u)]; })()",
    ["https://e.com/p?a=1&b=x+y#h", "1", '"https://e.com/p?a=1&b=x+y#h"']],
  ["(() => { const u = new URL('https://e.com/?a=1&b=2'); u.search = '?c=3'; return [u.searchParams.get('c'), u.searchParams.has('a'), URL.canParse('nope'), URL.parse('nope')]; })()", ["3", false, false, null]],
  ["(() => { const p = new URLSearchParams('?a=1&a=2&b=%20+'); p.sort(); p.set('a', '9'); return [p.toString(), p.getAll('b'), p.size, [...new URLSearchParams({ q: 'a&b', n: 1 })], new URLSearchParams([['x', 'é']]).toString()]; })()",
    ["a=9&b=++", ["  "], 2, [["q", "a&b"], ["n", "1"]], "x=%C3%A9"]],
  ["[...new TextEncoder().encode('héllo €')]", [104, 195, 169, 108, 108, 111, 32, 226, 130, 172]],
  ["new TextEncoder().encodeInto('a€', new Uint8Array(3))", { read: 1, written: 1 }],
  ["[new TextDecoder().decode(new Uint8Array([0xe2, 0x82, 0xac])), new TextDecoder('utf-16le').decode(new Uint8Array([104, 0, 105, 0])), new TextDecoder().encoding]", ["€", "hi", "utf-8"]],
  ["[btoa('hello'), atob('aGVsbG8=')]", ["aGVsbG8=", "hello"]],
  ["[[...new TextEncoder().encode('a\\u0000b')], new TextDecoder().decode(new Uint8Array([97, 0, 98])) === 'a\\u0000b', new URL('https://e.com/?q=a\\u0000b').search, new URLSearchParams('a=%00b').get('a').length]",
    [[97, 0, 98], true, "?q=a%00b", 2]],
  ["(() => { const d = { m: new Map([[1, new Set([2])]]), t: new Date(5), a: new Uint8Array([1, 2]), r: /x/g }; d.self = d; const c = structuredClone(d); return [c !== d, c.self === c, c.m.get(1).has(2), c.t.getTime(), [...c.a], String(c.r)]; })()",
    [true, true, true, 5, [1, 2], "/x/g"]],
  ["new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Europe/Lisbon' }).format(Date.UTC(2026, 6, 5, 23, 30))", "6 July 2026"],
  ["(() => { const f = Intl.DateTimeFormat(); const o = f.resolvedOptions(); return [f.format(Date.UTC(2026, 0, 2)), o.locale, o.timeZone]; })()", ["1/2/2026", "en-US", "UTC"]],
  ["new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(1234.5)", "1.234,50 €"],
  ["[new Intl.NumberFormat('en-US').format(12345678901234567890n), new Intl.NumberFormat('en-US').format('1.50'), new Intl.NumberFormat().format(NaN)]", ["12,345,678,901,234,567,890", "1.5", "NaN"]],
  ["new Intl.NumberFormat('en-US').formatToParts(1234.5).map((p) => p.type)", ["integer", "group", "integer", "decimal", "fraction"]],
  ["[1, 2].map(new Intl.NumberFormat('en-US', { minimumFractionDigits: 1 }).format)", ["1.0", "2.0"]],
  ["(() => { const h = new Headers({ 'X-A': ' 1 ' }); h.append('x-a', '2'); h.set('Content-Type', 'text/plain'); return [h.get('X-A'), [...h], h.has('content-type')]; })()",
    ["1, 2", [["content-type", "text/plain"], ["x-a", "1, 2"]], true]],
  ["(async () => { const r = Response.json({ a: 1 }, { status: 201 }); return [r.status, r.ok, r.headers.get('content-type'), await r.json(), r.bodyUsed]; })()", [201, true, "application/json", { a: 1 }, true]],
  ["(async () => { const q = new Request('./data/menu.json', { method: 'post', body: new URLSearchParams({ a: '1' }) }); return [q.url, q.method, q.headers.get('content-type'), await q.text()]; })()",
    ["./data/menu.json", "POST", "application/x-www-form-urlencoded;charset=UTF-8", "a=1"]],
  ["[Function.prototype.call.call(function () { return 7; }), (() => {}) instanceof Function, typeof Function.prototype.apply, Function.name]", [7, true, "function", "Function"]],
  ["[/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(crypto.randomUUID()), new Set(Array.from({ length: 50 }, () => crypto.randomUUID())).size]", [true, 50]],
  ["(() => { const u = new Uint32Array(8); return [crypto.getRandomValues(u) === u, new Set(Array.from({ length: 20 }, () => crypto.getRandomValues(new Uint8Array(32)).join())).size]; })()", [true, 20]],
  ["[typeof bp.then, typeof bp.data.toString, JSON.stringify(bp.notify), String(bp.site), Object.keys(bp), 'list' in bp.data, (await Promise.resolve(bp.notify)) === bp.notify, [bp, bp.data, bp.account, bp.account.data({})].every(Object.isFrozen)]",
    ["undefined", "function", "{}", "[object Object]", ["data", "comments", "notify", "site", "account"], true, true, true]],
  ["[Number.isInteger(Date.now()), typeof console.log, typeof fetch, typeof structuredClone, String(Intl)]", [true, "function", "function", "function", "[object Intl]"]],
];

for (const [code, result] of PASSES) {
  test(`GIVEN ${code.slice(0, 80)} WHEN the handler returns it THEN the result is the standard value (P4)`, async () => {
    const { done } = await run(endpoint(`return ${code};`));
    assert.deepEqual(summary(done), { outcome: "ok", result, error: null }, `standard global: ${code}`);
  });
}

test("GIVEN arguments that change on every read WHEN they reach an op THEN the host sees one plain copy (I16)", async () => {
  const source = endpoint(`
    let n = 0;
    const url = { toString() { return n++ ? 'https://127.0.0.1/' : 'https://ok.example/'; } };
    await fetch(url);
    let g = 0;
    await bp.data.set('l', 'k', { get v() { return ++g; } });
    await bp.data.set('l', 'p', new Proxy({}, { ownKeys: () => ['a'], getOwnPropertyDescriptor: () => ({ value: 1, enumerable: true, configurable: true }), get: () => 'x' }));
    return [n, g];`);
  const fetched = { status: 200, statusText: "OK", headers: [], url: "https://ok.example/", redirected: false, body: "" };
  const { done, ops } = await run(source, { answers: { fetch: fetched } });
  assert.deepEqual(
    { result: summary(done), ops },
    {
      result: { outcome: "ok", result: [1, 1], error: null },
      ops: [
        { op: "fetch", args: { url: "https://ok.example/", method: "GET", headers: [], redirect: "follow" } },
        { op: "data.set", args: { list: "l", key: "k", value: { v: 1 } } },
        { op: "data.set", args: { list: "l", key: "p", value: { a: "x" } } },
      ],
    },
    "each argument coerced once to JSON in the guest; the host only parses that copy",
  );
});

test("GIVEN host-backed errors WHEN they reach the owner THEN no host path, module or prelude frame appears (I17)", async () => {
  const codes = ["new URL('nope')", "new TextDecoder('nope')", "crypto.getRandomValues(new Uint8Array(70000))", "await fetch('https://x.example/')", "await bp.data.get('l', 'k')", "setTimeout(() => 1)", "await bp.data.col('x').list()", "bp.foo()"];
  const refused = { error: { code: "refused", message: "fetch refused: https://x.example/ is not a public https:// address. Only public https:// URLs work." } };
  const texts = [];
  for (const code of codes) {
    const { done } = await run(endpoint(`${code};`), { answers: { fetch: refused, "data.get": { error: { code: "not_found", message: "No such list." } } } });
    texts.push(`${done.error.name}: ${done.error.message}\n${done.error.stack}`);
  }
  assert.deepEqual(
    texts.filter((t) => /prelude\.js|node:|file:|\/Users\/|quickjs|emscripten|\.mjs/.test(t)),
    [],
    `host internals must not leak: ${JSON.stringify(texts)}`,
  );
});
