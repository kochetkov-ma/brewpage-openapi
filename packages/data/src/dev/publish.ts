/// <reference types="node" />
// `brewpage-data publish`: one request with the members (L7), `state` and `lambda`; first run creates, later runs PUT the same address.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { baseUrl, clean, CliError, EXIT, ownerToken, readReceipts, receiptsPath, refused, saveReceipt, send } from "./api.js";
import { createProject } from "./project.js";
import { contentTypeOf, readMembers } from "./store.js";

export interface PublishOptions {
  dir?: string;
  public?: boolean;
  tokenFile?: string;
  env?: NodeJS.ProcessEnv;
  /** One output line for the terminal. */
  out?: (line: string) => void;
}

/** Where the folder was published: `.brewpage/publish.json` (no secret in it). */
export interface Published {
  type: "html" | "site";
  namespace: string;
  id: string;
  link: string;
  lambda: boolean;
}

export const publishedPath = (dir: string): string => join(dir, ".brewpage", "publish.json");

export function readPublished(dir: string): Published | null {
  try {
    return JSON.parse(readFileSync(publishedPath(dir), "utf8")) as Published;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function readOptional(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const isText = (bytes: Buffer): boolean => {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return !bytes.includes(0);
  } catch {
    return false;
  }
};

/** The request publish sends (no network): method, path, headers and body; exported for request-shape tests. */
export function publishRequest(input: {
  members: Map<string, Buffer>;
  state: string | null;
  lambda: string | null;
  removeLambda: boolean;
  previous: Published | null;
  public: boolean;
  token: string | null;
}): { method: "POST" | "PUT"; path: string; headers: Record<string, string>; body: string | FormData; type: "html" | "site" } {
  const { members, previous } = input;
  const type: "html" | "site" = previous?.type ?? ([...members.keys()].every((p) => p === "index.html") ? "html" : "site");
  const route = type === "html" ? "/api/html" : "/api/sites";
  const path = previous === null ? `${route}${input.public ? "?ns=public" : ""}` : `${route}/${encodeURIComponent(previous.namespace)}/${encodeURIComponent(previous.id)}`;
  const headers: Record<string, string> = input.token === null ? {} : { "X-Owner-Token": input.token };
  const state = input.state === null ? undefined : (JSON.parse(input.state) as unknown);
  const lambda = input.lambda ?? (input.removeLambda ? null : undefined);
  const extra = { ...(state === undefined ? {} : { state }), ...(lambda === undefined ? {} : { lambda }) };
  const method = previous === null ? "POST" : "PUT";
  if (type === "html") {
    const content = members.get("index.html")?.toString("utf8") ?? "";
    return { method, path, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ content, ...extra }), type };
  }
  if ([...members.values()].every(isText)) {
    const files = [...members].map(([p, b]) => ({ path: p, content: b.toString("utf8") }));
    return { method, path, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ files, ...extra }), type };
  }
  // Binary members: multipart `files` parts named by path with matching `paths`, then the `state` text and `lambda` file parts.
  const form = new FormData();
  for (const [p, b] of members) {
    form.append("files", new Blob([new Uint8Array(b)], { type: contentTypeOf(p) }), p);
    form.append("paths", p);
  }
  if (input.state !== null) form.append("state", input.state);
  // A file part keeps the code byte-exact: FormData turns every line break of a text field into CRLF.
  if (input.lambda !== null) form.append("lambda", new Blob([input.lambda], { type: "text/javascript" }), "lambda.js");
  return { method, path, headers, body: form, type };
}

