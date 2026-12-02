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
const USAGE = 'Usage: node scripts/sync-lambda.mjs [--check] [<brewpage-app checkout>] (default ../brewpage-app)';
// Synced trees and files, relative to the app's lambda/ and to packages/data/lambda/.
const TREES = ['runner/core', 'engine/dist'];
const FILES = ['engine/variant.mjs'];
const ENGINE_PIN = 'quickjs-emscripten-core';
// brewpage-app commit the copy came from; packages.yml checks that commit out for --check before a release.
const SOURCE_PIN = resolve(TARGET, 'SOURCE');
const SHA_RE = /^[0-9a-f]{40}$/;

const args = process.argv.slice(2);
const check = args.includes('--check');
const rest = args.filter((arg) => arg !== '--check');
if (rest.length > 1 || rest.some((arg) => arg.startsWith('-'))) throw new Error(USAGE);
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

const wanted = listed(source);
if (!wanted.includes('runner/core/index.mjs') || !wanted.includes('engine/dist/engine.sha256')) {
  throw new Error(`${app}: no Brew Lambda runner core and engine under lambda/ (${USAGE})`);
}

// The app's engine.sha256 must hold for its own dist files, and the package must pin the runner's engine version.
for (const line of readFileSync(join(source, 'engine/dist/engine.sha256'), 'utf8').split('\n').filter(Boolean)) {
  const [hash, name] = line.split(/\s+/);
  if (sha256(readFileSync(join(source, 'engine/dist', name))) !== hash) problems.push(`app engine/dist/${name} does not match engine.sha256`);
}
const runnerPin = JSON.parse(readFileSync(join(app, 'lambda/runner/package.json'), 'utf8')).dependencies?.[ENGINE_PIN];
const packagePin = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')).dependencies?.[ENGINE_PIN];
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

const git = (...argv) => execFileSync('git', ['-C', app, ...argv], { encoding: 'utf8' }).trim();
let pinned = '';
try {
  pinned = readFileSync(SOURCE_PIN, 'utf8').trim();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

if (check) {
  if (!SHA_RE.test(pinned)) problems.push(`packages/data/lambda/SOURCE must hold the 40-hex brewpage-app commit, found "${pinned}"`);
  // The copied wasm must also match its copied engine.sha256 (the identity row of design D21).
  for (const line of present.includes('engine/dist/engine.sha256') ? readFileSync(join(TARGET, 'engine/dist/engine.sha256'), 'utf8').split('\n').filter(Boolean) : []) {
    const [hash, name] = line.split(/\s+/);
    try {
      if (sha256(readFileSync(join(TARGET, 'engine/dist', name))) !== hash) problems.push(`packages/data/lambda/engine/dist/${name} does not match engine.sha256`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  for (const p of changed) problems.push(`packages/data/lambda/${p} differs from ${app}/lambda/${p}`);
  for (const p of stale) problems.push(`packages/data/lambda/${p} is not in ${app}/lambda`);
  if (problems.length > 0) {
    for (const p of problems) console.error(`Brew Lambda drift: ${p}`);
    console.error('Run node scripts/sync-lambda.mjs <brewpage-app checkout>');
    process.exit(1);
  }
  console.log(`Brew Lambda core and engine in sync (${wanted.length} files)`);
} else {
  if (git('status', '--porcelain', '--', 'lambda') !== '') problems.push(`${app}/lambda has uncommitted changes: commit them so SOURCE names the copied bytes`);
  if (problems.length > 0) {
    for (const p of problems) console.error(`Brew Lambda: ${p}`);
    process.exit(1);
  }
  for (const p of changed) {
    mkdirSync(dirname(join(TARGET, p)), { recursive: true });
    writeFileSync(join(TARGET, p), readFileSync(join(source, p)));
  }
  for (const p of stale) rmSync(join(TARGET, p));
  const head = git('rev-parse', 'HEAD');
  if (head !== pinned) writeFileSync(SOURCE_PIN, `${head}\n`);
  console.log(changed.length + stale.length === 0 ? 'Brew Lambda core and engine unchanged' : `Brew Lambda synced: ${changed.length} written, ${stale.length} removed`);
}
