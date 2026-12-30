// Brew Lambda runner core: one fresh engine per run, tick + wall interrupt, op bridge in steps (design D21-D23, 01-runtime).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { newQuickJSWASMModuleFromVariant, newVariant } from "quickjs-emscripten-core";
import LIMITS from "./limits.json" with { type: "json" };
import TEXTS from "./texts.json" with { type: "json" };
import { OPS, createLog, cutBytes, cutError, explainAbsent, fill, installHost, utf8Bytes } from "./host.mjs";

export { LIMITS, OPS, TEXTS };
export const TRIGGERS = Object.freeze(["entry", "comment", "before_write", "sign_in", "endpoint"]);
export const OUTCOMES = Object.freeze(["ok", "threw", "cpu", "wall", "memory", "stack", "host_calls", "output", "crash"]);

const ENTRY = { entry: "onEntry", comment: "onComment", before_write: "beforeWrite", sign_in: "onSignIn" };
const ENDPOINT_NAME = /^[a-z][A-Za-z0-9_]{0,31}$/;
const PRELUDE = readFileSync(new URL("./prelude.guest.js", import.meta.url), "utf8");
const DEFAULT_VARIANT = new URL("../../engine/variant.mjs", import.meta.url);
const CREATE_TIMEOUT_MS = 2000;
const ERROR_CODE = /^[a-z_]{1,32}$/;
const WASM_EXHAUSTED_SLACK = 2 * 1048576;

// Full per-run limits for a trigger (backend config `app.lambda.run.*`, `app.lambda.runs.*`).
export const limitsFor = (trigger) => ({ ...LIMITS.run, ...LIMITS.trigger[trigger] });

// Sandbox refusals counted per api in `usage.refusals` (D11 `_sandbox_refusal_total{api}`).
export const REFUSAL_APIS = Object.freeze(["dynamic_code", "timer", "require", "import", "crypto_subtle", "intl"]);

// Op arguments the backend wire can carry: a plain object, nesting and member names capped (Jackson reads 500 levels, 50,000-char names).
function argsShapeOk(args) {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return false;
  const stack = [[args, 1]];
  while (stack.length > 0) {
    const [v, depth] = stack.pop();
    if (depth > LIMITS.opArgsMaxDepth) return false;
    const names = Array.isArray(v) ? null : Object.keys(v);
    if (names !== null && names.some((k) => k.length > LIMITS.opArgsMaxNameChars)) return false;
    for (const x of names === null ? v : names.map((k) => v[k])) if (x !== null && typeof x === "object") stack.push([x, depth + 1]);
  }
  return true;
}

// Once per worker: the variant and the compiled wasm; every run gets its own memory and instance.
export async function loadEngine(variantUrl = DEFAULT_VARIANT) {
  const mod = await import(variantUrl.href);
  const bytes = readFileSync(mod.WASM_URL);
  return Object.freeze({
    variant: mod.default,
    wasmSha256: createHash("sha256").update(bytes).digest("hex"),
    wasmModule: new WebAssembly.Module(bytes),
    initialPages: mod.MEMORY_INITIAL_PAGES,
    maximumPages: mod.MEMORY_MAXIMUM_PAGES,
  });
}

// Starts a run; `run.answer` is {calls:[{id, op, args}]} or {done}; `run.step(results)` resumes with the answers.
export async function startRun(engine, request) {
  const run = new Run(request, request.trigger === "endpoint" ? "endpoint" : "handler");
  await run.boot(engine);
  return run;
}

// Whole run with a pluggable op executor (local dev, tests): executeOp(op, args) -> JSON | throws {code, message}.
export async function execute(engine, request, executeOp) {
  const run = await startRun(engine, request);
  let answer = run.answer;
  while (answer.calls) {
    const results = await Promise.all(
      answer.calls.map(async ({ id, op, args }) => {
        try {
          return { id, ok: await executeOp(op, args) };
        } catch (e) {
          return { id, error: { code: typeof e?.code === "string" ? e.code : "unavailable", message: String(e?.message ?? e) } };
        }
      }),
    );
    answer = run.step(results);
  }
  return answer.done;
}

// Publish check: parse, run the top level under `limits` with every op refused, read exports (A1, A2).
export async function check(engine, { source, limits = limitsFor("endpoint") }) {
  const run = new Run({ source, trigger: "endpoint", entry: "check", event: null, limits }, "check");
  await run.boot(engine);
  if (run.syntaxError) return { syntaxError: run.syntaxError };
  const { outcome, result, error } = run.answer.done;
  return outcome === "ok" ? { exports: result } : { error: { outcome, ...error, ...position(error.stack) } };
}