/** Publishes the folder; returns the link. A refusal is a CliError carrying the API's own text. */
export async function publish(options: PublishOptions = {}): Promise<{ link: string; created: boolean }> {
  const dir = resolve(options.dir ?? ".");
  const env = options.env ?? process.env;
  const out = options.out ?? ((line: string) => process.stdout.write(`${line}\n`));
  const base = baseUrl(env.BREWPAGE_URL);
  let { members } = readMembers(dir);
  if (!members.has("index.html")) throw new CliError(EXIT.USAGE, `No index.html in ${dir}.`);
  const lambda = readOptional(join(dir, "lambda.js"));
  const state = readOptional(join(dir, "state.json"));
  // The same checks as `dev` and the server's publish: lambda.js on the engine, state.json by the settings rules.
  if (lambda !== null || state !== null) {
    const project = await createProject({ dir, source: lambda ?? "export function onEntry() {}", users: [] }).catch((e: Error) => {
      throw new CliError(EXIT.REFUSED, e.message);
    });
    // Fake users of a `signIn` page stay here.
    members = readMembers(dir, project.state.signIn !== null).members;
    project.close();
  }
  const given = await ownerToken(env, options.tokenFile);
  if (lambda !== null && given === null) {
    throw new CliError(EXIT.USAGE, "Server code needs your free BrewPage profile: set BREWPAGE_OWNER_TOKEN to a token of the profile that publishes this page. Nothing was sent.");
  }
  const previous = readPublished(dir);
  // A later run proves ownership with the token the first run saved, as `dev --live` does.
  const saved = given === null && previous !== null
    ? (await readReceipts(receiptsPath(env))).filter((r) => r.namespace === previous.namespace && r.id === previous.id && r.ownerToken).at(-1)?.ownerToken ?? null
    : null;
  const token = given ?? saved;
  if (previous !== null && token === null) {
    throw new CliError(EXIT.USAGE, `Updating ${clean(previous.link)} needs its owner proof: set BREWPAGE_OWNER_TOKEN, or keep the receipt of the first publish in ${receiptsPath(env)}. Nothing was sent.`);
  }
  const request = publishRequest({ members, state, lambda, removeLambda: lambda === null && previous?.lambda === true, previous, public: options.public === true, token });
  const res = await send(`${base}${request.path}`, { method: request.method, headers: request.headers, body: request.body });
  if (!res.ok) throw await refused(res);
  type Answer = { link: string; namespace: string; id: string; manageUrl?: string; managementLink?: string; ownerToken?: string; expiresAt?: string; notices?: { code: string; message: string }[] };
  const answer = (await res.json()) as Answer;
  const notices = [...(answer.notices ?? [])];
  // A form part cannot be null: a binary site drops its code with the code-only JSON update (server SiteJsonBody lambdaOnly).
  if (lambda === null && previous?.lambda === true && request.body instanceof FormData) {
    const cleared = await send(`${base}${request.path}`, { method: "PUT", headers: { ...request.headers, "Content-Type": "application/json" }, body: JSON.stringify({ lambda: null }) });
    if (!cleared.ok) throw await refused(cleared);
    notices.push(...(((await cleared.json()) as Answer).notices ?? []));
  }
  for (const n of notices) out(`notice ${clean(n.code)}: ${clean(n.message)}`);
  mkdirSync(join(dir, ".brewpage"), { recursive: true });
  const published: Published = { type: request.type, namespace: answer.namespace ?? previous?.namespace, id: answer.id ?? previous?.id, link: answer.link, lambda: lambda !== null };
  writeFileSync(publishedPath(dir), `${JSON.stringify(published, null, 2)}\n`);
  if (answer.manageUrl !== undefined || (previous === null && answer.ownerToken !== undefined)) {
    const path = receiptsPath(env);
    await saveReceipt(path, {
      link: answer.link,
      ...(answer.manageUrl ? { manageUrl: answer.manageUrl } : answer.managementLink ? { managementLink: answer.managementLink } : {}),
      ...(answer.ownerToken ? { ownerToken: answer.ownerToken } : {}),
      ...(answer.expiresAt ? { expiresAt: answer.expiresAt } : {}),
      namespace: published.namespace,
      id: published.id,
    });
    out(`Management link and owner token saved to ${path} (private: never share them).`);
  }
  out(`${previous === null ? "Published" : "Updated"}: ${clean(answer.link)}`);
  out("Run history: the manage page, or MCP read_publication view lambda.");
  return { link: answer.link, created: previous === null };
}
