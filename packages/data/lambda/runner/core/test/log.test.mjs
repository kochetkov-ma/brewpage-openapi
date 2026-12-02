import { test } from "node:test";
import assert from "node:assert/strict";
import { cutError } from "../host.mjs";
import { endpoint, run, summary } from "./support.mjs";

const stored = (logs) => logs.reduce((n, l) => n + Buffer.byteLength(`${l.level} ${l.text}\n`), 0);

test("GIVEN 60 console lines WHEN the run ends THEN 50 are kept plus one drop marker (D32)", async () => {
  const { done } = await run(endpoint("for (let i = 0; i < 60; i++) console.log('line', i);"));
  assert.deepEqual(
    done.logs,
    [...Array.from({ length: 50 }, (_, i) => ({ level: "log", text: `line ${i}` })), { level: "warn", text: "[10 lines dropped]" }],
    "line cap 50, then one marker",
  );
});

test("GIVEN long, multibyte and hostile console values WHEN logged THEN each line is cleaned and cut within 2 KiB (D32, d4 T12)", async () => {
  const { done } = await run(endpoint(`
    console.warn('x'.repeat(5000));
    console.info('é'.repeat(2000));
    console.error('a\\u0000b\\u202Ec\\td\\ne', { k: 1n }, [1, undefined], null, undefined, Symbol('s'), () => 1);
    const o = {}; o.o = o;
    console.log(new TypeError('bad'), o, new Map([[1, 2]]));`));
  assert.deepEqual(
    { logs: done.logs, bytes: done.logs.map((l) => Buffer.byteLength(l.text)) },
    {
      logs: [
        { level: "warn", text: `${"x".repeat(2042)} [cut]` },
        { level: "info", text: `${"é".repeat(1021)} [cut]` },
        { level: "error", text: 'abc d e {"k":"1n"} [1,null] null undefined Symbol(s) [Function (anonymous)]' },
        { level: "log", text: 'TypeError: bad {"o":"[Circular]"} {"Map":[[1,2]]}' },
      ],
      bytes: [2048, 2048, 75, 49],
    },
    "controls and bidi stripped, whole code points kept, marker inside the 2048-byte line",
  );
});

test("GIVEN 2 KiB lines WHEN the run log passes 16 KiB THEN lines stop before the cap and the stored log is exact (D32)", async () => {
  const { done } = await run(endpoint("for (let i = 0; i < 10; i++) console.log('y'.repeat(2048));"));
  assert.deepEqual(
    { lines: done.logs.length, last: done.logs.at(-1), bytes: stored(done.logs) },
    { lines: 8, last: { level: "warn", text: "[3 lines dropped]" }, bytes: 14394 },
    "7 lines x 2053 bytes + marker 23 bytes, stored as 'level text' lines",
  );
});

test("GIVEN a huge error message or stack WHEN the run ends THEN the error fits 2 KiB, stack cut first (D32)", async () => {
  const { done } = await run(endpoint("throw new Error('m'.repeat(3000));"));
  const frames = "    at f (lambda.js:1:1)\n".repeat(200);
  assert.deepEqual(
    { thrown: summary(done), stack: done.error.stack, cut: cutError({ name: "Error", message: "boom", stack: frames }, 2048) },
    {
      thrown: { outcome: "threw", result: null, error: `Error: ${"m".repeat(2034)} [cut]` },
      stack: "",
      cut: { name: "Error", message: "boom", stack: `${frames.slice(0, 2030)} [cut]` },
    },
    "name + ': ' + message + newline + stack <= 2048 bytes",
  );
});
