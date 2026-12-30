// state.json as publish reads it (brewpage-app StateConfigValidator, structural subset): sign-in, list rules, choices, index, maxDocBytes clamp.
import type { Json } from "./core.js";
import { STATE_TEXTS, fill } from "./texts.js";

/** Visitor sign-in of the page; `users` (a shared user list) is resolved only on BrewPage. */
export interface SignIn {
  ask: Ask;
  who: "anyone" | "list";
  newRole: string | null;
}

/** What the author asks people to share; an absent key is not asked. */
export interface Ask {
  email?: "optional" | "required";
  name?: "optional";
}

export interface CollectionRule {
  mode: "private" | "shared";
  /** An array = roles, `[]` = nobody but the author. */
  write: "visitors" | "author" | "accounts" | string[];
  read: "everyone" | "accounts" | string[];
  choices: Record<string, string[]>;
  index: string | null;
  files: boolean;
  declared: boolean;
}

export interface StateConfig {
  rules: Map<string, CollectionRule>;
  maxDocBytes: number;
  /** Null = the page has no visitor sign-in. */
  signIn: SignIn | null;
  /** Publish notices for unknown keys BrewPage ignores (`state-config-ignored`). */
  ignored: string[];
  /** Publish notices for sign-in, `read` and role values BrewPage cannot use as sent (`sign-in-invalid`). */
  signInInvalid: string[];
}

/** A `state` refusal: STATE_INVALID with part "data settings". */
export class SettingsError extends Error {
  readonly code = "invalid_argument";
}

const LIST = /^[a-z][a-z0-9_-]{0,31}$/;
const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const MAX_ROLE = 40;
const RESERVED_ROLES = ["owner", "user", "visitor"];
export const ROLE_SHAPE = `1 to ${MAX_ROLE} characters, no control characters, not owner, user or visitor`;
const MAX_ROLES = 8;
const ROLE_LIST = `a list of up to ${MAX_ROLES} roles, each ${ROLE_SHAPE}`;
const CLOSED = "read as [], nobody but the author";
const MAX_COLLECTIONS = 32;
const DEFAULT_DOC_BYTES = 16384;
// brewpage-app ConfigKey, RuleKey and MAX_IGNORED_NOTICES.
const TOP_KEYS = new Set(["collections", "captcha", "maxDocBytes", "maxDocsPerVisitor", "maxBytesPerVisitor", "accountOffer", "signIn"]);
const RULE_KEYS = new Set(["mode", "write", "read", "ownerView", "choices", "index", "maxDocsPerVisitor", "files"]);
const MAX_IGNORED_NOTICES = 5;
export const isObject = (v: Json | undefined): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);
const invalid = (what: string): SettingsError => new SettingsError(fill(STATE_TEXTS.invalid, { part: "data settings", what }));

const UNDECLARED: CollectionRule = { mode: "private", write: "visitors", read: "everyone", choices: {}, index: null, files: false, declared: false };

export const ruleOf = (state: StateConfig, list: string): CollectionRule => state.rules.get(list) ?? UNDECLARED;

// What one parse collects: unknown keys, closed sign-in values, lists that send read "everyone", the first unknown `write` word (a 400 without `signIn`).
interface Findings {
  ignored: string[];
  closed: string[];
  everyone: Set<string>;
  writeRefusal: SettingsError | null;
}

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

/** A role as stored (server `SignIn.roleText`): trimmed text of [ROLE_SHAPE], else null. */
export function roleText(raw: Json): string | null {
  const role = typeof raw === "string" ? raw.trim() : "";
  const size = [...role].length;
  return size < 1 || size > MAX_ROLE || /[\p{Cc}\p{Cs}]/u.test(role) || RESERVED_ROLES.includes(role.toLowerCase()) ? null : role;
}

/** Up to 8 distinct roles of an array, null when it is none or holds anything else. */
function roleList(raw: Json): string[] | null {
  if (!Array.isArray(raw)) return null;
  const roles = new Set(raw.map(roleText));
  return roles.has(null) || roles.size > MAX_ROLES ? null : ([...roles] as string[]);
}

