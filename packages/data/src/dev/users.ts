// Fake users of a `signIn` page: the owner, then users.json beside state.json, else three samples; never published.
import { createHash } from "node:crypto";
import type { Person } from "./access.js";
import type { Json } from "./core.js";
import { isObject, ROLE_SHAPE, roleText, type Ask, type SignIn, type StateConfig } from "./state-config.js";
import { DEV_TEXTS, fill } from "./texts.js";

/** One line of users.json: a BrewPage account, what this person ticks at the sign-in, and what the author gave them. */
export interface FakeUser {
  /** Who it is in `dev.signIn` and the picker, on this machine only: the page and lambda.js never get it. */
  name: string;
  /** Typed at the sign-in; left out = a random `anon-...` one. */
  nickname?: string | null;
  /** The account's address; left out = `person-<row>@example.com`. */
  email?: string;
  firstName?: string;
  lastName?: string;
  /** Ticks of this person; they count only for what `signIn.ask` asks. */
  share?: (keyof Ask)[];
  /** Given by the author to a listed person. */
  role?: string | null;
  /** `true` (default) = the author invited this email; `false` = a stranger to the page. */
  listed?: boolean;
}

/** [nickname] null = random; [email] null only for the owner, who shares nothing with themselves. */
export interface User extends Omit<Required<FakeUser>, "nickname" | "email"> {
  nickname: string | null;
  email: string | null;
  owner: boolean;
}

const NAME_MAX = 40;
const NAME_PART_MAX = 64;
const EMAIL_MAX = 254;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TICKS: readonly string[] = ["email", "name"] satisfies (keyof Ask)[];
const FIRST_WORDS = ["amber", "brave", "calm", "clever", "gentle", "golden", "lucky", "quiet"];
const SECOND_WORDS = ["badger", "falcon", "heron", "lynx", "otter", "panda", "robin", "tiger"];

/** Name of the page's owner among the fake users: always there, first in the list. */
export const OWNER = "owner";
/** The owner's own address, taken by nobody else. */
export const OWNER_EMAIL = "owner@example.com";
const PAGE_OWNER: User = { name: OWNER, nickname: null, email: null, firstName: "", lastName: "", share: [], role: null, listed: true, owner: true };

const size = (text: string): number => [...text].length;
export const isEmail = (text: string): boolean => size(text) <= EMAIL_MAX && EMAIL.test(text);
const sha256 = (text: string): Buffer => createHash("sha256").update(`brewpage-dev:${text}`).digest();
export const hex16 = (text: string): string => sha256(text).toString("hex").slice(0, 16);
/** First `u_` id of the person called [name]. */
export const personId = (name: string): string => `u_${hex16(name)}`;

/** The same nickname for the same [name] on every start, in the shape of BrewPage's random ones. */
function anonNickname(name: string): string {
  const h = sha256(name);
  return `anon-${FIRST_WORDS[h[0] % 8]}-${SECOND_WORDS[h[1] % 8]}-${String(h.readUInt16BE(2) % 10000).padStart(4, "0")}`;
}

/** Ann and Ben are listed with the first two roles of the list rules, Cleo joins alone and shares only what she must. */
function samples({ rules, signIn }: StateConfig): FakeUser[] {
  const roles = [...new Set([...rules.values()].flatMap((r) => [r.write, r.read]).filter((v) => Array.isArray(v)).flat())];
  return [
    { name: "Ann", email: "ann@example.com", firstName: "Ann", lastName: "Lee", share: ["email", "name"], role: roles[0] ?? null },
    { name: "Ben", nickname: "Ben", email: "ben@example.com", firstName: "Ben", lastName: "Hill", role: roles[1] ?? null },
    { name: "Cleo", email: "cleo@example.com", firstName: "Cleo", lastName: "Moss", share: signIn?.ask.email === "required" ? ["email"] : [], listed: false },
  ];
}

