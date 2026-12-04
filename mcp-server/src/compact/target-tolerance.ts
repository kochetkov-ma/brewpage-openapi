import type { Refusal, Target } from "./context.js";

// Ids of these kinds are unique across namespaces, so the API finds them under a wrong one; KV ids are not.
const UNIQUE_ID_KINDS = new Set(["html", "site", "file", "json"]);
// `<ns>-<label>` host token: ids never hold a dash, so only a host label matches.
const HOST_LABEL = /^[a-z0-9-]+-[a-z0-9]{10}$/;
const urlShaped = (value: string) => value.includes("://") || value.includes(".");

/** A URL or host label sent as `id`, or a URL as `namespace`, becomes `link`; runs before schema validation. */
export function linkFromTargetFields(args: unknown, contentHost: string): unknown {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return args;
  const sent = args as Record<string, unknown>;
  if (sent.link !== undefined || sent.manageUrl !== undefined) return args;
  const id = typeof sent.id === "string" ? sent.id.trim() : "";
  const namespace = typeof sent.namespace === "string" ? sent.namespace.trim() : "";
  const link = urlShaped(id) ? id : urlShaped(namespace) ? namespace : HOST_LABEL.test(id) ? `https://${id}.${contentHost}/` : undefined;
  if (!link) return args;
  const { kind: _kind, namespace: _namespace, id: _id, ...rest } = sent;
  return { ...rest, link };
}

export const MANAGE_URL_WINS = "Used manageUrl; the ownerToken sent beside it was ignored.";
export const NAMESPACE_DEFAULTED = "No namespace was sent, so public was used. If the publication is not found, send its link as `link` " +
  "or the namespace from its receipt.";
export const KV_NAMESPACE_NEEDED: Refusal = { why: "A KV store needs its namespace.",
  next: "Send its link as `link`, or namespace and id exactly as the receipt returned them. Unsure? get_guide topic=links." };

/** manageUrl wins over a token and matching target fields; kind and id without namespace get `public` for unique-id kinds. */
export function settleTarget(args: Record<string, unknown>, manageTarget: (link: string) => (Target & { key: string }) | { refusal: Refusal }) {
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
    settled.namespace = "public";
    notices.push(NAMESPACE_DEFAULTED);
  }
  return { args: settled, notices };
}
