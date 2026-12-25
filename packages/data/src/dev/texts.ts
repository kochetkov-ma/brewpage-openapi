/// <reference types="node" />
// Texts of the dev runtime: op texts and caps from the synced core; the rest copy brewpage-app server classes (named per block).
import { readFileSync } from "node:fs";

const CORE_DIR = new URL("../../lambda/runner/core/", import.meta.url);
const core = (name: string): unknown => JSON.parse(readFileSync(new URL(name, CORE_DIR), "utf8"));
const CORE_TEXTS = core("texts.json") as { ops: { codes: string[]; texts: Record<string, string> } };
const CORE_LIMITS = core("limits.json") as { opCaps: Record<string, Record<OpCapKey, number>> };

export type OpCapKey = "fetch" | "data" | "notify" | "site";
type OpTextKey =
  | "beforeWrite" | "onSignIn" | "perRun" | "fetchRefused" | "fetchOwnHost" | "fetchNoStub" | "fetchNetwork" | "fetchTimeout" | "fetchRedirects"
  | "answerTooLarge" | "argsTooLarge" | "listName" | "key" | "option" | "notJson" | "siteOnly" | "sitePath" | "siteText" | "commentText"
  | "commentParent" | "commentThread" | "commentsFull" | "commentId" | "notifyFields" | "notifyLink" | "notifyChannels" | "accountGrant"
  | "accountRef";

/** Core `texts.json` `ops`: the one op-error table the server (LambdaOpTexts) answers too. */
export const OP_TEXTS = CORE_TEXTS.ops.texts as Record<OpTextKey, string>;
export const OP_CODES: readonly string[] = CORE_TEXTS.ops.codes;
/** Core `limits.json` `opCaps`: per-run caps by trigger (backend `app.lambda.run.*`). */
export const RUN_CAPS = CORE_LIMITS.opCaps as Record<"entry" | "comment" | "before_write" | "sign_in" | "endpoint", Record<OpCapKey, number>>;

/** brewpage-app `StateException.kt` (StateCode texts). */
export const STATE_TEXTS = {
  unavailable: "Saving is not available on this page right now.",
  crossOrigin: "Page data can be used only from the page itself.",
  invalid: "The {part} has a mistake: {what}. Nothing was changed.",
  notFound: "Not found in this list.",
  modeForbidden: "Only the page's author can change this list.",
  conflict: "This entry changed since you read it. Read it again, then save.",
  rateLimited: "Too much at once. Try again in a moment.",
  quota: "There is no room to save more on this page.",
  tooLarge: "This is too big to save in one entry. Make it shorter.",
  valueRefused: "This can't be saved in a shared list. Use text and numbers, and link to files instead of embedding them.",
  ownerRequired: "Only the page's owner can do this.",
  accountRequired: "Sign in to BrewPage to save here.",
  roleRequired: "Your role can't change this list.",
  signInRefused: "The author of this page has not given you access.",
  consentRequired: "This page needs your agreement to share what it asks for.",
  usersFull: "This user list is full (10,000 people).",
  filesOff: "This list does not take files.",
  refusedGeneric: "This page could not accept that right now. Please try again.",
} as const;

/** brewpage-app `LambdaErrors.kt`: endpoint answers and publish check refusals. */
export const LAMBDA_TEXTS = {
  failed: "The page's server code could not answer this request.",
  timeout: "The page's server code took too long to answer.",
  syntax: "lambda.js{position} has a syntax error: {message}",
  refused: "lambda.js{position} was not accepted: {message}",
  tooLarge: "lambda.js is {bytes} bytes; at most {max} bytes ({kb}) are allowed in one file.",
} as const;

/** brewpage-app `LambdaBeforeWrite.kt`: owner run-history texts. */
export const BEFORE_WRITE_TEXTS = {
  badReturn: 'beforeWrite must return nothing, { refuse: "text" } or { value: json }; the save was refused.',
  unsavable: "beforeWrite returned a value this list cannot save: ",
} as const;

/** brewpage-app `LambdaSignIn.kt` (run history) and `LambdaPublishService.kt` (publish notice). */
export const SIGN_IN_TEXTS = {
  badReturn: 'onSignIn must return nothing, { refuse: "text" } or { role: "text" } with a role of 1 to 40 characters, no control characters, not owner, user or visitor (null clears it); the sign-in was refused.',
  needsSignIn: "onSignIn is saved but does not run: this page has no sign-in. Turn it on with `signIn` in `state`.",
} as const;

/** brewpage-app `LambdaSiteOps.kt`, `LambdaFetchOps.kt`, `LambdaAccountOps.kt`: refusals outside the core table. */
export const SERVER_OP_TEXTS = {
  accountType: "type must be html, site, file, json or kv",
  cursor: "cursor must be the next value of the previous page",
  redirect: "redirect must be follow, manual or error",
  headers: "headers must be at most 64 name and value pairs",
  commentLimit: "limit must be a whole number from 1 to 50",
} as const;

/** Local-only texts (no server twin): live mode, the dev server and the CLI. */
export const DEV_TEXTS = {
  liveReadOnly: "{op} is not available in live mode: it reads the real page and never changes it.",
  noLambda: "No lambda.js in {dir}.",
  stateNotJson: "state.json is not JSON: {reason}",
  usersNotJson: "users.json is not JSON: {reason}",
  usersInvalid: "users.json has a mistake: {what}.",
  noUser: "No user {name} in users.json. Users: {names}.",
  noSignIn: "This page has no visitor sign-in: add signIn to state.json.",
} as const;

export const fill = (text: string, vars: Record<string, unknown>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
