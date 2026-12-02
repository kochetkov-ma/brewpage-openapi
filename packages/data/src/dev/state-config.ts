// state.json as publish reads it (brewpage-app StateConfigValidator, structural subset): list rules, choices, index, maxDocBytes clamp.
import type { Json } from "./core.js";
import { STATE_TEXTS, fill } from "./texts.js";

export interface CollectionRule {
  mode: "private" | "shared";
  write: "visitors" | "author" | "accounts";
  choices: Record<string, string[]>;
  index: string | null;
  files: boolean;
  declared: boolean;
}

export interface StateConfig {
  rules: Map<string, CollectionRule>;
  maxDocBytes: number;
  /** Publish notices for unknown keys BrewPage ignores (`state-config-ignored`). */
  ignored: string[];
}

/** A `state` refusal: STATE_INVALID with part "data settings". */
export class SettingsError extends Error {
  readonly code = "invalid_argument";
}

const LIST = /^[a-z][a-z0-9_-]{0,31}$/;
const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const MAX_COLLECTIONS = 32;
const DEFAULT_DOC_BYTES = 16384;
// brewpage-app ConfigKey, RuleKey and MAX_IGNORED_NOTICES.
const TOP_KEYS = new Set(["collections", "captcha", "maxDocBytes", "maxDocsPerVisitor", "maxBytesPerVisitor", "accountOffer"]);
const RULE_KEYS = new Set(["mode", "write", "ownerView", "choices", "index", "maxDocsPerVisitor", "files"]);
const MAX_IGNORED_NOTICES = 5;
const isObject = (v: Json | undefined): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);
const invalid = (what: string): SettingsError => new SettingsError(fill(STATE_TEXTS.invalid, { part: "data settings", what }));

const UNDECLARED: CollectionRule = { mode: "private", write: "visitors", choices: {}, index: null, files: false, declared: false };

export const ruleOf = (state: StateConfig, list: string): CollectionRule => state.rules.get(list) ?? UNDECLARED;

function pick<T extends string>(raw: Json | undefined, values: readonly T[]): T | null {
  return typeof raw === "string" ? values.find((v) => v === raw.trim().toLowerCase()) ?? null : null;
}

function listName(name: string): string {
  if (name === "_storage") throw invalid("the list name _storage is reserved");
  if (!LIST.test(name)) throw invalid("a list name must start with a-z and use only a-z, 0-9, _ and -, up to 32 characters");
  return name;
}

function flag(raw: Json, list: string, key: string): boolean {
  if (raw === null || raw === false) return false;
  if (raw === true) return true;
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : null;
  if (text === "true" || text === "false") return text === "true";
  throw invalid(`${key} of list ${list} must be true or false`);
}

function choices(raw: Json, list: string): Record<string, string[]> {
  if (!isObject(raw)) throw invalid(`choices of list ${list} must be an object of field -> values`);
  const out: Record<string, string[]> = {};
  for (const [field, values] of Object.entries(raw)) {
    if (!FIELD.test(field)) throw invalid(`a choices field of list ${list} must be a letter or _, then letters, digits or _, up to 64 characters`);
    if (!Array.isArray(values)) throw invalid(`choices.${field} of list ${list} must be a list of texts`);
    out[field] = values.map((v) => {
      if (!["string", "number", "boolean"].includes(typeof v)) throw invalid(`choices.${field} of list ${list} must be a list of texts`);
      const text = String(v);
      if ([...text].length < 1 || [...text].length > 64) throw invalid(`each choice of list ${list} must be 1 to 64 characters`);
      if (text === "other") throw invalid(`the choice "other" of list ${list} is reserved`);
      return text;
    });
    if (out[field].length > 32) throw invalid(`choices.${field} of list ${list} allows at most 32 values`);
    if (Object.keys(out).length > 4) throw invalid(`list ${list} allows at most 4 choices fields`);
  }
  return out;
}

