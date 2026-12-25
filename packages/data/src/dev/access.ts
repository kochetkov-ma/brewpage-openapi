// Who may read and write a list (brewpage-app StateAccessPolicy): the one place for saves, reads, lists and totals of the dev server.
import type { CollectionRule, StateConfig } from "./state-config.js";

/** A signed-in fake user as the page and the code see it; an absent field was not shared. */
export interface Person {
  id: string;
  /** Null = invited, has not signed in yet. */
  nickname: string | null;
  nicknameAuto: boolean;
  grants: { role?: string };
  email?: string;
  firstName?: string;
  lastName?: string;
}

export interface Caller {
  signedIn: boolean;
  /** The owner's session, or with a person the owner signed in on the page. */
  owner: boolean;
}

const holds = (person: Person | null, roles: string[]): boolean => person?.grants.role !== undefined && roles.includes(person.grants.role);

/** False = own entries only: others' and the author's are not found, in no list and in no number. */
export function reads(state: StateConfig, rule: CollectionRule, caller: Caller | null, person: Person | null): boolean {
  if (rule.read === "everyone" || caller?.owner === true) return true;
  if (state.signIn === null) return false;
  return rule.read === "accounts" ? person !== null : holds(person, rule.read);
}

/** Server code of a refused save or delete, null = allowed. */
export function writeRefusal(state: StateConfig, rule: CollectionRule, caller: Caller, person: Person | null): "STATE_MODE_FORBIDDEN" | "STATE_ACCOUNT_REQUIRED" | "STATE_ROLE_REQUIRED" | null {
  if (rule.write === "visitors") return null;
  if (rule.write === "author") return "STATE_MODE_FORBIDDEN";
  const roles = Array.isArray(rule.write) ? rule.write : null;
  // `accounts` on a `signIn` page means a user of the page, elsewhere any signed-in visitor; roles need `signIn`.
  const known = state.signIn !== null ? person !== null : roles === null && caller.signedIn;
  if (!known) return "STATE_ACCOUNT_REQUIRED";
  // The owner passes role rules only when signed in: a bare owner session saves as the visitor beneath.
  return roles !== null && !caller.owner && !holds(person, roles) ? "STATE_ROLE_REQUIRED" : null;
}
