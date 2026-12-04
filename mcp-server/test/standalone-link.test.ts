import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const HTTP_ENTRY = fileURLToPath(new URL("../dist/http.js", import.meta.url));
const STDIO_ENTRY = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const ACCEPT = "application/json, text/event-stream";
const DEPLOYER = "Deployer0123456789abcdefABCDEFghij";
const BEARER = { Authorization: `Bearer ${DEPLOYER}` };
const MINTED = "M1ntedToken0123456789abcdefABCDE";
const DEVICE = "dev1ce-code-0123456789abcdefghijklmnopqrstu";
const LINK = "https://account.brewpage.app/link?code=BCDF-GHJK";
const START = { deviceCode: DEVICE, userCode: "BCDF-GHJK", verificationUri: "https://account.brewpage.app/link", verificationUriComplete: LINK,
  expiresIn: 600, interval: 1 };
const PENDING_TEXT = `Give the user this sign-in link for BrewPage: ${LINK}\nOr open https://account.brewpage.app/link on another device and type the code BCDF-GHJK. ` +
  "Ask the user to check that the page shows this code, then press Allow. The link works for about 10 min. " +
  "After that, call account action=status or action=sign_in again (it waits briefly for the approval). Do not send requireAccount.";
const ANONYMOUS = "Anonymous on this self-hosted BrewPage MCP server: publishing works now;";

interface Seen { path: string; body: string; at: number; token?: string }
type Reply = { status: number; body: unknown };

