/// <reference types="node" />
// Typed view of the synced runner core (lambda/runner/core, scripts/sync-lambda.mjs); same engine and texts as the server.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Trigger = "entry" | "comment" | "before_write" | "sign_in" | "endpoint";
export type Outcome = "ok" | "threw" | "cpu" | "wall" | "memory" | "stack" | "host_calls" | "output" | "crash";

export interface RunLimits {
  wallMs: number;
  ticks: number;
  hostCalls: number;
  pendingCalls: number;
  resultBytes: number;
  memoryBytes: number;
  stackBytes: number;
  opMaxBytes: number;
  logMaxLines: number;
  logMaxBytes: number;
  lineMaxBytes: number;
  errorMaxBytes: number;
}

export interface RunRequest {
  source: string;
  trigger: Trigger;
  entry?: string;
  event: Json;
  limits: RunLimits;
}

export interface LogLine {
  level: "log" | "info" | "warn" | "error";
  text: string;
}

export interface RunError {
  name: string;
  message: string;
  stack: string;
}

export interface Done {
  outcome: Outcome;
  result: Json;
  error: RunError | null;
  logs: LogLine[];
  usage: { wallMs: number; ticks: number; peakMemBytes: number; hostCalls: number };
}

export type CheckResult =
  | { exports: { handlers: string[]; endpoints: string[] } }
  | { syntaxError: { message: string; line: number | null; column: number | null } }
  | { error: { outcome: Outcome; name: string; message: string; stack: string; line: number | null; column: number | null } };

export type OpExecutor = (op: string, args: Record<string, Json>) => Promise<Json>;

export interface Core {
  loadEngine(variantUrl?: URL): Promise<unknown>;
  execute(engine: unknown, request: RunRequest, executeOp: OpExecutor): Promise<Done>;
  check(engine: unknown, input: { source: string }): Promise<CheckResult>;
  limitsFor(trigger: Trigger): RunLimits;
  LIMITS: { sourceMaxBytes: number; maxEndpoints: number };
  TEXTS: Record<string, unknown>;
  OPS: Record<string, string[]>;
  OUTCOMES: readonly Outcome[];
}

// The package root holds lambda/ beside dist/ (and src/ during development): both sit two levels above this file.
export const CORE_URL = new URL("../../lambda/runner/core/index.mjs", import.meta.url);

let core: Promise<Core> | null = null;
export const loadCore = (): Promise<Core> => (core ??= import(CORE_URL.href) as Promise<Core>);