function rule(list: string, raw: Json, ignored: string[]): CollectionRule {
  if (raw === null || raw === true) return { ...UNDECLARED, declared: true };
  if (typeof raw === "string") {
    const mode = pick(raw, ["private", "shared"] as const);
    if (mode === null) throw invalid(`list ${list} must be an object`);
    return { ...UNDECLARED, mode, declared: true };
  }
  if (!isObject(raw)) throw invalid(`list ${list} must be an object`);
  for (const key of Object.keys(raw)) if (!RULE_KEYS.has(key)) ignored.push(`${list}.${key}`);
  const r: CollectionRule = { ...UNDECLARED, declared: true };
  if (raw.mode !== undefined && raw.mode !== null) {
    r.mode = pick(raw.mode, ["private", "shared"] as const) ?? (() => { throw invalid(`mode of list ${list} must be "private" or "shared"`); })();
  }
  if (raw.write !== undefined && raw.write !== null) {
    r.write = pick(raw.write, ["visitors", "author", "accounts"] as const)
      ?? (() => { throw invalid(`write of list ${list} must be "visitors", "author" or "accounts"`); })();
  }
  if (raw.files !== undefined) r.files = flag(raw.files, list, "files");
  if (raw.choices !== undefined && raw.choices !== null) r.choices = choices(raw.choices, list);
  if (raw.index !== undefined && raw.index !== null) {
    if (typeof raw.index !== "string" || !FIELD.test(raw.index)) {
      throw invalid(`index of list ${list} must be a field name: a letter or _, then letters, digits or _, up to 64 characters`);
    }
    r.index = raw.index;
  }
  if (r.write === "author" && raw.mode !== undefined && r.mode !== "shared") throw invalid(`write "author" of list ${list} needs mode "shared"`);
  return r;
}

/** state.json value -> settings; throws [SettingsError] with the server's wording for the shapes it refuses. */
export function parseStateConfig(value: Json): StateConfig {
  let cfg: Json = value;
  if (isObject(cfg) && Object.keys(cfg).length === 1 && (isObject(cfg.state) || isObject(cfg.config))) cfg = (cfg.state ?? cfg.config) as Json;
  if (cfg === null) cfg = {};
  if (!isObject(cfg)) throw invalid("they must be a JSON object");
  const rules = new Map<string, CollectionRule>();
  const ignored = Object.keys(cfg).filter((key) => !TOP_KEYS.has(key));
  const cols = cfg.collections;
  if (Array.isArray(cols)) {
    for (const n of cols) {
      if (typeof n !== "string") throw invalid("collections must be an object of lists");
      rules.set(listName(n), { ...UNDECLARED, declared: true });
    }
  } else if (isObject(cols)) {
    for (const [name, raw] of Object.entries(cols)) rules.set(listName(name), rule(name, raw, ignored));
  } else if (cols !== undefined && cols !== null) {
    throw invalid("collections must be an object of lists");
  }
  if (rules.size > MAX_COLLECTIONS) throw invalid(`they declare more than ${MAX_COLLECTIONS} lists`);
  for (const [name, r] of rules) {
    if (r.write === "author" && r.mode !== "shared") throw invalid(`write "author" of list ${name} needs mode "shared"`);
    if (r.write === "author") r.files = false;
  }
  const max = typeof cfg.maxDocBytes === "number" ? Math.min(65536, Math.max(1024, Math.trunc(cfg.maxDocBytes))) : DEFAULT_DOC_BYTES;
  const more = ignored.length - MAX_IGNORED_NOTICES;
  const notices = ignored.slice(0, MAX_IGNORED_NOTICES).map((key) => `Unknown \`state\` key ${[...key].length > 64 ? `${[...key].slice(0, 64).join("")}…` : key} ignored.`);
  if (more > 0) notices.push(`${more} more unknown \`state\` ${more === 1 ? "key" : "keys"} ignored.`);
  return { rules, maxDocBytes: max, ignored: notices };
}
