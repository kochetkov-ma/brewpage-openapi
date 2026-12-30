#!/usr/bin/env node
/// <reference types="node" />
// brewpage-data CLI: `dev [dir] [--port] [--memory] [--live <link>]` and `publish [dir] [--public]` (design D28).
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CliError, EXIT, VERSION, clean } from "./api.js";
import { createDev, type Run } from "./index.js";
import { liveSource, resolveLive } from "./live.js";
import { publish } from "./publish.js";

const USAGE = `brewpage-data ${VERSION}: Brew Lambda local SDK

  brewpage-data dev [dir] [--port 8787] [--memory] [--live <link>] [--network] [--token-file <path>]
      Checks lambda.js and state.json as publish does, serves the folder at http://localhost:8787/?bp-local=dev,
      the viewer at /_bp/dev/ (JSON under /_bp/dev/api/). State: .brewpage/dev-state.json, or memory with --memory.
      --live <link>: bp.data, bp.comments and bp.site read that published page (owner proof: BREWPAGE_OWNER_TOKEN
      or the receipts file); every write is refused. --network: fetch() reaches public https:// URLs.

  brewpage-data publish [dir] [--public] [--token-file <path>]
      One request: the page files, state.json as "state", lambda.js as "lambda". lambda.js needs a token of your
      free BrewPage profile in BREWPAGE_OWNER_TOKEN. First run creates, later runs update the same address
      (owner proof: BREWPAGE_OWNER_TOKEN or the token the first run saved in the receipts file).

Environment: BREWPAGE_OWNER_TOKEN (never printed), BREWPAGE_URL (default https://brewpage.app),
BREWPAGE_STATE_DIR (receipts: \${BREWPAGE_STATE_DIR:-\${XDG_STATE_HOME:-~/.local/state}/brewpage}/receipts.jsonl).`;

const say = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

/** Terminal lines of one run: outcome, calls, console lines, notices and the error. */
function runLines(r: Run): string[] {
  const lines = [`run ${r.handler} ${r.outcome} (${r.ticks} ticks, ${r.wallMs} ms)`];
  for (const c of r.calls) {
    lines.push(c.error ? `  ${c.op} ${c.error.code}: ${c.error.message}` : `  ${c.op} ok`);
    if (c.op === "notify.owner" && !c.error) {
      const m = c.args.message as { title?: string; text?: string; channels?: string[] | null };
      const channels = m.channels ? `; channels: ${[...new Set(m.channels)].join(", ") || "none"}` : "";
      lines.push(`  notice (captured, not sent${channels}): ${clean(m.title)}: ${clean(m.text)}`);
    }
  }
  for (const l of r.logs) lines.push(`  console.${l.level}: ${l.text}`);
  if (r.error) lines.push(`  error ${r.error.name}: ${r.error.message}`);
  return lines;
}

async function dev(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { port: { type: "string", default: "8787" }, memory: { type: "boolean", default: false }, live: { type: "string" }, network: { type: "boolean", default: false }, "token-file": { type: "string" } },
  });
  if (positionals.length > 1) throw new CliError(EXIT.USAGE, USAGE);
  const dir = resolve(positionals[0] ?? ".");
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CliError(EXIT.USAGE, "--port must be a whole number from 0 to 65535.");
  const live = values.live === undefined ? null : liveSource(await resolveLive(values.live, dir, process.env, values["token-file"]), process.env);
  const instance = await createDev({
    dir,
    stateFile: values.memory || live !== null ? null : join(dir, ".brewpage", "dev-state.json"),
    network: values.network,
    live,
    onRun: (r) => runLines(r).forEach(say),
  }).catch((e: Error) => {
    throw new CliError(EXIT.REFUSED, e.message);
  });
  const server = await instance.listen(port);
  say(`Page:   ${server.url}?bp-local=dev`);
  say(`Viewer: ${server.url}_bp/dev/`);
  say(`Server code: ${[...instance.handlers, ...instance.endpoints.map((e) => `endpoints.${e}`)].join(", ")}`);
  instance.warnings.forEach(say);
  say(live !== null ? `Live: reads ${values.live}; writes are refused. Notices are printed, never sent.` : "Nothing reaches BrewPage; notices are printed, never sent.");
  await new Promise<void>((done) => {
    const stop = (): void => {
      instance.close().then(done, done);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

async function publishCommand(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { public: { type: "boolean", default: false }, "token-file": { type: "string" } } });
  if (positionals.length > 1) throw new CliError(EXIT.USAGE, USAGE);
  await publish({ dir: positionals[0] ?? ".", public: values.public, tokenFile: values["token-file"], out: say });
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === "--version" || command === "-v") say(VERSION);
    else if (command === "dev") await dev(rest);
    else if (command === "publish") await publishCommand(rest);
    else if (command === undefined || command === "--help" || command === "-h" || command === "help") say(USAGE);
    else throw new CliError(EXIT.USAGE, `Unknown command ${clean(command)}.\n\n${USAGE}`);
    return EXIT.OK;
  } catch (e) {
    const err = e instanceof CliError ? e : e instanceof TypeError && "code" in e && String(e.code).startsWith("ERR_PARSE_ARGS") ? new CliError(EXIT.USAGE, e.message) : new CliError(EXIT.UNEXPECTED, (e as Error)?.message ?? String(e));
    process.stderr.write(`${err.message}\n`);
    return err.exitCode;
  }
}

const exitCode = await main(process.argv.slice(2));
process.exitCode = exitCode;