/** The owner, then the users of a users.json value; null = no file. Throws an Error naming the row. */
export function readUsers(value: Json | null, state: StateConfig): User[] {
  const bad = (what: string): Error => new Error(fill(DEV_TEXTS.usersInvalid, { what }));
  const rows = value ?? (samples(state) as unknown as Json);
  if (!Array.isArray(rows)) throw bad("it must be a list of users");
  const names = new Set([OWNER]);
  const emails = new Set<string>();
  const users = rows.map((row, i): User => {
    if (!isObject(row)) throw bad(`user ${i} must be an object`);
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (name === "" || size(name) > NAME_MAX) throw bad(`name of user ${i} must be 1 to ${NAME_MAX} characters`);
    if (name === OWNER) throw bad(`the name ${OWNER} is the page's owner, who is always there`);
    if (names.has(name)) throw bad(`the name ${name} is there twice`);
    names.add(name);
    const text = (key: string, max: number, fallback: string): string => {
      const given = row[key] ?? fallback;
      if (typeof given !== "string" || size(given.trim()) > max) throw bad(`${key} of ${name} must be a text of up to ${max} characters`);
      return given.trim();
    };
    const nickname = text("nickname", NAME_MAX, "") || null;
    if (nickname !== null && /^anon-/i.test(nickname)) throw bad(`nickname of ${name} can't start with anon-; leave it out for a random one`);
    const email = text("email", EMAIL_MAX, `person-${i + 1}@example.com`);
    if (!isEmail(email)) throw bad(`email of ${name} must be an email address`);
    if (email.toLowerCase() === OWNER_EMAIL) throw bad(`the email ${OWNER_EMAIL} is the page's owner's`);
    if (emails.has(email.toLowerCase())) throw bad(`the email ${email} is there twice`);
    emails.add(email.toLowerCase());
    const firstName = text("firstName", NAME_PART_MAX, "");
    const lastName = text("lastName", NAME_PART_MAX, "");
    const share = row.share ?? [];
    if (!Array.isArray(share) || !share.every((key) => typeof key === "string" && TICKS.includes(key))) throw bad(`share of ${name} must be a list of email and name`);
    if (share.includes("name") && firstName === "" && lastName === "") throw bad(`${name} shares a name: give firstName or lastName`);
    const role = roleText(row.role ?? null);
    if (role === null && (row.role ?? null) !== null) throw bad(`role of ${name} must be null or a role of ${ROLE_SHAPE}`);
    const listed = row.listed ?? true;
    if (typeof listed !== "boolean") throw bad(`listed of ${name} must be true or false`);
    return { name, nickname, email, firstName, lastName, share: share as (keyof Ask)[], role, listed, owner: false };
  });
  return [PAGE_OWNER, ...users];
}

const ticks = (user: User, signIn: SignIn, key: keyof Ask): boolean => signIn.ask[key] !== undefined && user.share.includes(key);

/** False = the page requires an email that this person neither ticks nor was invited by: 403 STATE_CONSENT_REQUIRED. */
export const consents = (user: User, signIn: SignIn): boolean => signIn.ask.email !== "required" || user.owner || user.listed || user.share.includes("email");

/** [user] as the page, the code and the owner's list get them; [came] false = listed, has not signed in yet. */
export function personOf(user: User, signIn: SignIn, role: string | null, came = true): Person {
  const email = user.listed || (came && ticks(user, signIn, "email")) ? user.email : null;
  const named = came && ticks(user, signIn, "name");
  return {
    id: personId(user.name),
    nickname: came ? (user.nickname ?? anonNickname(user.name)) : null,
    nicknameAuto: came && user.nickname === null,
    grants: role === null || user.owner ? {} : { role },
    ...(email === null ? {} : { email }),
    ...(named && user.firstName !== "" ? { firstName: user.firstName } : {}),
    ...(named && user.lastName !== "" ? { lastName: user.lastName } : {}),
  };
}
