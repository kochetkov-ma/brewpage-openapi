import { randomUUID } from "node:crypto";

/** Strings over this many characters are written in slices of it. */
const SLICE = 64 * 1024;

function* slices(text: string): Generator<string> {
  for (let at = 0; at < text.length;) {
    let end = Math.min(at + SLICE, text.length);
    // A surrogate pair stays in one slice.
    if (end < text.length && (text.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--;
    yield JSON.stringify(text.slice(at, end)).slice(1, -1);
    at = end;
  }
}

/** `JSON.stringify` for a request body; with long strings inside, the same JSON as UTF-8 bytes, never one more string of its whole size. */
export function jsonBody(value: unknown): string | Uint8Array<ArrayBuffer> {
  const held: string[] = [];
  const mark = randomUUID();
  const frame = JSON.stringify(value, (_key, item: unknown) => typeof item === "string" && item.length > SLICE ? (held.push(item), mark) : item);
  if (held.length === 0) return frame;
  const around = frame.split(mark);
  function* parts(): Generator<string> {
    for (const [at, text] of around.entries()) {
      yield text;
      if (at < held.length) yield* slices(held[at]);
    }
  }
  let size = 0;
  for (const part of parts()) size += Buffer.byteLength(part);
  const bytes = Buffer.from(new ArrayBuffer(size));
  let at = 0;
  for (const part of parts()) at += bytes.write(part, at);
  return bytes;
}

/** A parsed JSON value and every value inside it, without those inside `closed`. */
function* valuesOf(value: unknown, closed?: unknown): Generator<unknown> {
  yield value;
  const open = [value];
  while (open.length > 0) {
    const holder = open.pop();
    if (typeof holder !== "object" || holder === null) continue;
    for (const item of Object.values(holder)) {
      yield item;
      if (typeof item === "object" && item !== closed) open.push(item);
    }
  }
}

/** Whether a parsed JSON value holds more than `limit` values at any depth, those inside `closed` not counted. */
export function holdsMoreEntries(value: unknown, limit: number, closed?: unknown): boolean {
  let entries = -1;
  for (const _ of valuesOf(value, closed)) if (++entries > limit) return true;
  return false;
}

/** Whether a parsed JSON value holds a number outside the JSON range. */
export function holdsInfinity(value: unknown): boolean {
  for (const item of valuesOf(value)) if (item === Infinity || item === -Infinity) return true;
  return false;
}

/** Whether JSON text holds more than `limit` values, by its separators outside strings. */
export function holdsMoreValues(json: Buffer, limit: number): boolean {
  let quoted = false;
  let values = 0;
  for (let at = 0; at < json.length; at++) {
    const byte = json[at];
    if (quoted) {
      if (byte === 0x5c) at++;
      else if (byte === 0x22) quoted = false;
    } else if (byte === 0x22) quoted = true;
    else if ((byte === 0x2c || byte === 0x5b || byte === 0x7b) && ++values > limit) return true;
  }
  return false;
}
