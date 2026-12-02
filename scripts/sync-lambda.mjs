#!/usr/bin/env node
// Copies the Brew Lambda runner core and engine of brewpage-app into packages/data/lambda byte-exact; --check fails on drift.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE = resolve(REPO, 'packages/data');
const TARGET = resolve(PACKAGE, 'lambda');
const USAGE = 'Usage: node scripts/sync-lambda.mjs [--check] [<brewpage-app checkout>] (default ../brewpage-app) | --check --self';
// Synced trees and files, relative to the app's lambda/ and to packages/data/lambda/.
const TREES = ['runner/core', 'engine/dist'];
const FILES = ['engine/variant.mjs'];
const ENGINE_PIN = 'quickjs-emscripten-core';
// Where the copy came from: the brewpage-app commit and the runner's engine pin (written by a sync).
const SOURCE_FILE = resolve(TARGET, 'source.json');
const SHA_RE = /^[0-9a-f]{40}$/;

const args = process.argv.slice(2);
const check = args.includes('--check');
const self = args.includes('--self');
const rest = args.filter((arg) => arg !== '--check' && arg !== '--self');
if (rest.length > 1 || rest.some((arg) => arg.startsWith('-')) || (self && (!check || rest.length > 0))) throw new Error(USAGE);
const app = resolve(rest[0] ?? resolve(REPO, '../brewpage-app'));
const source = resolve(app, 'lambda');

function walk(root, base = root) {
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries.flatMap((e) => (e.isDirectory() ? walk(join(root, e.name), base) : [relative(base, join(root, e.name))]));
}

/** Every synced path (relative to lambda/) found under `root`. */
function listed(root) {
  const paths = TREES.flatMap((tree) => walk(join(root, tree)).map((p) => join(tree, p)));
  for (const file of FILES) {
    try {
      if (statSync(join(root, file)).isFile()) paths.push(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return paths.sort();
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const problems = [];
const packagePin = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')).dependencies?.[ENGINE_PIN];

/** engine.sha256 under `dist` holds for its files; `label` names the tree in problems. */
function engineHolds(dist, label) {
  let lines;
  try {
    lines = readFileSync(join(dist, 'engine.sha256'), 'utf8').split('\n').filter(Boolean);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    problems.push(`${label}/engine.sha256 is missing`);
    return;
  }
  for (const line of lines) {
    const [hash, name] = line.split(/\s+/);
    try {
      if (sha256(readFileSync(join(dist, name))) !== hash) problems.push(`${label}/${name} does not match engine.sha256`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      problems.push(`${label}/${name} is missing`);
    }
  }
}

function report(ok) {
  if (problems.length > 0) {
    for (const p of problems) console.error(`Brew Lambda drift: ${p}`);
    console.error('Run node scripts/sync-lambda.mjs <brewpage-app checkout>');
    process.exit(1);
  }
  console.log(ok);
}

/** The copy is whole on its own: source.json well-formed, engine hashes hold, package pin = recorded runner pin. */
function selfCheck() {
  let pin = null;
  try {
    pin = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  if (pin === null || !SHA_RE.test(pin.commit ?? '') || typeof pin[ENGINE_PIN] !== 'string') {
    problems.push(`packages/data/lambda/source.json must be {"commit": "<40-hex brewpage-app commit>", "${ENGINE_PIN}": "<version>"}`);
  } else if (pin[ENGINE_PIN] !== packagePin) {
    problems.push(`packages/data pins ${ENGINE_PIN} ${packagePin}, the synced runner pins ${pin[ENGINE_PIN]}`);
  }
  engineHolds(join(TARGET, 'engine/dist'), 'packages/data/lambda/engine/dist');
  return pin;
}

if (self) {
  const pin = selfCheck();
  report(`Brew Lambda copy consistent (${listed(TARGET).length} files, brewpage-app ${pin?.commit})`);
  process.exit(0);
}

const wanted = listed(source);
if (!wanted.includes('runner/core/index.mjs') || !wanted.includes('engine/dist/engine.sha256')) {
  throw new Error(`${app}: no Brew Lambda runner core and engine under lambda/ (${USAGE})`);
}

// The app's engine.sha256 must hold for its own dist files, and the package must pin the runner's engine version.
engineHolds(join(source, 'engine/dist'), `app engine/dist`);
const runnerPin = JSON.parse(readFileSync(join(app, 'lambda/runner/package.json'), 'utf8')).dependencies?.[ENGINE_PIN];
if (runnerPin !== packagePin) problems.push(`packages/data pins ${ENGINE_PIN} ${packagePin}, the runner pins ${runnerPin}`);

const present = listed(TARGET);
const stale = present.filter((p) => !wanted.includes(p));
const changed = wanted.filter((p) => {
  try {
    return !readFileSync(join(TARGET, p)).equals(readFileSync(join(source, p)));
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
});

if (check) {
  selfCheck();
  for (const p of changed) problems.push(`packages/data/lambda/${p} differs from ${app}/lambda/${p}`);
  for (const p of stale) problems.push(`packages/data/lambda/${p} is not in ${app}/lambda`);
  report(`Brew Lambda core and engine in sync (${wanted.length} files)`);
} else {
  const git = (...argv) => execFileSync('git', ['-C', app, ...argv], { encoding: 'utf8' }).trim();
  if (git('status', '--porcelain', '--', 'lambda') !== '') problems.push(`${app}/lambda has uncommitted changes: commit them so source.json names the copied bytes`);
  if (problems.length > 0) {
    for (const p of problems) console.error(`Brew Lambda: ${p}`);
    process.exit(1);
  }
  for (const p of changed) {
    mkdirSync(dirname(join(TARGET, p)), { recursive: true });
    writeFileSync(join(TARGET, p), readFileSync(join(source, p)));
  }
  for (const p of stale) rmSync(join(TARGET, p));
  writeFileSync(SOURCE_FILE, `${JSON.stringify({ commit: git('rev-parse', 'HEAD'), [ENGINE_PIN]: runnerPin }, null, 2)}\n`);
  console.log(changed.length + stale.length === 0 ? 'Brew Lambda core and engine unchanged' : `Brew Lambda synced: ${changed.length} written, ${stale.length} removed`);
}
