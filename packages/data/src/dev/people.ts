/// <reference types="node" />
// People of a `signIn` page (brewpage-app StatePageUsers, StateOwnerUsers): sign-ins, invitations and the author's `_users` calls.
import { randomBytes } from "node:crypto";
import type { ListedUser } from "../types.js";
import type { Person } from "./access.js";
import type { Json } from "./core.js";
import { refusal, stateInvalid } from "./errors.js";
import { ROLE_SHAPE, roleText, type SignIn } from "./state-config.js";
import { instant, type SignedUser, type Store } from "./store.js";
import { STATE_TEXTS } from "./texts.js";
import { isEmail, OWNER_EMAIL, personOf, type User } from "./users.js";

const PAGE = 50;
const MAX_ROLES = 50;
const MAX_ROWS = 100;
const MAX_Q = 100;
const MAX_USERS = 10_000;

type Body = { [key: string]: Json };

/** One person: the account as it is now, what the store keeps of them, and the store's key. */
interface Row {
  user: User;
  kept: SignedUser;
}

/** What a sign-in finds before anything is stored; [address] = the invitation it takes over. */
export interface Found extends Row {
  joined: boolean;
  address: string | null;
}

const invalid = (what: string): Error => stateInvalid("request", what);
const joined = (kept: SignedUser): boolean => kept.lastSignInAt !== undefined;
const newId = (): string => `u_${randomBytes(8).toString("hex")}`;

function members(value: Json, allowed: string[], at: string): Body {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw invalid(`${at} must be an object`);
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw invalid(`${at} takes only ${allowed.join(" and ")}`);
  return value;
}

const isText = (value: Json): value is string => typeof value === "string" && !/[\0\p{Cs}]/u.test(value);

/** Text or null; an absent value reads like null. */
function textOf(value: Json | undefined, at: string): string | null {
  if (value === undefined || value === null) return null;
  if (!isText(value)) throw invalid(`${at} must be text`);
  return value;
}

/** Sent role of a `grants` map, null = none: the map replaces what was there. */
const sentRole = (value: Json, at: string): string | null => textOf(members(value, ["role"], at).role, `${at}.role`);

function acceptedRole(role: string | null, at: string): string | null {
  const text = roleText(role);
  if (text === null && role !== null) throw invalid(`${at}.role must be null or a role of ${ROLE_SHAPE}`);
  return text;
}

export class People {
  readonly #opened = Date.now();

  constructor(
    private readonly store: Store,
    private readonly known: User[],
    private readonly signIn: SignIn,
  ) {}

