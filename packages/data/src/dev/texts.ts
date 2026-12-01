// Op error texts of the dev runtime; the state texts copy brewpage-app StateException.kt, the rest are 02-api wording.
export const STATE_TEXTS = {
  unavailable: "Saving is not available on this page right now.",
  invalid: "The {part} has a mistake: {what}. Nothing was changed.",
  modeForbidden: "Only the page's author can change this list.",
  accountRequired: "Sign in to BrewPage to save here.",
  quota: "There is no room to save more on this page.",
  tooLarge: "This is too big to save in one entry. Make it shorter.",
  valueRefused: "This can't be saved in a shared list. Use text and numbers, and link to files instead of embedding them.",
  refusedGeneric: "This page could not accept that right now. Please try again.",
} as const;

export const OP_TEXTS = {
  beforeWrite: "{op} is not available in beforeWrite: it may only read with bp.data.get, bp.data.list and bp.data.count. Do it in onEntry, which runs after the save.",
  perRun: "{op}: at most {max} per run of {handler}.",
  fetchRefused: "fetch refused: {url} is not a public https:// address. Only public https:// URLs work.",
  fetchOwnHost: "fetch refused: {url} is this page's own address; use a relative path such as ./data.json for your own site.",
  fetchNoStub: "fetch: {url} has no stub answer in createDev({ fetch }); add one, or pass network: true to call the real address.",
  fetchNetwork: "fetch failed: {url} could not be reached ({reason}).",
  fetchTimeout: "fetch timed out: {url} did not answer within 5 s.",
  fetchRedirects: "fetch stopped: more than 3 redirects from {url}.",
  answerTooLarge: "The answer is larger than {bytes} bytes.",
  argsTooLarge: "The call's arguments are larger than {bytes} bytes.",
  listName: "list name {list} is not allowed: use a-z first, then a-z, 0-9, _ or -, at most 32 characters.",
  key: "entry name {key} is not allowed: use A-Z, a-z, 0-9, _, . and -, not starting with _ and not . or .., up to 128 characters.",
  option: "{call}: {what}.",
  notJson: "{call}: the value must be plain JSON.",
  siteOnly: "bp.site.write works only on sites; this page is one HTML page.",
  sitePath: "bp.site.write: {path} is not allowed; write only .json, .txt or .csv files, never lambda.js or under _bp/.",
  siteText: "bp.site.write: text must be a string of at most 1 MiB.",
  commentText: "Write 1-2000 characters.",
  commentParent: "Reply to a comment of this page.",
  commentThread: "Reply to the first comment of a thread.",
  commentsFull: "This page already has 500 comments; remove some before adding more.",
  commentId: "Comment {id} is not a comment of this page.",
  notifyFields: "bp.notify.owner needs {title, text}: title 1-80 and text 1-500 characters.",
  notifyLink: "bp.notify.owner: link must be an address on this page's own host.",
  notifyChannels: "bp.notify.owner: channels are not available yet.",
  accountGrant: "bp.account needs the owner setting \"account read\" for this page: turn it on in the manage panel or with publication_settings lambda.accountRead.",
  accountRef: "bp.account: ref must be {type, namespace, id} from bp.account.list() of your own profile.",
} as const;

export const fill = (text: string, vars: Record<string, unknown>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
