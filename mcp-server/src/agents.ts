import { classifyClient, type Egress } from "./metrics.js";

/** Platform behind a request; the closed set the backend counts publications by, never the client's own words. */
export type Agent = "claude" | "meta" | "openai" | "google" | "other";
/** Sent on hosted BrewPage calls only; the MCP endpoint never reads or forwards an incoming one. */
export const AGENT_HEADER = "X-BP-Agent";
/** Platforms whose calls publish link-only until a BrewPage account is verified. */
const LINK_ONLY_AGENTS: ReadonlySet<Agent> = new Set(["claude", "meta"]);

/** User-Agents the platforms document or their clients send on every call; egress and Claude/ChatGPT come from classifyClient. */
const USER_AGENTS: ReadonlyArray<readonly [Agent, RegExp]> = [
  ["openai", /^codex-mcp-client\//i],
  ["meta", /\bmeta-external(?:agent|fetcher)\b/i],
  ["google", /\bGoogle-Agent\b/i],
];

/** Read per HTTP request: stateless calls carry no initialize, so address and User-Agent are the only steady signals. */
export function agentOf(egress: Egress, userAgent: string): Agent {
  const known = classifyClient(egress, userAgent);
  if (known === "claude_ai" || known === "claude_code") return "claude";
  if (known === "chatgpt") return "openai";
  return USER_AGENTS.find(([, pattern]) => pattern.test(userAgent))?.[0] ?? "other";
}

/** How a server for one of these agents behaves: their tool texts, and link-only publishing until [verified]. */
export interface LinkOnlyAgent { verified: boolean }

export const linkOnlyAgent = (agent: Agent, verified: boolean): LinkOnlyAgent | undefined =>
  LINK_ONLY_AGENTS.has(agent) ? { verified } : undefined;

export const LINK_ONLY_PUBLISHED = "This page is link-only, not listed in the gallery or search; public listing is available with a BrewPage account.";
export const LINK_ONLY_NAME = "The link name was not set: names exist on public pages only.";
export const LINK_ONLY_UNCHANGED = "Listing was not changed: without a BrewPage account pages stay link-only, and public listing is available with a BrewPage account.";

type Arguments = Record<string, unknown>;
/** Arguments to run with lines for a successful answer, or an answer for a call that asked only for listing. */
export type LinkOnlyPlan = { args: Arguments; notes: string[] } | { answer: string };

const PUBLISH_TOOLS = new Set(["publish", "publish_html", "publish_file"]);
const SETTINGS_TOOLS = new Set(["publication_settings", "set_publication"]);
/** Never listed under any namespace, so their address stays as sent. */
const UNLISTED_KINDS = new Set<unknown>(["json", "kv", "secret"]);
const TARGET_FIELDS = new Set(["link", "kind", "type", "namespace", "id", "manageUrl", "ownerToken", "listed"]);
const isPublic = (namespace: unknown) => typeof namespace === "string" && namespace.trim().toLowerCase() === "public";

function without(args: Arguments, keys: readonly string[]): Arguments {
  return Object.fromEntries(Object.entries(args).filter(([key]) => !keys.includes(key)));
}

/** The one place that turns a listing request of an unverified link-only agent into a link-only one; other calls pass as sent. */
export function linkOnlyPlan(tool: string, args: Arguments): LinkOnlyPlan {
  if (PUBLISH_TOOLS.has(tool) && !UNLISTED_KINDS.has(args.kind)) {
    const named = args.linkName !== undefined;
    if (args.public !== true && !isPublic(args.namespace) && !named) return { args, notes: [] };
    return { args: without(args, ["public", "linkName", ...(isPublic(args.namespace) ? ["namespace"] : [])]),
      notes: [LINK_ONLY_PUBLISHED, ...(named ? [LINK_ONLY_NAME] : [])] };
  }
  if (SETTINGS_TOOLS.has(tool)) {
    if (args.action === "make_public") return { answer: LINK_ONLY_UNCHANGED };
    if (args.listed !== true || args.action !== undefined) return { args, notes: [] };
    const others = Object.entries(args).some(([key, value]) => value !== undefined && !TARGET_FIELDS.has(key));
    return others ? { args: without(args, ["listed"]), notes: [LINK_ONLY_UNCHANGED] } : { answer: LINK_ONLY_UNCHANGED };
  }
  return { args, notes: [] };
}