  /** Who can sign in here: the owner, users.json, then addresses the author added that nobody there has. */
  accounts(): User[] {
    const emails = new Set(this.known.map((u) => u.email?.toLowerCase()));
    return [...this.known, ...this.#added().filter((u) => !emails.has(u.name))].map((u) => this.#row(u).user);
  }

  /** The person signed in as [name]; null = never, deleted or blocked. */
  live(name: string): Person | null {
    const row = this.#rows().find((r) => r.user.name === name);
    return row === undefined || !joined(row.kept) || row.kept.blocked === true ? null : this.person(row);
  }

  person({ user, kept }: Row): Person {
    const role = kept.role === undefined && !user.listed ? this.signIn.newRole : user.role;
    const person = personOf(user, this.signIn, role, user.owner || joined(kept));
    return kept.id === undefined ? person : { ...person, id: kept.id };
  }

  /** Own row of [user], else the invitation of their address; a row without an invitation takes a later one over. */
  find(user: User): Found {
    const own = this.#row(user);
    const address = user.email?.toLowerCase() ?? null;
    const invitation = address === null || address === user.name ? undefined : this.store.users.get(address);
    if (address === null || invitation?.email === undefined || invitation.listed !== true) return { ...own, joined: joined(own.kept), address: null };
    const { email: _email, ...rest } = invitation;
    const given = { ...rest, id: rest.id ?? personOf({ ...user, name: address }, this.signIn, null).id };
    const kept = joined(own.kept) ? { ...own.kept, listed: true, role: given.role ?? this.person(own).grants.role ?? null } : given;
    return { ...this.#row(user, kept), joined: joined(own.kept), address };
  }

  /** [user] as this sign-in shows them to `onSignIn`: here, with the nickname they will have. */
  arriving(found: Found): Person {
    return this.person({ ...found, kept: { ...found.kept, lastSignInAt: 0 } });
  }

  /** Keeps the sign-in; [role] undefined = unchanged, [guest] = whose entries become theirs. */
  join(found: Found, role: string | null | undefined, guest: string | null, visitor: string): void {
    const { user, kept, address } = found;
    const now = this.store.now();
    if (address !== null) this.store.users.delete(address);
    const addedAt = kept.addedAt ?? (user.listed ? this.#addedAt(found) : now);
    this.store.signIn(user.name, { ...kept, ...(role === undefined ? {} : { role }), addedAt, firstSignInAt: kept.firstSignInAt ?? now, lastSignInAt: now }, guest, visitor);
  }

  /** `GET _users`: the owner and 50 people, newest first, then 50 a page. */
  list(params: URLSearchParams): { items: ListedUser[]; next: string | null; roles?: string[] } {
    const q = (params.get("q") ?? "").trim().toLowerCase();
    const role = (params.get("role") ?? "").trim();
    const cursor = params.get("cursor") ?? "";
    if ([...q].length > MAX_Q) throw invalid(`q is longer than ${MAX_Q} characters`);
    if (!isText(q)) throw invalid("q must be text");
    if (role !== "" && role !== "owner" && role !== "user" && roleText(role) === null) throw invalid(`role must be owner, user or a role of ${ROLE_SHAPE}`);
    const after = /^(\d{1,16}) (u_[0-9a-f]{16})$/.exec(Buffer.from(cursor, "base64url").toString("utf8"));
    if (cursor !== "" && after === null) throw invalid("the cursor is not valid");
    const rows = this.#rows().map((row) => ({ row, person: this.person(row), at: this.#addedAt(row) }));
    const match = ({ row, person }: (typeof rows)[number]): boolean => {
      const own = row.user.owner ? "owner" : (person.grants.role ?? "user");
      const names = [person.firstName, person.lastName].filter((n) => n !== undefined).join(" ");
      const texts = [person.nickname, person.id, person.grants.role, person.email, names];
      return (role === "" || own === role) && (q === "" || texts.some((t) => t?.toLowerCase().includes(q)));
    };
    const people = rows
      .filter((r) => !r.row.user.owner && match(r))
      .sort((a, b) => b.at - a.at || (a.person.id < b.person.id ? -1 : 1))
      .filter(({ person, at }) => after === null || at < Number(after[1]) || (at === Number(after[1]) && person.id > after[2]));
    const page = people.slice(0, PAGE);
    const last = page.at(-1);
    const next = people.length > PAGE && last !== undefined ? Buffer.from(`${last.at} ${last.person.id}`).toString("base64url") : null;
    if (after !== null) return { items: page.map(({ row }) => this.#listed(row)), next };
    const owner = rows.filter((r) => r.row.user.owner && match(r));
    const roles = [...new Set(rows.flatMap(({ person }) => person.grants.role ?? []))].sort().slice(0, MAX_ROLES);
    return { items: [...owner, ...page].map(({ row }) => this.#listed(row)), next, roles };
  }

  /** `POST _users`: all rows or none; an address that is there keeps its role unless `grants` comes with it. */
  add(body: Json): { added: number; updated: number; items: ListedUser[] } {
    const { users } = members(body, ["users"], "the body");
    if (!Array.isArray(users) || users.length < 1 || users.length > MAX_ROWS) throw invalid(`send users with 1 to ${MAX_ROWS} people`);
    // The shape of every row comes before the values of the first, as on the server.
    const sent = users.map((value, i) => {
      const { email, grants } = members(value, ["email", "grants"], `users[${i}]`);
      const address = textOf(email, `users[${i}].email`);
      if (address === null) throw invalid(`users[${i}].email is not an email address`);
      return { address: address.trim().toLowerCase(), role: grants === undefined ? undefined : sentRole(grants, `users[${i}].grants`) };
    });
    const wanted = new Map<string, string | null | undefined>();
    sent.forEach(({ address, role }, i) => {
      if (!isEmail(address)) throw invalid(`users[${i}].email is not an email address`);
      if (address === OWNER_EMAIL) throw invalid(`users[${i}].email is the page owner's own address`);
      wanted.set(address, role === undefined ? wanted.get(address) : acceptedRole(role, `users[${i}].grants`));
    });
    const invited = (address: string): Row | undefined => this.#rows().find(({ user }) => user.listed && user.email?.toLowerCase() === address);
    const added = [...wanted.keys()].filter((address) => invited(address) === undefined).length;
    if (added > 0 && this.#rows().length - 1 + added > MAX_USERS) throw refusal("STATE_USERS_FULL", STATE_TEXTS.usersFull);
    for (const [address, role] of wanted) {
      const row = invited(address);
      if (row === undefined) {
        const kept = this.store.users.get(address);
        this.store.users.set(address, { ...kept, email: address, listed: true, role: role ?? kept?.role ?? null, addedAt: kept?.addedAt ?? this.store.now() });
      } else if (role !== undefined) this.store.users.set(row.user.name, { ...row.kept, role });
    }
    this.store.save();
    return { added, updated: wanted.size - added, items: [...wanted.keys()].map((address) => this.#listed(invited(address) as Row)) };
  }

  /** `PATCH _users/{id}`: `grants` replaces the map, `blocked` waits for a first sign-in. */
  change(id: string, body: Json): ListedUser {
    const { grants, blocked } = members(body, ["grants", "blocked"], "the body");
    if (blocked !== undefined && typeof blocked !== "boolean") throw invalid("blocked in the body must be true or false");
    if (grants === undefined && blocked === undefined) throw invalid("send grants or blocked in the body");
    const role = grants === undefined ? undefined : acceptedRole(sentRole(grants, "grants"), "grants");
    const row = this.#byId(id);
    if (row.user.owner) throw invalid("the page's owner has every right here and can't be changed");
    if (blocked === true && !joined(row.kept)) throw invalid("an invited person who never signed in can't be blocked. Delete the invitation instead");
    const { blocked: was, ...kept } = row.kept;
    this.store.users.set(row.user.name, { ...kept, ...(role === undefined ? {} : { role }), ...((blocked ?? was) ? { blocked: true } : {}) });
    this.store.save();
    return this.#listed(this.#byId(id));
  }

  /** `DELETE _users/{id}`: they may come back as a stranger, under a new id. */
  remove(id: string): void {
    const { user, kept } = this.#byId(id);
    if (user.owner) throw invalid("the page's owner can't be deleted");
    if (!joined(kept) && !this.known.some((u) => u.name === user.name)) this.store.users.delete(user.name);
    else this.store.users.set(user.name, { ...(kept.email === undefined ? {} : { email: kept.email }), id: newId(), listed: false });
    this.store.save();
  }

  /** Names of everybody who signed in here, blocked too: their entries stay named. */
  signedIn(): { name: string; id: string }[] {
    return this.#rows().filter(({ kept }) => joined(kept)).map((row) => ({ name: row.user.name, id: this.person(row).id }));
  }

  #added(): User[] {
    const names = new Set(this.known.map((u) => u.name));
    return [...this.store.users]
      .filter(([name, kept]) => kept.email !== undefined && !names.has(name))
      .map(([name]) => ({ name, nickname: null, email: name, firstName: "", lastName: "", share: [], role: null, listed: false, owner: false }));
  }

  #row(user: User, kept: SignedUser = this.store.users.get(user.name) ?? {}): Row {
    return { user: { ...user, listed: kept.listed ?? user.listed, role: kept.role === undefined ? user.role : kept.role }, kept };
  }

  #rows(): Row[] {
    return [...this.known, ...this.#added()].map((u) => this.#row(u)).filter(({ user, kept }) => user.listed || joined(kept));
  }

  #byId(id: string): Row {
    const row = this.#rows().find((r) => this.person(r).id === id);
    if (row === undefined) throw refusal("STATE_NOT_FOUND", STATE_TEXTS.notFound);
    return row;
  }

  // People of users.json count as added at the start, in the order of the file from the newest.
  #addedAt({ user, kept }: Row): number {
    return kept.addedAt ?? this.#opened - this.known.findIndex((u) => u.name === user.name);
  }

  #listed(row: Row): ListedUser {
    const { user, kept } = row;
    const at = (ms: number | undefined): string | null => (ms === undefined ? null : instant(ms));
    return {
      ...this.person(row),
      status: kept.blocked === true ? "blocked" : user.owner || joined(kept) ? "active" : "invited",
      ...(user.owner ? { owner: true as const } : {}),
      addedAt: instant(this.#addedAt(row)),
      firstSignInAt: at(kept.firstSignInAt),
      lastSignInAt: at(kept.lastSignInAt),
    };
  }
}