function rule(list: string, raw: Json, found: Findings): CollectionRule {
  if (raw === null || raw === true) return { ...UNDECLARED, declared: true };
  if (typeof raw === "string") {
    const mode = pick(raw, ["private", "shared"] as const);
    if (mode === null) throw invalid(`list ${list} must be an object`);
    return { ...UNDECLARED, mode, declared: true };
  }
  if (!isObject(raw)) throw invalid(`list ${list} must be an object`);
  for (const key of Object.keys(raw)) if (!RULE_KEYS.has(key)) found.ignored.push(`${list}.${key}`);
  const closed = (what: string): string[] => {
    found.closed.push(`Setting ${what}; ${CLOSED}.`);
    return [];
  };
  const r: CollectionRule = { ...UNDECLARED, declared: true };
  if (raw.mode !== undefined && raw.mode !== null) {
    r.mode = pick(raw.mode, ["private", "shared"] as const) ?? (() => { throw invalid(`mode of list ${list} must be "private" or "shared"`); })();
  }
  if (Array.isArray(raw.write)) r.write = roleList(raw.write) ?? closed(`write of list ${list} must be ${ROLE_LIST}`);
  else if (raw.write !== undefined && raw.write !== null) {
    const words = `write of list ${list} must be "visitors", "author" or "accounts"`;
    const word = pick(raw.write, ["visitors", "author", "accounts"] as const);
    if (typeof raw.write === "string" && word === null) found.writeRefusal ??= invalid(words);
    r.write = word ?? closed(words);
  }
  if (raw.read !== undefined && raw.read !== null) {
    r.read = pick(raw.read, ["everyone", "accounts"] as const) ?? roleList(raw.read) ?? closed(`read of list ${list} must be "everyone", "accounts" or ${ROLE_LIST}`);
    if (r.read === "everyone") found.everyone.add(list);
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

function signInOf(raw: Json | undefined, found: Findings): SignIn | null {
  if (raw === undefined || raw === null || raw === false) return null;
  if (raw !== true && !isObject(raw)) {
    found.closed.push("Setting signIn must be an object, true, false or null; left as it was.");
    return null;
  }
  const out: SignIn = { ask: {}, who: "anyone", newRole: null };
  for (const [key, value] of Object.entries(raw === true ? {} : raw)) {
    if (key === "ask") out.ask = value === null ? {} : askOf(value, found);
    else if (key === "who") {
      const word = value === null ? "anyone" : pick(value, ["anyone", "list"] as const);
      if (word === null) found.closed.push('Setting signIn.who must be "anyone" or "list"; read as "list".');
      out.who = word ?? "list";
    } else if (key === "newRole") {
      out.newRole = roleText(value);
      if (value !== null && out.newRole === null) found.closed.push(`Setting signIn.newRole must be a role of ${ROLE_SHAPE}; dropped.`);
    } else if (key === "users") {
      if (value !== null && typeof value !== "string") found.closed.push('Setting signIn.users must be a page link or "own"; dropped.');
    } else found.ignored.push(`signIn.${key}`);
  }
  return out;
}

function askOf(raw: Json, found: Findings): Ask {
  if (!isObject(raw)) {
    found.closed.push("Setting signIn.ask must be an object; dropped, nothing is asked.");
    return {};
  }
  const ask: Ask = {};
  for (const [key, value] of Object.entries(raw)) {
    const word = pick(value, ["optional", "required"] as const);
    if (key !== "email" && key !== "name") found.ignored.push(`signIn.ask.${key}`);
    else if (value === null) continue;
    else if (word === null) found.closed.push(`Setting signIn.ask.${key} must be ${key === "email" ? '"optional" or "required"' : '"optional"'}; dropped, it is not asked.`);
    else if (key === "email") ask.email = word;
    else {
      ask.name = "optional";
      if (word === "required") found.closed.push('Setting signIn.ask.name must be "optional"; read as "optional".');
    }
  }
  return ask;
}

/** Server `peopleRule` on publish: `read` and role rules without `signIn` stay as sent and match nobody. */
function peopleRule(name: string, r: CollectionRule, signIn: SignIn | null, { closed, everyone }: Findings): void {
  // `[]` waits for no `signIn`: it lets nobody in anyway.
  const gap = (key: "read" | "write"): void => {
    if (signIn === null && r[key].length > 0) closed.push(`Setting ${key} of list ${name} needs signIn; kept as sent, it lets nobody in until then.`);
  };
  if (Array.isArray(r.write)) gap("write");
  if (r.read === "everyone" && (r.mode === "shared" || !everyone.has(name))) return;
  if (r.mode !== "shared") {
    closed.push(`Setting read of list ${name} needs mode "shared"; dropped, the list stays private.`);
    r.read = "everyone";
    return;
  }
  gap("read");
}

/** state.json value -> settings; throws [SettingsError] with the server's wording for the shapes it refuses. */
export function parseStateConfig(value: Json): StateConfig {
  let cfg: Json = value;
  if (isObject(cfg) && Object.keys(cfg).length === 1 && (isObject(cfg.state) || isObject(cfg.config))) cfg = (cfg.state ?? cfg.config) as Json;
  if (cfg === null) cfg = {};
  if (!isObject(cfg)) throw invalid("they must be a JSON object");
  const rules = new Map<string, CollectionRule>();
  const found: Findings = { ignored: Object.keys(cfg).filter((key) => !TOP_KEYS.has(key)), closed: [], everyone: new Set(), writeRefusal: null };
  const cols = cfg.collections;
  if (Array.isArray(cols)) {
    for (const n of cols) {
      if (typeof n !== "string") throw invalid("collections must be an object of lists");
      rules.set(listName(n), { ...UNDECLARED, declared: true });
    }
  } else if (isObject(cols)) {
    for (const [name, raw] of Object.entries(cols)) rules.set(listName(name), rule(name, raw, found));
  } else if (cols !== undefined && cols !== null) {
    throw invalid("collections must be an object of lists");
  }
  const signIn = signInOf(cfg.signIn, found);
  // A wrong `write` word stays a refusal on a page that sends no `signIn`.
  if (signIn === null && found.writeRefusal !== null) throw found.writeRefusal;
  if (rules.size > MAX_COLLECTIONS) throw invalid(`they declare more than ${MAX_COLLECTIONS} lists`);
  for (const [name, r] of rules) {
    if (r.write === "author" && r.mode !== "shared") throw invalid(`write "author" of list ${name} needs mode "shared"`);
    peopleRule(name, r, signIn, found);
    if (r.write === "author") r.files = false;
  }
  const max = typeof cfg.maxDocBytes === "number" ? Math.min(65536, Math.max(1024, Math.trunc(cfg.maxDocBytes))) : DEFAULT_DOC_BYTES;
  const { ignored } = found;
  const more = ignored.length - MAX_IGNORED_NOTICES;
  const notices = ignored.slice(0, MAX_IGNORED_NOTICES).map((key) => `Unknown \`state\` key ${[...key].length > 64 ? `${[...key].slice(0, 64).join("")}…` : key} ignored.`);
  if (more > 0) notices.push(`${more} more unknown \`state\` ${more === 1 ? "key" : "keys"} ignored.`);
  return { rules, maxDocBytes: max, signIn, ignored: notices, signInInvalid: [...new Set(found.closed)] };
}
