// Shared helpers for the core rows: one engine per test process, endpoint runs with a recording op executor.
import { execute, limitsFor, loadEngine } from "../index.mjs";

export const engine = await loadEngine();

export const endpoint = (body) => `export const endpoints = { async go(req, bp) { ${body} } };`;

// Runs `source` as endpoint `go` (or the given trigger); ops answer from `answers[op]` (value, or {error}).
export async function run(source, { trigger = "endpoint", event = { body: null }, limits = {}, answers = {} } = {}) {
  const ops = [];
  const executeOp = async (op, args) => {
    ops.push({ op, args });
    const answer = Object.hasOwn(answers, op) ? answers[op] : null;
    if (answer !== null && typeof answer === "object" && Object.hasOwn(answer, "error")) throw answer.error;
    return answer;
  };
  const request = { source, trigger, event, limits: { ...limitsFor(trigger), ...limits } };
  if (trigger === "endpoint") request.entry = "go";
  const done = await execute(engine, request, executeOp);
  return { done, ops };
}

// Outcome, result and the error as one "Name: message" line.
export const summary = ({ outcome, result, error }) => ({ outcome, result, error: error === null ? null : `${error.name}: ${error.message}` });
