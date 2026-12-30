// Guest prelude (runs first in every fresh engine): locks dynamic code, installs standard globals over host primitives.
// Completion value = the driver function the host calls; nothing here stays reachable from guest globals but the API.
(function (H) {
  "use strict";
  const G = globalThis;
  const { defineProperty, freeze, getPrototypeOf, keys: objectKeys } = Object;
  const hasOwn = Object.hasOwn;
  const apply = Reflect.apply;
  const reflectGet = Reflect.get;
  const ObjectPrototype = Object.prototype;
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  const ERRORS = { Error, TypeError, RangeError, SyntaxError, ReferenceError, URIError, EvalError };
  const T = parse(H.texts);
  const OPS = parse(H.ops);
  const LINE_MAX = H.lineMax;
  const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (hasOwn(vars, k) ? String(vars[k]) : m));
  const value = (v, writable = true) => ({ value: v, writable, enumerable: false, configurable: writable });
  const install = (name, v) => defineProperty(G, name, value(v));

  // Host primitives throw plain Error objects named after the class; rethrow them as that class.
  const host = (fn) => function (...args) {
    try {
      return apply(fn, undefined, args);
    } catch (e) {
      if (e !== null && typeof e === "object" && getPrototypeOf(e) === Error.prototype && hasOwn(ERRORS, e.name)) {
        throw new ERRORS[e.name](e.message);
      }
      throw e;
    }
  };
  // Strings cross the boundary JSON-encoded: the binding passes C strings, which end at the first NUL.
  const hostJson = (fn) => {
    const f = host(fn);
    return (...args) => f(...args.map((a) => (typeof a === "string" ? stringify(a) : a)));
  };

  // Counted refusal (D11 `_sandbox_refusal_total{api}`): the host tallies, the guest gets the named TypeError.
  const countRefusal = host(H.refused);
  const refuse = (api, text) => {
    countRefusal(api);
    return new TypeError(text);
  };

  // I15/I16: V8 stack API. Its CallSite.getFunction hands out prelude closures and host natives; the engine reads the hook
  // only through this accessor, so deleting it before the module loads leaves no way to set it (captureStackTrace stays: strings only).
  delete Error.prepareStackTrace;

  // I5: dynamic code. The engine compiles the module itself through C, so stubs go in before the module loads.
  const dynamic = function () {
    throw refuse("dynamic_code", T.dynamicCode);
  };
  const FunctionPrototype = getPrototypeOf(function () {});
  defineProperty(dynamic, "prototype", { value: FunctionPrototype, writable: false, enumerable: false, configurable: false });
  defineProperty(dynamic, "name", { value: "Function", writable: false, enumerable: false, configurable: true });
  for (const fn of [function () {}, async function () {}, function* () {}, async function* () {}]) {
    defineProperty(getPrototypeOf(fn), "constructor", value(dynamic, false));
  }
  for (const name of ["eval", "Function"]) defineProperty(G, name, value(dynamic, false));
  freeze(dynamic);

  // D4 / I20: engine defaults that must not exist.
  for (const name of ["performance", "queueMicrotask", "SharedArrayBuffer"]) delete G[name];

  for (const name of ["setTimeout", "setInterval", "setImmediate", "clearTimeout", "clearInterval", "clearImmediate"]) {
    const stub = function (handler) {
      if (typeof handler === "string") throw refuse("dynamic_code", T.dynamicCode);
      throw refuse("timer", fill(T.timer, { name }));
    };
    defineProperty(stub, "name", { value: name });
    install(name, stub);
  }
  for (const name of ["require", "importScripts"]) {
    const stub = function () {
      throw refuse("require", fill(T.require, { name }));
    };
    defineProperty(stub, "name", { value: name });
    install(name, stub);
  }

  // crypto: host CSPRNG; subtle absent with a named error.
  const random = host(H.random);
  const uuid = host(H.uuid);
  const INTEGER_ARRAYS = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, BigInt64Array, BigUint64Array];
  const crypto = {
    randomUUID() {
      return uuid();
    },
    getRandomValues(view) {
      if (!INTEGER_ARRAYS.some((C) => view instanceof C)) {
        throw new TypeError("crypto.getRandomValues needs an integer typed array");
      }
      if (view.byteLength > 65536) {
        throw new DOMException(`The ArrayBufferView's byte length (${view.byteLength}) exceeds the number of bytes of entropy available via this API (65536)`, "QuotaExceededError");
      }
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(new Uint8Array(random(view.byteLength)));
      return view;
    },
    get subtle() {
      throw refuse("crypto_subtle", T.cryptoSubtle);
    },
  };
  install("crypto", freeze(crypto));

  // TextEncoder / TextDecoder (UTF-8 out; any WHATWG label in through Node ICU).
  const utf8 = hostJson(H.utf8);
  const decoderName = hostJson(H.decoder);
  const decodeJson = hostJson(H.decode);
  const decode = (...args) => parse(decodeJson(...args));
  const toArrayBuffer = (input) => {
    if (input instanceof ArrayBuffer) return input;
    if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    throw new TypeError("The input must be an ArrayBuffer or a typed array");
  };
  class TextEncoder {
    get encoding() {
      return "utf-8";
    }
    encode(input = "") {
      return new Uint8Array(utf8(String(input)));
    }
    encodeInto(source, dest) {
      let read = 0;
      let written = 0;
      for (const ch of String(source)) {
        let cp = ch.codePointAt(0);
        if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
        const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
        if (written + n > dest.length) break;
        if (n === 1) dest[written] = cp;
        else {
          let shift = 6 * (n - 1);
          dest[written] = ((0xf00 >> n) & 0xff) | (cp >> shift);
          for (let i = 1; i < n; i++) {
            shift -= 6;
            dest[written + i] = 0x80 | ((cp >> shift) & 0x3f);
          }
        }
        read += ch.length;
        written += n;
      }
      return { read, written };
    }
  }
  const decoders = new WeakMap();
  class TextDecoder {
    constructor(label = "utf-8", options = undefined) {
      const fatal = !!(options && options.fatal);
      const ignoreBOM = !!(options && options.ignoreBOM);
      decoders.set(this, { encoding: decoderName(String(label), fatal, ignoreBOM), fatal, ignoreBOM });
    }
    get encoding() {
      return decoders.get(this).encoding;
    }
    get fatal() {
      return decoders.get(this).fatal;
    }
    get ignoreBOM() {
      return decoders.get(this).ignoreBOM;
    }
    decode(input = undefined, options = undefined) {
      const d = decoders.get(this);
      if (options && options.stream) throw new TypeError("TextDecoder stream mode is not available");
      if (input === undefined) return "";
      return decode(d.encoding, d.fatal, d.ignoreBOM, toArrayBuffer(input));
    }
  }
  install("TextEncoder", TextEncoder);
  install("TextDecoder", TextDecoder);

  // URL / URLSearchParams over the host WHATWG parser.
  const urlParse = hostJson(H.url);
  const urlSet = hostJson(H.urlSet);
  const qsParse = hostJson(H.qsParse);
  const qsString = host(H.qsString);
  const urls = new WeakMap();
  const searches = new WeakMap();
  const pairsOf = (search) => parse(qsParse(search));
  class URLSearchParams {
    constructor(init = "") {
      let pairs = [];
      if (init instanceof URLSearchParams) pairs = searches.get(init).pairs.map((p) => [p[0], p[1]]);
      else if (init !== null && typeof init === "object") {
        if (typeof init[Symbol.iterator] === "function") {
          for (const pair of init) {
            const p = [...pair];
            if (p.length !== 2) throw new TypeError("Each query pair must be an iterable [name, value] tuple");
            pairs.push([String(p[0]), String(p[1])]);
          }
        } else for (const k of objectKeys(init)) pairs.push([k, String(init[k])]);
      } else pairs = pairsOf(String(init));
      searches.set(this, { pairs, url: null });
    }
    #update() {
      const s = searches.get(this);
      if (s.url !== null) urls.get(s.url).parts = parse(urlSet(urls.get(s.url).parts.href, "search", this.toString()));
    }
    get size() {
      return searches.get(this).pairs.length;
    }
    append(name, v) {
      searches.get(this).pairs.push([String(name), String(v)]);
      this.#update();
    }
    delete(name, v = undefined) {
      const s = searches.get(this);
      name = String(name);
      s.pairs = s.pairs.filter((p) => p[0] !== name || (v !== undefined && p[1] !== String(v)));
      this.#update();
    }
    get(name) {
      name = String(name);
      const p = searches.get(this).pairs.find((x) => x[0] === name);
      return p === undefined ? null : p[1];
    }
    getAll(name) {
      name = String(name);
      return searches.get(this).pairs.filter((p) => p[0] === name).map((p) => p[1]);
    }
    has(name, v = undefined) {
      name = String(name);
      return searches.get(this).pairs.some((p) => p[0] === name && (v === undefined || p[1] === String(v)));
    }
    set(name, v) {
      const s = searches.get(this);
      name = String(name);
      v = String(v);
      const i = s.pairs.findIndex((p) => p[0] === name);
      if (i < 0) s.pairs.push([name, v]);
      else s.pairs = s.pairs.filter((p, j) => j === i || p[0] !== name).map((p) => (p[0] === name ? [name, v] : p));
      this.#update();
    }
    sort() {
      const s = searches.get(this);
      s.pairs = s.pairs.map((p, i) => [p, i]).sort((a, b) => (a[0][0] < b[0][0] ? -1 : a[0][0] > b[0][0] ? 1 : a[1] - b[1])).map((x) => x[0]);
      this.#update();
    }
    toString() {
      return qsString(stringify(searches.get(this).pairs));
    }
    forEach(callback, thisArg = undefined) {
      for (const [k, v] of this) apply(callback, thisArg, [v, k, this]);
    }
    *entries() {
      for (const p of searches.get(this).pairs) yield [p[0], p[1]];
    }
    *keys() {
      for (const p of searches.get(this).pairs) yield p[0];
    }
    *values() {
      for (const p of searches.get(this).pairs) yield p[1];
    }
    [Symbol.iterator]() {
      return this.entries();
    }
  }
  const URL_SETTABLE = ["href", "protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash"];
  class URL {
    constructor(url, base = undefined) {
      const parts = parse(urlParse(String(url), base === undefined ? null : String(base)));
      const params = new URLSearchParams(parts.search);
      searches.get(params).url = this;
      urls.set(this, { parts, params });
    }
    static canParse(url, base = undefined) {
      try {
        new URL(url, base);
        return true;
      } catch {
        return false;
      }
    }
    static parse(url, base = undefined) {
      try {
        return new URL(url, base);
      } catch {
        return null;
      }
    }
    get origin() {
      return urls.get(this).parts.origin;
    }
    get searchParams() {
      return urls.get(this).params;
    }
    toString() {
      return urls.get(this).parts.href;
    }
    toJSON() {
      return urls.get(this).parts.href;
    }
  }
  for (const prop of URL_SETTABLE) {
    defineProperty(URL.prototype, prop, {
      get() {
        return urls.get(this).parts[prop];
      },
      set(v) {
        const u = urls.get(this);
        u.parts = parse(urlSet(u.parts.href, prop, String(v)));
        searches.get(u.params).pairs = pairsOf(u.parts.search);
      },
      enumerable: true,
      configurable: true,
    });
  }
  install("URL", URL);
  install("URLSearchParams", URLSearchParams);

  // Intl subset (D4): DateTimeFormat and NumberFormat from Node ICU; every other member throws a named error.
  const intlNew = host(H.intl);
  const intlCall = host(H.intlCall);
  const intlValue = (kind, v) => {
    if (kind === "DateTimeFormat") return stringify(v === undefined ? Date.now() : Number(v));
    if (typeof v === "bigint") return stringify({ b: String(v) });
    if (typeof v === "string") return stringify({ s: v });
    const n = Number(v);
    return stringify(Number.isFinite(n) ? { n } : { s: String(n) });
  };
  const intlClass = (kind) => {
    const configs = new WeakMap();
    const cfgOf = (self) => {
      const cfg = configs.get(self);
      if (cfg === undefined) throw new TypeError(`Method Intl.${kind}.prototype called on an incompatible receiver`);
      return cfg;
    };
    const F = function (locales = undefined, options = undefined) {
      if (new.target === undefined) return new F(locales, options);
      const cfg = stringify([kind, locales === undefined ? null : locales, options === undefined ? null : options]);
      intlNew(cfg);
      configs.set(this, cfg);
    };
    defineProperty(F, "name", { value: kind });
    defineProperty(F.prototype, "format", {
      get() {
        const cfg = cfgOf(this);
        return (v) => parse(intlCall(cfg, "format", intlValue(kind, v)));
      },
      configurable: true,
    });
    F.prototype.formatToParts = function (v) {
      return parse(intlCall(cfgOf(this), "formatToParts", intlValue(kind, v)));
    };
    F.prototype.resolvedOptions = function () {
      return parse(intlCall(cfgOf(this), "resolvedOptions", "null"));
    };
    return F;
  };
  const Intl = {};
  defineProperty(Intl, "DateTimeFormat", value(intlClass("DateTimeFormat")));
  defineProperty(Intl, "NumberFormat", value(intlClass("NumberFormat")));
  for (const name of ["Collator", "DisplayNames", "DurationFormat", "ListFormat", "Locale", "PluralRules", "RelativeTimeFormat", "Segmenter", "getCanonicalLocales", "supportedValuesOf"]) {
    defineProperty(Intl, name, {
      get() {
        throw refuse("intl", fill(T.intl, { name }));
      },
      enumerable: false,
      configurable: true,
    });
  }
  defineProperty(Intl, Symbol.toStringTag, { value: "Intl", configurable: true });
  install("Intl", Intl);

  // structuredClone in the guest: CPU-only, so it runs under the tick budget.
  const cloneError = (what) => new DOMException(`${what} could not be cloned.`, "DataCloneError");
  const structuredClone = function (input) {
    if (arguments.length === 0) throw new TypeError("structuredClone needs 1 argument");
    const seen = new Map();
    const clone = (v) => {
      if (typeof v === "function" || typeof v === "symbol") throw cloneError(typeof v);
      if (typeof v !== "object" || v === null) return v;
      if (seen.has(v)) return seen.get(v);
      let out;
      if (Array.isArray(v)) out = new Array(v.length);
      else if (v instanceof Date) out = new Date(v.getTime());
      else if (v instanceof RegExp) out = new RegExp(v.source, v.flags);
      else if (v instanceof Map) out = new Map();
      else if (v instanceof Set) out = new Set();
      else if (v instanceof ArrayBuffer) out = v.slice(0);
      else if (ArrayBuffer.isView(v)) {
        const buffer = clone(v.buffer);
        out = v instanceof DataView ? new DataView(buffer, v.byteOffset, v.byteLength) : new (getPrototypeOf(v).constructor)(buffer, v.byteOffset, v.length);
      } else if (v instanceof Error) out = new (hasOwn(ERRORS, v.name) ? ERRORS[v.name] : Error)(v.message);
      else if (v instanceof Promise || v instanceof WeakMap || v instanceof WeakSet || v instanceof WeakRef) throw cloneError(getPrototypeOf(v).constructor.name);
      else out = {};
      seen.set(v, out);
      if (v instanceof Map) for (const [k, x] of v) out.set(clone(k), clone(x));
      else if (v instanceof Set) for (const x of v) out.add(clone(x));
      else if (Array.isArray(v) || out.constructor === Object) for (const k of objectKeys(v)) out[k] = clone(v[k]);
      return out;
    };
    return clone(input);
  };
  install("structuredClone", structuredClone);

  // console (D32): one host line per call; the host strips, cuts and drops.
  const log = hostJson(H.log);
  const show = (v) => {
    switch (typeof v) {
      case "string":
        return v;
      case "undefined":
        return "undefined";
      case "bigint":
        return `${v}n`;
      case "symbol":
        return v.toString();
      case "function":
        return `[Function ${v.name || "(anonymous)"}]`;
      case "object":
        if (v === null) return "null";
        try {
          if (v instanceof Error) return `${v.name}: ${v.message}`;
          const seen = new WeakSet();
          const s = stringify(v, (k, x) => {
            if (typeof x === "bigint") return `${x}n`;
            if (typeof x === "function") return `[Function ${x.name || "(anonymous)"}]`;
            if (typeof x === "symbol") return x.toString();
            if (x !== null && typeof x === "object") {
              if (seen.has(x)) return "[Circular]";
              seen.add(x);
              if (x instanceof Map) return { Map: [...x] };
              if (x instanceof Set) return { Set: [...x] };
            }
            return x;
          });
          return s === undefined ? String(v) : s;
        } catch {
          return "[object]";
        }
      default:
        return String(v);
    }
  };
  const consoleObject = {};
  for (const level of ["log", "info", "warn", "error"]) {
    consoleObject[level] = function (...args) {
      let s = "";
      for (let i = 0; i < args.length && s.length <= LINE_MAX; i++) s += (i ? " " : "") + show(args[i]);
      log(level, s.length > LINE_MAX ? s.slice(0, LINE_MAX + 1) : s);
    };
  }
  install("console", consoleObject);

  // Op bridge: every bp.* and fetch call is one host op; arguments are coerced to plain JSON once, here.
  class LambdaError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }
  defineProperty(LambdaError.prototype, "name", value("LambdaError"));
  const op = host(H.op);
  const call = (name, args) =>
    op(name, stringify(args)).then((envelope) => {
      const body = parse(envelope.slice(1));
      if (envelope[0] === "e") throw new LambdaError(body.code, body.message);
      return body;
    });
  const method = (name) => {
    const params = OPS[name];
    return async function (...a) {
      const args = {};
      for (let i = 0; i < params.length; i++) if (a[i] !== undefined) args[params[i]] = a[i];
      return call(name, args);
    };
  };
  // Frozen bp objects behind a get trap: an unknown member throws a TypeError naming it and the allowed calls.
  // Symbols, `then`, `toJSON` and Object.prototype members pass, so await, JSON and string use behave as usual.
  const guard = (path, target) => {
    freeze(target);
    const members = objectKeys(target).join(", ");
    return new Proxy(target, {
      get(t, key, receiver) {
        if (typeof key === "symbol" || hasOwn(t, key) || key in ObjectPrototype || key === "then" || key === "toJSON") return reflectGet(t, key, receiver);
        throw new TypeError(fill(T.bpMember, { name: `${path}.${key}`, owner: path, members }));
      },
    });
  };
  const group = (prefix, names) => {
    const g = {};
    for (const n of names) g[n] = method(`${prefix}.${n}`);
    return guard(`bp.${prefix}`, g);
  };
  const accountData = (ref) => {
    const g = {};
    for (const n of ["list", "get", "count"]) {
      const params = OPS[`account.data.${n}`];
      g[n] = async function (...a) {
        const args = { ref };
        for (let i = 1; i < params.length; i++) if (a[i - 1] !== undefined) args[params[i]] = a[i - 1];
        return call(`account.data.${n}`, args);
      };
    }
    return guard("bp.account.data(ref)", g);
  };
  const bp = guard("bp", {
    data: group("data", ["get", "list", "count", "set", "create", "add", "remove", "removeById", "files"]),
    comments: group("comments", ["list", "reply", "remove"]),
    notify: group("notify", ["owner"]),
    site: group("site", ["list", "write"]),
    account: guard("bp.account", { ...group("account", ["list", "read"]), data: accountData }),
  });

  // fetch, Headers, Request, Response (WHATWG shapes; the backend executes the request).
  const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  const headerName = (n) => {
    n = String(n);
    if (!HEADER_NAME.test(n)) throw new TypeError(`Invalid header name: ${n}`);
    return n.toLowerCase();
  };
  const headerValue = (v) => {
    v = String(v).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "");
    if (/[\0\r\n]/.test(v)) throw new TypeError("Invalid header value");
    return v;
  };
  const headerLists = new WeakMap();
  class Headers {
    constructor(init = undefined) {
      headerLists.set(this, []);
      if (init === undefined || init === null) return;
      if (typeof init !== "object") throw new TypeError("Headers init must be an object or iterable");
      if (typeof init[Symbol.iterator] === "function") {
        for (const pair of init) {
          const p = [...pair];
          if (p.length !== 2) throw new TypeError("Header pairs must have exactly two items");
          this.append(p[0], p[1]);
        }
      } else for (const k of objectKeys(init)) this.append(k, init[k]);
    }
    append(n, v) {
      headerLists.get(this).push([headerName(n), headerValue(v)]);
    }
    delete(n) {
      n = headerName(n);
      headerLists.set(this, headerLists.get(this).filter((p) => p[0] !== n));
    }
    get(n) {
      n = headerName(n);
      const values = headerLists.get(this).filter((p) => p[0] === n).map((p) => p[1]);
      return values.length ? values.join(", ") : null;
    }
    getSetCookie() {
      return headerLists.get(this).filter((p) => p[0] === "set-cookie").map((p) => p[1]);
    }
    has(n) {
      n = headerName(n);
      return headerLists.get(this).some((p) => p[0] === n);
    }
    set(n, v) {
      n = headerName(n);
      v = headerValue(v);
      const list = headerLists.get(this);
      const i = list.findIndex((p) => p[0] === n);
      if (i < 0) list.push([n, v]);
      else headerLists.set(this, list.filter((p, j) => j === i || p[0] !== n).map((p) => (p[0] === n ? [n, v] : p)));
    }
    forEach(callback, thisArg = undefined) {
      for (const [k, v] of this) apply(callback, thisArg, [v, k, this]);
    }
    *entries() {
      const names = [...new Set(headerLists.get(this).map((p) => p[0]))].sort();
      for (const n of names) {
        if (n === "set-cookie") for (const v of this.getSetCookie()) yield [n, v];
        else yield [n, this.get(n)];
      }
    }
    *keys() {
      for (const [k] of this.entries()) yield k;
    }
    *values() {
      for (const [, v] of this.entries()) yield v;
    }
    [Symbol.iterator]() {
      return this.entries();
    }
  }
  const bodyOf = (body, headers) => {
    if (body === undefined || body === null) return null;
    if (typeof body === "string") return body;
    if (body instanceof URLSearchParams) {
      if (!headers.has("content-type")) headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
      return body.toString();
    }
    throw new TypeError(T.fetchBody);
  };
  const bodies = new WeakMap();
  const readBody = async (self) => {
    const b = bodies.get(self);
    if (b.used) throw new TypeError("Body has already been used");
    b.used = true;
    return b.text;
  };
  const bodyMethods = (C) => {
    C.prototype.text = function () {
      return readBody(this);
    };
    C.prototype.json = async function () {
      return parse(await readBody(this));
    };
    C.prototype.arrayBuffer = async function () {
      return new TextEncoder().encode(await readBody(this)).buffer;
    };
    C.prototype.bytes = async function () {
      return new TextEncoder().encode(await readBody(this));
    };
    defineProperty(C.prototype, "bodyUsed", {
      get() {
        return bodies.get(this).used;
      },
      configurable: true,
    });
  };
  const METHOD = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/i;
  const requests = new WeakMap();
  class Request {
    constructor(input, init = {}) {
      let r;
      if (input instanceof Request) {
        const from = requests.get(input);
        r = { url: from.url, method: from.method, headers: new Headers(from.headers), redirect: from.redirect };
        bodies.set(this, { text: bodies.get(input).text, used: false });
      } else {
        r = { url: String(input), method: "GET", headers: new Headers(), redirect: "follow" };
        bodies.set(this, { text: null, used: false });
      }
      init = init === null || init === undefined ? {} : init;
      if (init.method !== undefined) {
        const m = String(init.method);
        if (!METHOD.test(m)) throw new TypeError(fill(T.fetchMethod, { method: m }));
        r.method = m.toUpperCase();
      }
      if (init.headers !== undefined) r.headers = new Headers(init.headers);
      if (init.body !== undefined) bodies.get(this).text = bodyOf(init.body, r.headers);
      if (init.redirect !== undefined) {
        r.redirect = String(init.redirect);
        if (!["follow", "manual", "error"].includes(r.redirect)) throw new TypeError(`Invalid redirect mode: ${r.redirect}`);
      }
      if (bodies.get(this).text !== null && (r.method === "GET" || r.method === "HEAD")) {
        throw new TypeError("Request with GET/HEAD method cannot have body.");
      }
      requests.set(this, r);
    }
    get url() {
      return requests.get(this).url;
    }
    get method() {
      return requests.get(this).method;
    }
    get headers() {
      return requests.get(this).headers;
    }
    get redirect() {
      return requests.get(this).redirect;
    }
    clone() {
      return new Request(this);
    }
  }
  bodyMethods(Request);
  const responses = new WeakMap();
  const INTERNAL = Symbol("internal");
  class Response {
    constructor(body = null, init = {}, internal = undefined) {
      init = init === null || init === undefined ? {} : init;
      const status = init.status === undefined ? 200 : Number(init.status);
      if (!(status >= 200 && status <= 599) || status !== Math.floor(status)) throw new RangeError(`Invalid response status ${init.status}`);
      const headers = new Headers(init.headers);
      const meta = internal === INTERNAL ? init : { url: "", redirected: false };
      responses.set(this, { status, statusText: init.statusText === undefined ? "" : String(init.statusText), headers, url: meta.url, redirected: meta.redirected });
      bodies.set(this, { text: internal === INTERNAL ? (typeof body === "string" ? body : "") : (bodyOf(body, headers) ?? ""), used: false });
    }
    static json(data, init = {}) {
      const headers = new Headers(init && init.headers);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
      return new Response(stringify(data), { ...init, headers });
    }
    get status() {
      return responses.get(this).status;
    }
    get ok() {
      const s = responses.get(this).status;
      return s >= 200 && s <= 299;
    }
    get statusText() {
      return responses.get(this).statusText;
    }
    get headers() {
      return responses.get(this).headers;
    }
    get url() {
      return responses.get(this).url;
    }
    get redirected() {
      return responses.get(this).redirected;
    }
    get type() {
      return "basic";
    }
    clone() {
      const r = responses.get(this);
      const b = bodies.get(this);
      if (b.used) throw new TypeError("Body has already been used");
      return new Response(b.text, { status: r.status, statusText: r.statusText, headers: r.headers, url: r.url, redirected: r.redirected }, INTERNAL);
    }
  }
  bodyMethods(Response);
  const fetch = async function (input, init = undefined) {
    const request = new Request(input, init);
    const r = requests.get(request);
    const args = { url: r.url, method: r.method, headers: [...r.headers], redirect: r.redirect };
    const text = bodies.get(request).text;
    if (text !== null) args.body = text;
    let a;
    try {
      a = await call("fetch", args);
    } catch (e) {
      if (!(e instanceof LambdaError)) throw e;
      const t = new TypeError(e.message);
      t.code = e.code;
      throw t;
    }
    return new Response(a.body, { status: a.status, statusText: a.statusText, headers: a.headers, url: a.url, redirected: a.redirected }, INTERNAL);
  };
  install("fetch", fetch);
  install("Headers", Headers);
  install("Request", Request);
  install("Response", Response);

  // Driver: awaits the module, checks or calls the entry, answers one string (o = ok JSON, t = thrown record, x = bad output).
  const describe = (e) => {
    try {
      if (e instanceof Error) return { name: String(e.name), message: String(e.message), stack: typeof e.stack === "string" ? e.stack : "" };
      return { name: "Error", message: `Uncaught ${show(e)}`, stack: "" };
    } catch {
      return { name: "Error", message: "Uncaught value that cannot be shown", stack: "" };
    }
  };
  const ENDPOINT_NAME = /^[a-z][A-Za-z0-9_]{0,31}$/;
  const exportsOf = (mod, maxEndpoints) => {
    const handlers = [];
    for (const name of ["onEntry", "onComment", "beforeWrite", "onSignIn"]) {
      if (mod[name] === undefined) continue;
      if (typeof mod[name] !== "function") throw new TypeError(fill(T.exportsHandler, { export: name }));
      handlers.push(name);
    }
    const endpoints = [];
    const eps = mod.endpoints;
    if (eps !== undefined) {
      if (eps === null || typeof eps !== "object") throw new TypeError(T.exportsEndpoints);
      const names = objectKeys(eps);
      if (names.length > maxEndpoints) throw new TypeError(fill(T.exportsEndpointCount, { count: names.length, max: maxEndpoints }));
      for (const name of names) {
        if (!ENDPOINT_NAME.test(name)) throw new TypeError(fill(T.exportsEndpointName, { name: stringify(name) }));
        if (typeof eps[name] !== "function") throw new TypeError(fill(T.exportsEndpointFunction, { name }));
        endpoints.push(name);
      }
    }
    if (handlers.length === 0 && endpoints.length === 0) throw new TypeError(T.exportsNone);
    return { handlers, endpoints };
  };
  // onSignIn: what JSON would drop or turn into null (NaN, a function, an Error) becomes `false`, a bad return, never "allowed".
  const signInValue = (key, v) => {
    if (v === null || typeof v === "string") return v;
    if (typeof v !== "object") return false;
    const proto = getPrototypeOf(v);
    return proto === ObjectPrototype || proto === null ? v : false;
  };
  const ready = H.ready;
  return async function drive(modulePromise, mode, entry, eventJson, resultBytes, maxEndpoints) {
    try {
      const mod = await modulePromise;
      ready();
      if (mode === "check") return "o" + stringify(exportsOf(mod, maxEndpoints));
      let fn;
      let self;
      if (mode === "endpoint") {
        const eps = mod.endpoints;
        if (eps === null || typeof eps !== "object" || !hasOwn(eps, entry) || typeof eps[entry] !== "function") {
          throw new TypeError(fill(T.noEndpoint, { name: entry }));
        }
        fn = eps[entry];
        self = eps;
      } else {
        fn = mod[entry];
        if (typeof fn !== "function") throw new TypeError(fill(T.noHandler, { export: entry }));
      }
      const result = await apply(fn, self, [parse(eventJson), bp]);
      if (resultBytes === 0) return "onull";
      let json;
      try {
        json = stringify(result === undefined ? null : result, mode === "handler" && entry === "onSignIn" ? signInValue : undefined);
      } catch (e) {
        return "x" + stringify(describe(e).message);
      }
      return "o" + (json === undefined ? "null" : json);
    } catch (e) {
      return "t" + stringify(describe(e));
    }
  };
})(globalThis.__bp_host, delete globalThis.__bp_host);
