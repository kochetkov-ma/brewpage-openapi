import type { Refusal, Target } from "./context.js";

// Ids of these kinds are unique across namespaces, so the API finds them under a wrong one; KV ids are not.
const UNIQUE_ID_KINDS = new Set(["html", "site", "file", "json"]);
// Kinds whose content read and update go to a 5-segment item route the API looks up by id.
const ITEM_ROUTE_KINDS = new Set(["html", "file", "json"]);
// `<ns>-<label>` host token: ids never hold a dash, so only a host label matches.
const HOST_LABEL = /^[a-z0-9-]+-[a-z0-9]{10}$/;
const urlShaped = (value: string) => value.includes("://") || value.includes(".");

/** A URL or host label sent as `id`, or a URL as `namespace`, becomes `link`; kind secret stays; runs before schema validation. */
export function linkFromTargetFields(args: unknown, contentHost: string): unknown {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return args;
  const sent = args as Record<string, unknown>;
  if (sent.link !== undefined || sent.manageUrl !== undefined) return args;
  const id = typeof sent.id === "string" ? sent.id.trim() : "";
  const namespace = typeof sent.namespace === "string" ? sent.namespace.trim() : "";
  const link = urlShaped(id) ? id : urlShaped(namespace) ? namespace : HOST_LABEL.test(id) ? `https://${id}.${contentHost}/` : undefined;
  if (!link) return args;
  const { kind, namespace: _namespace, id: _id, ...rest } = sent;
  return { ...rest, ...(kind === "secret" ? { kind } : {}), link };
}

export const MANAGE_URL_WINS = "Used manageUrl; the ownerToken sent beside it was ignored.";
export const NAMESPACE_DEFAULTED = "No namespace was sent, so public was used. If the publication is not found, send its link as `link` " +
  "or the namespace from its receipt.";
export const KV_NAMESPACE_NEEDED: Refusal = { why: "A KV store needs its namespace.",
  next: "Send its link as `link`, or namespace and id exactly as the receipt returned them. Unsure? get_guide topic=links.", code: "kv_namespace_needed" };
export const NAMESPACE_NEEDED: Refusal = { why: "No namespace was sent, and this operation needs it.",
  next: "Send the whole link as `link`, or the namespace from the receipt. get_guide topic=links", code: "namespace_needed" };

/** Whether a missing namespace may default to public: only routes the API looks up by id alone. */
export function publicDefaultAllowed(tool: string, args: Record<string, unknown>, authority: "unsigned" | "account"): boolean {
  const kind = String(args.kind);
  if (tool === "read_publication") {
    // Content reads take the reader item route in both modes; stats go to the bridge when signed in.
    const view = args.view ?? "content";
    return view === "content" ? ITEM_ROUTE_KINDS.has(kind) : view === "stats" && authority === "unsigned";
  }
  if (authority !== "unsigned") return false;
  if (tool === "update_publication") return ITEM_ROUTE_KINDS.has(kind);
  return tool === "delete_publication";
}

type Settled = { args: Record<string, unknown>; notices: string[] } | { refusal: Refusal };

/** manageUrl wins over a token and matching target fields; kind and id without namespace get `public` where [allowed], else a refusal. */
export function settleTarget(args: Record<string, unknown>, manageTarget: (link: string) => (Target & { key: string }) | { refusal: Refusal },
  allowed: (args: Record<string, unknown>) => boolean): Settled {
  const settled = { ...args };
  const notices: string[] = [];
  if (typeof settled.manageUrl === "string" && settled.link === undefined) {
    const managed = manageTarget(settled.manageUrl);
    if (!("refusal" in managed)) {
      if (settled.ownerToken !== undefined) {
        delete settled.ownerToken;
        notices.push(MANAGE_URL_WINS);
      }
      for (const field of ["kind", "namespace", "id"] as const) if (settled[field] === managed[field]) delete settled[field];
    }
    return { args: settled, notices };
  }
  if (settled.link === undefined && settled.namespace === undefined && typeof settled.id === "string"
    && typeof settled.kind === "string" && UNIQUE_ID_KINDS.has(settled.kind)) {
    if (!allowed(settled)) return { refusal: NAMESPACE_NEEDED };
    settled.namespace = "public";
    notices.push(NAMESPACE_DEFAULTED);
  }
  return { args: settled, notices };
}

/** `html`, `body` or `markdown` sent for `content` of a page; two contents, a non-text one or another kind stay as sent and are refused. */
export function contentAliases(args: Record<string, unknown>): { args: Record<string, unknown>; notices: string[] } {
  const sent = ["html", "body", "markdown"].filter((name) => args[name] !== undefined);
  const [name] = sent;
  if (sent.length !== 1 || typeof args[name] !== "string" || args.content !== undefined || (args.kind ?? "html") !== "html") return { args, notices: [] };
  const { [name]: content, ...rest } = args;
  const format = name === "body" || rest.format !== undefined ? undefined : name;
  return { args: { ...rest, content, ...(format ? { format } : {}) },
    notices: [`\`${name}\` was read as \`content\`${format ? ` with format ${format}` : ""}. The field is \`content\`.`] };
}

/** `ttl` belongs to secrets; elsewhere it is read as `ttlDays`, a number or text such as 7d. */
export function ttlAlias(read: ReturnType<typeof contentAliases>): ReturnType<typeof contentAliases> {
  const { ttl, ...rest } = read.args;
  if (ttl === undefined || rest.kind === "secret" || rest.ttlDays !== undefined) return read;
  return { args: { ...rest, ttlDays: ttl }, notices: [...read.notices, "`ttl` was read as `ttlDays`. The field is `ttlDays`; `ttl` is for secrets."] };
}