// The guest's own stack guard and a host stack overflow (stack size differs by thread) end with one text.
const isStackOverflow = (r) => r.name === "RangeError" && r.message === "Maximum call stack size exceeded";

function position(stack) {
  const m = /lambda\.js:(\d+):(\d+)/.exec(stack);
  return m ? { line: Number(m[1]), column: Number(m[2]) } : { line: null, column: null };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("engine creation timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function validate(request, mode) {
  const { source, trigger, entry, limits } = request;
  if (typeof source !== "string") throw new TypeError("source must be a string");
  if (!TRIGGERS.includes(trigger)) throw new TypeError(`trigger must be one of ${TRIGGERS.join(", ")}`);
  if (mode === "endpoint" && !(typeof entry === "string" && ENDPOINT_NAME.test(entry))) throw new TypeError("endpoint entry must be an endpoint name");
  if (mode === "handler" && entry !== undefined && entry !== ENTRY[trigger]) throw new TypeError(`entry for ${trigger} must be ${ENTRY[trigger]}`);
  for (const key of Object.keys(limitsFor(trigger))) {
    if (!(Number.isInteger(limits?.[key]) && limits[key] >= 0)) throw new TypeError(`limits.${key} must be a non-negative integer`);
  }
}

class Run {
  answer = null;
  syntaxError = null;
  fault = null;
  #mode;
  #request;
  #limits;
  #started = performance.now();
  #deadline;
  #ticks = 0;
  #armed = false;
  #stop = null;
  #calls = 0;
  #nextId = 1;
  #unsent = [];
  #unsentBytes = 0;
  #waiting = new Map();
  #refusals = {};
  #phase = "load";
  #log;
  #memory = null;
  #wasmExhausted = Infinity;
  #rt = null;
  #ctx = null;
  #driven = null;

  constructor(request, mode) {
    validate(request, mode);
    this.#mode = mode;
    this.#request = request;
    this.#limits = { ...request.limits };
    this.#deadline = this.#started + request.limits.wallMs;
    this.#log = createLog(request.limits);
  }

  get finished() {
    return this.answer !== null && this.answer.done !== undefined;
  }

  async boot(engine) {
    try {
      this.#memory = new WebAssembly.Memory({ initial: engine.initialPages, maximum: engine.maximumPages });
      this.#wasmExhausted = engine.maximumPages * 65536 - WASM_EXHAUSTED_SLACK;
      // Synchronous instantiate: a LinkError rejects creation (core 0.32.0's async path leaves it unhandled, E0).
      const instantiateWasm = (imports, onSuccess) => {
        const instance = new WebAssembly.Instance(engine.wasmModule, imports);
        onSuccess(instance, engine.wasmModule);
        return instance.exports;
      };
      const variant = newVariant(engine.variant, { wasmMemory: this.#memory, emscriptenModule: { instantiateWasm } });
      const quickjs = await withTimeout(newQuickJSWASMModuleFromVariant(variant), CREATE_TIMEOUT_MS);
      const rt = quickjs.newRuntime();
      rt.setMemoryLimit(this.#limits.memoryBytes);
      rt.setMaxStackSize(this.#limits.stackBytes);
      rt.setModuleLoader(() => {
        this.refused("import");
        return { error: new TypeError(TEXTS.import) };
      });
      rt.setInterruptHandler(() => this.#interrupt());
      const ctx = rt.newContext();
      this.#rt = rt;
      this.#ctx = ctx;
      installHost(ctx, this, this.#limits);
      const prelude = ctx.evalCode(PRELUDE, "prelude.js", { type: "global" });
      if (prelude.error) throw new Error(`prelude failed: ${JSON.stringify(ctx.dump(prelude.error))}`);
      this.#armed = true;
      const { source } = this.#request;
      if (utf8Bytes(source) > LIMITS.sourceMaxBytes) {
        this.answer = this.#finish("threw", { name: "RangeError", message: fill(TEXTS.sourceTooLarge, { bytes: LIMITS.sourceMaxBytes }), stack: "" });
        return;
      }
      const module = ctx.evalCode(source, "lambda.js", { type: "module" });
      if (module.error) {
        this.answer = this.#fromError(module.error, true);
        return;
      }
      const args = [
        module.value,
        ctx.newString(this.#mode),
        ctx.newString(this.#request.entry ?? ENTRY[this.#request.trigger]),
        ctx.newString(JSON.stringify(this.#request.event ?? null)),
        ctx.newNumber(this.#mode === "check" ? 1 : this.#limits.resultBytes),
        ctx.newNumber(LIMITS.maxEndpoints),
      ];
      const driven = ctx.callFunction(prelude.value, ctx.undefined, ...args);
      if (driven.error) {
        this.answer = this.#fromError(driven.error, false);
        return;
      }
      this.#driven = driven.value;
      this.answer = this.#pump();
    } catch (e) {
      this.answer = this.#hostFault(e);
    }
  }

  // Resumes the run with one answer per call of the last {calls}; returns the next answer.
  step(results) {
    if (this.finished) throw new Error("run is finished");
    const answered = (r) => this.#waiting.has(r?.id) && Object.hasOwn(r, "ok") !== Object.hasOwn(r, "error");
    if (!Array.isArray(results) || results.length !== this.#waiting.size || new Set(results.map((r) => r?.id)).size !== results.length || !results.every(answered)) {
      throw new TypeError("results must answer every waiting call exactly once with ok or error");
    }
    if (performance.now() > this.#deadline) return (this.answer = this.#finish("wall"));
    try {
      for (const r of results) {
        const deferred = this.#waiting.get(r.id);
        this.#waiting.delete(r.id);
        deferred.resolve(this.#ctx.newString(this.#envelope(r)));
      }
      return (this.answer = this.#pump());
    } catch (e) {
      return (this.answer = this.#hostFault(e));
    }
  }

  #envelope(r) {
    if (Object.hasOwn(r, "error")) {
      const code = ERROR_CODE.test(r.error?.code) ? r.error.code : "unavailable";
      return "e" + JSON.stringify({ code, message: cutBytes(String(r.error?.message ?? ""), 1000) });
    }
    const json = JSON.stringify(r.ok === undefined ? null : r.ok);
    if (utf8Bytes(json) > this.#limits.opMaxBytes) {
      return "e" + JSON.stringify({ code: "too_large", message: fill(TEXTS.answerTooLarge, { bytes: this.#limits.opMaxBytes }) });
    }
    return "o" + json;
  }

  // Ticks and wall count from the owner's module on; the platform prelude is never interrupted.
  #interrupt() {
    if (!this.#armed) return false;
    this.#ticks++;
    if (this.#stop !== null) return true;
    if (this.#ticks > this.#limits.ticks) this.#stop = "cpu";
    else if (performance.now() > this.#deadline) this.#stop = "wall";
    return this.#stop !== null;
  }

  // Host side of the guest console (host.mjs).
  log(level, text) {
    this.#log.add(level, text);
  }

  ready() {
    this.#phase = "handler";
  }

  // Host side of a prelude stub that refused a sandbox api.
  refused(api) {
    if (REFUSAL_APIS.includes(api)) this.#refusals[api] = (this.#refusals[api] ?? 0) + 1;
  }

  // One bp.* or fetch call: refused while the module loads, capped in flight and per run, else queued for the next answer.
  op(name, argsJson) {
    if (!Object.hasOwn(OPS, name)) throw new TypeError("unknown op");
    const refuse = (code, message) => {
      const deferred = this.#ctx.newPromise();
      deferred.resolve(this.#ctx.newString("e" + JSON.stringify({ code, message })));
      return deferred.handle;
    };
    if (this.#phase === "load") return refuse("not_allowed", TEXTS.loadOps);
    if (this.#waiting.size >= this.#limits.pendingCalls) {
      throw new TypeError(fill(TEXTS.pendingCalls, { pendingCalls: this.#limits.pendingCalls }));
    }
    this.#calls++;
    if (this.#calls > this.#limits.hostCalls) {
      this.#stop ??= "host_calls";
      throw new TypeError(fill(TEXTS.limit.host_calls, this.#limits));
    }
    const bytes = utf8Bytes(argsJson);
    if (bytes > this.#limits.opMaxBytes) return refuse("too_large", fill(TEXTS.argsTooLarge, { bytes: this.#limits.opMaxBytes }));
    let args;
    try {
      args = JSON.parse(argsJson);
    } catch {
      args = null;
    }
    if (!argsShapeOk(args)) return refuse("invalid_argument", fill(TEXTS.argsShape, { depth: LIMITS.opArgsMaxDepth, chars: LIMITS.opArgsMaxNameChars }));
    if (this.#unsentBytes + bytes > LIMITS.pendingArgsMaxBytes) return refuse("too_large", fill(TEXTS.pendingArgs, { bytes: LIMITS.pendingArgsMaxBytes }));
    this.#unsentBytes += bytes;
    const deferred = this.#ctx.newPromise();
    const id = this.#nextId++;
    this.#unsent.push({ id, op: name, args });
    this.#waiting.set(id, deferred);
    return deferred.handle;
  }

  #pump() {
    const jobs = this.#rt.executePendingJobs();
    if (jobs.error) return this.#fromError(jobs.error, false);
    if (this.#stop !== null) return this.#finish(this.#stop);
    const state = this.#ctx.getPromiseState(this.#driven);
    if (state.type === "fulfilled") return this.#fromEnvelope(this.#ctx.getString(state.value));
    if (state.type === "rejected") return this.#fromError(state.error, false);
    if (this.#unsent.length > 0) {
      const calls = this.#unsent;
      this.#unsent = [];
      this.#unsentBytes = 0;
      return { calls };
    }
    return this.#finish("threw", { name: "Error", message: TEXTS.neverSettled, stack: "" });
  }

  #fromEnvelope(s) {
    const kind = s[0];
    const body = s.slice(1);
    if (kind === "x") return this.#finish("output", { name: "TypeError", message: fill(TEXTS.outputNotJson, { reason: JSON.parse(body) }), stack: "" });
    if (kind === "t") {
      const record = JSON.parse(body);
      if (isStackOverflow(record)) return this.#finish("stack", null, null, record.stack);
      return this.#finish("threw", explainAbsent(record));
    }
    if (this.#mode !== "check" && this.#limits.resultBytes === 0) return this.#finish("ok", null, null);
    const limit = this.#mode === "check" ? Infinity : this.#limits.resultBytes;
    const bytes = utf8Bytes(body);
    if (bytes > limit) return this.#finish("output", { name: "RangeError", message: fill(TEXTS.outputTooLarge, { bytes, resultBytes: limit }), stack: "" });
    return this.#finish("ok", null, JSON.parse(body));
  }

  // An exception that left the guest (uncatchable interrupt, out of memory, compile error, prelude bug).
  #fromError(handle, compile) {
    const record = this.#read(handle);
    if (this.#stop !== null) return this.#finish(this.#stop, null, null, record.stack);
    if (record.name === "InternalError" && record.message === "out of memory") return this.#finish("memory", null, null, record.stack);
    if (isStackOverflow(record)) return this.#finish("stack", null, null, record.stack);
    if (compile && record.name === "SyntaxError") this.syntaxError = { message: record.message, ...position(record.stack) };
    return this.#finish("threw", explainAbsent(record));
  }

  #read(handle) {
    const field = (key) => {
      try {
        const h = this.#ctx.getProp(handle, key);
        return this.#ctx.typeof(h) === "string" ? this.#ctx.getString(h) : "";
      } catch {
        return "";
      }
    };
    return { name: field("name") || "Error", message: field("message"), stack: field("stack") };
  }

  // Host-level faults: host stack overflow -> stack (instance dropped), anything else -> crash (no internals, d4 I17).
  #hostFault(e) {
    this.fault = e;
    if (e instanceof RangeError && /Maximum call stack size exceeded/.test(e.message)) return this.#finish("stack");
    return this.#finish("crash");
  }

  #finish(outcome, error = null, result = null, stack = "") {
    const limits = this.#limits;
    // Linear memory at the wasm maximum: allocation failed below the engine limit (fragmentation) and the engine may throw null.
    if (outcome === "threw" && this.#memory !== null && this.#memory.buffer.byteLength >= this.#wasmExhausted) {
      outcome = "memory";
      error = null;
    }
    const text = TEXTS.limit[outcome];
    const record = error ?? (text === undefined ? null : { name: "LimitError", message: fill(text, { ...limits, memoryMiB: limits.memoryBytes / 1048576 }), stack });
    if (this.#unsent.length > 0 && (outcome === "ok" || outcome === "threw")) {
      this.#log.add("warn", fill(TEXTS.notAwaited, { count: this.#unsent.length }));
    }
    const done = {
      outcome,
      result: outcome === "ok" ? result : null,
      error: record === null ? null : cutError(record, limits.errorMaxBytes),
      logs: this.#log.lines(),
      usage: {
        wallMs: Math.round(performance.now() - this.#started),
        ticks: this.#ticks,
        peakMemBytes: this.#memory === null ? 0 : this.#memory.buffer.byteLength,
        hostCalls: this.#calls,
        refusals: { ...this.#refusals },
      },
    };
    this.#ctx = null;
    this.#rt = null;
    this.#driven = null;
    this.#memory = null;
    this.#unsent = [];
    this.#waiting.clear();
    return { done };
  }
}