/** Stub API (device-link start/poll scripted) plus a standalone HTTP entry; `polls` replies in order, the last repeats. */
async function standalone(t: TestContext, { start = { status: 201, body: START } as Reply, polls = [] as unknown[], gated = true, label }:
  { start?: Reply; polls?: unknown[]; gated?: boolean; label?: string } = {}) {
  const seen: Seen[] = [];
  let pollCount = 0;
  const api = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk)).once("end", () => {
      const path = req.url!.split("?")[0];
      seen.push({ path, body: Buffer.concat(chunks).toString(), at: Date.now(), token: req.headers["x-owner-token"] as string | undefined });
      const reply: Reply = path === "/api/device-link" ? start
        : path === "/api/device-link/poll" ? { status: 200, body: polls[Math.min(pollCount++, polls.length - 1)] }
          : { status: 200, body: { maxFileSizeBytes: 5242880 } };
      res.writeHead(reply.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  const stateDir = mkdtempSync(join(tmpdir(), "bp-link-"));
  const child = spawn(process.execPath, [HTTP_ENTRY], {
    env: { PATH: process.env.PATH, BREWPAGE_HTTP_MODE: "standalone", BREWPAGE_MCP_HOST: "127.0.0.1", BREWPAGE_MCP_PORT: "0", BREWPAGE_MCP_CATALOG: "compact",
      BREWPAGE_BACKEND_URL: `http://127.0.0.1:${(api.address() as { port: number }).port}`, BREWPAGE_MCP_STATE_DIR: stateDir,
      BREWPAGE_HTTP_AUTH_TOKEN: gated ? DEPLOYER : undefined, BREWPAGE_MCP_CLIENT_LABEL: label },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [line] = (await once(createInterface({ input: child.stdout! }), "line")) as [string];
  const url = `http://127.0.0.1:${(JSON.parse(line) as { port: number }).port}/mcp`;
  t.after(async () => {
    child.kill("SIGTERM");
    await once(child, "exit");
    api.closeAllConnections();
    api.close();
    rmSync(stateDir, { recursive: true, force: true });
  });
  const texts: string[] = [];
  const headers = gated ? BEARER : {};
  return {
    seen, texts,
    async call(name: string, args: Record<string, unknown>) {
      const res = await fetch(url, { method: "POST", headers: { Accept: ACCEPT, "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
      const body = await res.json() as { result: { isError?: boolean; content: Array<{ text: string }> } };
      texts.push(body.result.content[0].text);
      return { isError: body.result.isError ?? false, text: body.result.content[0].text };
    },
    async list() {
      const res = await fetch(url, { method: "POST", headers: { Accept: ACCEPT, "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
      return ((await res.json()) as { result: { tools: Array<{ name: string }> } }).result.tools;
    },
    stored() {
      try {
        const path = join(stateDir, "owner-token");
        return { mode: (statSync(path).mode & 0o777).toString(8), text: readFileSync(path, "utf8") };
      } catch {
        return null;
      }
    },
    /** Resolves once `ready()` holds; fails after 10 s. */
    async until(ready: () => boolean | Promise<boolean>) {
      const deadline = Date.now() + 10_000;
      while (!(await ready())) {
        assert.ok(Date.now() < deadline, "condition reached within 10 s");
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
  };
}

const polls = (f: { seen: Seen[] }) => f.seen.filter(({ path }) => path === "/api/device-link/poll");
const starts = (f: { seen: Seen[] }) => f.seen.filter(({ path }) => path === "/api/device-link");

for (const scenario of [
  { label: "approved", polls: [{ status: "pending", interval: 1 }, { status: "approved", ownerToken: MINTED, tokenId: "t1", label: "Self-hosted MCP (yc)", scope: "publish", account: "maksim@example.invalid" }],
    clientLabel: "yc", startBody: { client: "yc" }, settled: 2,
    status: "Signed in on this server as maksim@example.invalid: publications through this server now go to that BrewPage profile; a per-call ownerToken still overrides it. Do not send requireAccount.",
    file: { mode: "600", text: `${MINTED}\n` }, publishToken: MINTED },
  { label: "denied", polls: [{ status: "denied" }], clientLabel: undefined, startBody: {}, settled: 1,
    status: `The last sign-in link was denied on BrewPage. ${ANONYMOUS}`, file: null, publishToken: undefined },
  { label: "expired by the backend", polls: [{ status: "expired" }], clientLabel: undefined, startBody: {}, settled: 1,
    status: `The last sign-in link expired before it was approved. ${ANONYMOUS}`, file: null, publishToken: undefined },
]) {
  test(`sign in by link: ${scenario.label}`, { timeout: 20_000 }, async (t) => {
    // GIVEN a gated standalone server and a backend scripted to answer the polls.
    const f = await standalone(t, { polls: scenario.polls, label: scenario.clientLabel });
    // WHEN the user asks to sign in without a token and the poller runs to the end.
    const signIn = await f.call("account", { action: "sign_in" });
    await f.until(async () => !(await f.call("account", { action: "status" })).text.startsWith("Sign-in by link is pending"));
    const status = await f.call("account", { action: "status" });
    const sent = f.seen.length;
    await f.call("publish", { content: "<p>x</p>" });
    // THEN the link comes first, the outcome is stored (0600) or not, and no answer ever carries the minted token.
    assert.deepEqual({ signIn, startBody: JSON.parse(starts(f)[0].body), polls: polls(f).length, status: status.text.slice(0, scenario.status.length), file: f.stored(),
      publishToken: f.seen.slice(sent)[0].token, leaked: f.texts.filter((text) => text.includes(MINTED)) },
    { signIn: { isError: false, text: PENDING_TEXT }, startBody: scenario.startBody, polls: scenario.settled, status: scenario.status, file: scenario.file,
      publishToken: scenario.publishToken, leaked: [] }, `${scenario.label}: link, outcome and store`);
  });
}

test("a link nobody approves ends when BrewPage reports it expired, and the poller stops", { timeout: 20_000 }, async (t) => {
  // GIVEN a link that lives 1 s locally; BrewPage answers pending once, then expired.
  const f = await standalone(t, { start: { status: 201, body: { ...START, expiresIn: 1 } }, polls: [{ status: "pending", interval: 1 }, { status: "expired" }] });
  // WHEN the link is started and its lifetime passes.
  await f.call("account", { action: "sign_in" });
  await f.until(async () => !(await f.call("account", { action: "status" })).text.startsWith("Sign-in by link is pending"));
  const after = polls(f).length;
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const status = await f.call("account", { action: "status" });
  // THEN status reports the expiry, nothing is stored and no poll ran afterwards.
  assert.deepEqual({ status: status.text.slice(0, 55), file: f.stored(), polls: polls(f).length },
    { status: "The last sign-in link expired before it was approved. A", file: null, polls: after }, "expired link stops polling");
});

test("an Allow pressed at the last moment is redeemed after the local expiry", { timeout: 20_000 }, async (t) => {
  // GIVEN a 1 s link that BrewPage approves only on the second poll (the backend adds 2 min after Allow).
  const f = await standalone(t, { start: { status: 201, body: { ...START, expiresIn: 1 } },
    polls: [{ status: "pending", interval: 1 }, { status: "approved", ownerToken: MINTED, account: "late@example.invalid" }] });
  // WHEN the link is started and the poller runs past expiresIn.
  await f.call("account", { action: "sign_in" });
  await f.until(async () => !(await f.call("account", { action: "status" })).text.startsWith("Sign-in by link is pending"));
  // THEN the late approval is stored, not reported as expired.
  assert.deepEqual({ file: f.stored(), polls: polls(f).length }, { file: { mode: "600", text: `${MINTED}\n` }, polls: 2 }, "late Allow is redeemed");
});

test("sign in by link honours slow_down before the next poll", { timeout: 20_000 }, async (t) => {
  // GIVEN a backend that asks for a 2 s interval on the first poll.
  const f = await standalone(t, { polls: [{ status: "slow_down", interval: 2 }, { status: "approved", ownerToken: MINTED, account: "a" }] });
  // WHEN the link is started and approved.
  await f.call("account", { action: "sign_in" });
  await f.until(() => f.stored() !== null);
  // THEN the second poll came 2 s (rounded) after the first.
  const [first, second] = polls(f);
  assert.deepEqual({ gap: Math.round((second.at - first.at) / 1000), count: polls(f).length }, { gap: 2, count: 2 }, "slow_down interval is honoured");
});

test("a repeated sign_in while pending waits and reports the approval", { timeout: 20_000 }, async (t) => {
  // GIVEN a link the user approves on the second poll.
  const f = await standalone(t, { polls: [{ status: "pending", interval: 1 }, { status: "approved", ownerToken: MINTED, account: "a@example.invalid" }] });
  await f.call("account", { action: "sign_in" });
  // WHEN the assistant calls sign_in again before the approval arrives.
  const again = await f.call("account", { action: "sign_in" });
  // THEN that call waited and reports the signed-in account; no second link was started.
  assert.deepEqual({ again, starts: starts(f).length },
    { again: { isError: false, text: "Signed in on this server as a@example.invalid: publications through this server now go to that BrewPage profile; " +
      "a per-call ownerToken still overrides it. Do not send requireAccount." }, starts: 1 }, "pending sign_in waits for the user");
});

for (const scenario of [
  { label: "foreign-origin link", gated: true, start: { status: 201, body: { ...START, verificationUriComplete: "https://evil.example/link?code=BCDF-GHJK" } },
    text: "Failed to sign in (refused): BrewPage returned a sign-in link outside its account site; nothing was shown.", starts: 1 },
  { label: "code mismatch in the link", gated: true, start: { status: 201, body: { ...START, verificationUriComplete: "https://account.brewpage.app/link?code=ZZZZ-ZZZZ" } },
    text: "Failed to sign in (refused): BrewPage returned a sign-in link outside its account site; nothing was shown.", starts: 1 },
  { label: "old backend without device links (404)", gated: true, start: { status: 404, body: { code: "NOT_FOUND" } },
    text: "Failed to sign in (refused): BrewPage does not offer sign-in by link here yet.", starts: 1 },
  { label: "ungated server", gated: false, start: { status: 201, body: START },
    text: "Failed to sign in (refused): this server has no BREWPAGE_HTTP_AUTH_TOKEN, so a stored token would let anyone who reaches it publish as the user.", starts: 0 },
]) {
  test(`sign in by link refused: ${scenario.label}`, { timeout: 20_000 }, async (t) => {
    // GIVEN the scenario's server and start answer.
    const f = await standalone(t, { start: scenario.start, polls: [{ status: "pending" }], gated: scenario.gated });
    // WHEN the user asks to sign in by link.
    const signIn = await f.call("account", { action: "sign_in" });
    // THEN nothing is shown or polled, and the answer says why.
    assert.deepEqual({ isError: signIn.isError, text: signIn.text.split("\n")[0], starts: starts(f).length, polls: polls(f).length, file: f.stored() },
      { isError: true, text: scenario.text, starts: scenario.starts, polls: 0, file: null }, `${scenario.label} is refused`);
  });
}

test("sign_out cancels a pending link: later approvals are never stored", { timeout: 20_000 }, async (t) => {
  // GIVEN a pending link whose next poll would approve.
  const f = await standalone(t, { polls: [{ status: "approved", ownerToken: MINTED, account: "a" }] });
  await f.call("account", { action: "sign_in" });
  // WHEN the user signs out before the first poll, then checks status after the poll time passed.
  const signOut = await f.call("account", { action: "sign_out" });
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const status = await f.call("account", { action: "status" });
  // THEN no poll ran, nothing is stored and the server is anonymous.
  assert.deepEqual({ signOut: signOut.text, polls: polls(f).length, file: f.stored(), status: status.text.slice(0, ANONYMOUS.length) },
    { signOut: "Sign-in by link cancelled; no profile token is stored on this server.", polls: 0, file: null, status: ANONYMOUS }, "sign_out stops the link");
});

test("only the standalone account tool changes: hosted and stdio catalogs keep their account tool", { timeout: 20_000 }, async (t) => {
  // GIVEN standalone, hosted and stdio servers with the compact catalog.
  const self = await standalone(t);
  const hostedChild = spawn(process.execPath, [HTTP_ENTRY], {
    env: { PATH: process.env.PATH, BREWPAGE_MCP_HOST: "127.0.0.1", BREWPAGE_MCP_PORT: "0", BREWPAGE_MCP_CATALOG: "compact", BREWPAGE_TRUSTED_PROXY_CIDRS: "127.0.0.1/32" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(async () => {
    hostedChild.kill("SIGTERM");
    await once(hostedChild, "exit");
  });
  const [line] = (await once(createInterface({ input: hostedChild.stdout! }), "line")) as [string];
  const hostedRes = await fetch(`http://127.0.0.1:${(JSON.parse(line) as { port: number }).port}/mcp`, { method: "POST",
    headers: { Accept: ACCEPT, "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  const hosted = ((await hostedRes.json()) as { result: { tools: Array<{ name: string }> } }).result.tools;
  const stdio = new Client({ name: "catalog-test", version: "0.0.0" });
  t.after(() => stdio.close());
  await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [STDIO_ENTRY], env: { PATH: process.env.PATH!, BREWPAGE_MCP_CATALOG: "compact" } }));
  const local = (await stdio.listTools()).tools;
  // WHEN the catalogs are compared tool by tool.
  const standaloneTools = await self.list();
  const differing = standaloneTools.filter((tool, index) => JSON.stringify(tool) !== JSON.stringify(hosted[index])).map(({ name }) => name);
  const account = (tools: Array<{ name: string }>) => tools.find(({ name }) => name === "account");
  // THEN standalone differs only in account, and stdio's account tool equals hosted's (key order aside).
  assert.deepEqual({ names: standaloneTools.map(({ name }) => name), differing, stdioAccount: account(local) },
    { names: hosted.map(({ name }) => name), differing: ["account"], stdioAccount: account(hosted) }, "self-hosted additions stay in the account tool");
});
