// Fake users of a `signIn` page: users.json beside state.json, else three samples from the declared roles; never published.
import type { Json } from "./core.js";
import type { SignIn } from "./state-config.js";
import { DEV_TEXTS, fill } from "./texts.js";

/** One line of users.json: `listed` (default true) = on the author's list, with `role`; false = a stranger to the page. */
export interface FakeUser {
  name: string;
  role?: string | null;
  listed?: boolean;
}

export type User = Required<FakeUser>;

const NAME_MAX = 40;
const isObject = (v: Json): v is { [key: string]: Json } => v !== null && typeof v === "object" && !Array.isArray(v);

/** Ann and Ben are listed with the first two roles, Cleo joins alone. */
const samples = (signIn: SignIn): User[] => [
  { name: "Ann", role: signIn.roles[0] ?? null, listed: true },
  { name: "Ben", role: signIn.roles[1] ?? null, listed: true },
  { name: "Cleo", role: null, listed: false },
];

/** users.json value -> users; null = no file. Throws an Error naming the row. */
export function readUsers(value: Json | null, signIn: SignIn): User[] {
  if (value === null) return samples(signIn);
  const bad = (what: string): Error => new Error(fill(DEV_TEXTS.usersInvalid, { what }));
  if (!Array.isArray(value)) throw bad("it must be a list of users");
  const seen = new Set<string>();
  return value.map((row, i) => {
    if (!isObject(row)) throw bad(`user ${i} must be an object`);
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (name === "" || [...name].length > NAME_MAX) throw bad(`name of user ${i} must be 1 to ${NAME_MAX} characters`);
    if (seen.has(name)) throw bad(`the name ${name} is there twice`);
    seen.add(name);
    const role = row.role ?? null;
    if (role !== null && (typeof role !== "string" || !signIn.roles.includes(role))) throw bad(`role of ${name} must be one of signIn.roles or null`);
    const listed = row.listed ?? true;
    if (typeof listed !== "boolean") throw bad(`listed of ${name} must be true or false`);
    return { name, role, listed };
  });
}
