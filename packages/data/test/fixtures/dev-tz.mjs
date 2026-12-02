// Run under a host TZ (dev.test.mjs): prints the host's and the dev runtime's local-time view of one instant.
import { createDev } from "../../dist/dev/index.js";

const source = `export const endpoints = { now() { const d = new Date(Date.UTC(2026, 6, 1, 0, 0)); return [d.getHours(), d.getTimezoneOffset(), d.toString(), new Date(2026, 6, 1).toISOString()]; } };`;
const host = new Date(Date.UTC(2026, 6, 1, 0, 0)).getHours();
const dev = await createDev({ source, dir: new URL("./empty-project", import.meta.url).pathname });
const answer = await dev.call("now");
await dev.close();
process.stdout.write(JSON.stringify({ host, answer }));
