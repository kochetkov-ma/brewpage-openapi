#!/usr/bin/env node
// Partner-only fragment openapi/partner-engagement.yaml: 3.1 structure, E-routes and refusal codes, examples vs schemas, kept out of public docs.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(new URL('../docs/package.json', import.meta.url));
const yaml = require('js-yaml');
const Ajv2020 = require('ajv/dist/2020').default;
const root = resolve(import.meta.dirname, '..');
const NAME = 'partner-engagement';
const spec = yaml.load(readFileSync(resolve(root, `openapi/${NAME}.yaml`), 'utf8'));
const publicSpec = JSON.parse(readFileSync(resolve(root, 'openapi/openapi.json'), 'utf8'));
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
const BASE = '/api/partner/publications';
const TARGET = `${BASE}/{type}/{ns}/{id}`;
const ACTOR_PATTERN = '^[a-z]{1,8}:[A-Za-z0-9._-]{1,64}$';
const KEYED = ['401:PARTNER_AUTH_FAILED', '403:PARTNER_DISABLED', '404:null', '429:PARTNER_RATE_LIMITED'];
const SCOPED = [...KEYED, '404:PUBLICATION_UNAVAILABLE'];
const LIKE = [...SCOPED, '400:PARTNER_ACTOR_REQUIRED', '409:LIKES_CLOSED', '429:LIKE_RATE_LIMITED'];
const VISITOR_READ = [...SCOPED, '400:CLIENT_IP_REQUIRED', '409:LIKES_CLOSED'];
const VISITOR_LIKE = [...VISITOR_READ, '429:LIKE_RATE_LIMITED'];

/** Route -> [E-number, success status, every refusal as `status:code` (null = no code, F16)]. */
const ROUTES = {
  [`get ${TARGET}/engagement`]: ['E1', '200', SCOPED],
  [`patch ${TARGET}/engagement`]: ['E1', '200', [...SCOPED, '400:ENGAGEMENT_INVALID']],
  [`delete ${TARGET}/engagement`]: ['E1', '200', SCOPED],
  [`post ${BASE}/counts`]: ['E2', '200', [...KEYED, '400:ENGAGEMENT_INVALID']],
  [`put ${TARGET}/like`]: ['E3', '200', LIKE],
  [`delete ${TARGET}/like`]: ['E3', '200', LIKE],
  [`get ${TARGET}/visitor-like`]: ['E10', '200', VISITOR_READ],
  [`put ${TARGET}/visitor-like`]: ['E10', '200', VISITOR_LIKE],
  [`delete ${TARGET}/visitor-like`]: ['E10', '200', VISITOR_LIKE],
  [`get ${TARGET}/comments`]: ['E4', '200', [...SCOPED, '400:COMMENT_INVALID', '503:COMMENTS_UNAVAILABLE']],
  [`delete ${TARGET}/comments/{cid}`]: ['E5', '204', [...SCOPED, '503:COMMENTS_UNAVAILABLE']],
  [`post ${TARGET}/comments`]: ['E7', '201', [...SCOPED, '400:COMMENT_INVALID', '400:ENGAGEMENT_INVALID', '400:PARTNER_ACTOR_REQUIRED', '403:COMMENTS_CLOSED',
    '409:COMMENTS_FULL', '422:COMMENT_REFUSED', '422:COMMENT_LINK_NOT_ALLOWED', '429:COMMENT_RATE_LIMITED', '503:COMMENTS_BUSY',
    '503:COMMENTS_UNAVAILABLE']],
  [`post ${BASE}/actors/merge`]: ['E8', '200', [...KEYED, '400:PARTNER_ACTOR_REQUIRED', '400:ENGAGEMENT_INVALID']],
  [`post ${BASE}/actors/purge`]: ['E8', '200', [...KEYED, '400:PARTNER_ACTOR_REQUIRED']],
  [`get ${BASE}/defaults`]: ['E9', '200', KEYED],
  [`put ${BASE}/defaults`]: ['E9', '200', [...KEYED, '400:ENGAGEMENT_INVALID']],
};

function deref(value) {
  if (!value?.$ref) return value;
  assert.ok(value.$ref.startsWith('#/'), `Only local references: ${value.$ref}`);
  return deref(value.$ref.slice(2).split('/').reduce((at, key) => {
    assert.ok(at && Object.hasOwn(at, key), `Unresolved reference: ${value.$ref}`);
    return at[key];
  }, spec));
}

function walk(value) {
  if (!value || typeof value !== 'object') return;
  if (value.$ref) deref(value);
  for (const child of Object.values(value)) walk(child);
}

const operations = Object.entries(spec.paths).flatMap(([path, item]) => Object.entries(item).filter(([method]) => methods.has(method))
  .map(([method, operation]) => ({ path, method, operation, parameters: [...(item.parameters ?? []), ...(operation.parameters ?? [])].map(deref) })));

// Same structural rules as verify-openapi.mjs (no OpenAPI meta-schema validator ships in this repo).
assert.match(spec.openapi, /^3\.1\./, 'Fragment must use OpenAPI 3.1');
walk(spec);
assert.match(spec.info.description, /Partner-only/, 'info states the fragment is partner-only');
assert.match(spec.info.description, /app\.engagement\.enabled/, 'info states it is unpublished until the switch goes on');
assert.match(spec.info.description, /partner-engagement\/spec\.md/, 'info names the brewpage-app spec as its source');
assert.match(spec.info.description, /\/go\/yasna\?p=engage/, 'E6 is a description note (F19)');
assert.deepEqual(spec.security, [{ PartnerKey: [] }], 'Every operation needs the partner key');
assert.deepEqual(spec.components.securitySchemes.PartnerKey, { type: 'apiKey', in: 'header', name: 'X-Partner-Key',
  description: spec.components.securitySchemes.PartnerKey.description }, 'Partner key is a header apiKey scheme');
const ids = operations.map(({ operation }) => operation.operationId);
assert.equal(new Set(ids).size, ids.length, 'operationIds are unique');
for (const { path, method, operation, parameters } of operations) {
  const label = `${method} ${path}`;
  assert.ok(operation.operationId, `Missing operationId: ${label}`);
  const names = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
  assert.deepEqual(parameters.filter((parameter) => parameter.in === 'path').map((parameter) => parameter.name).sort(), [...names].sort(),
    `Path parameter mismatch: ${label}`);
  for (const parameter of parameters.filter((parameter) => parameter.in === 'path')) assert.equal(parameter.required, true, `Required: ${label}`);
  // No actor in a path: paths land in access logs, only the query is dropped.
  assert.ok(names.every((name) => ['type', 'ns', 'id', 'cid'].includes(name)), `Path carries only publication keys: ${label}`);
  assert.ok(!parameters.some((parameter) => parameter.name === 'X-Partner-Actor' && parameter.in !== 'header'), `Actor is a header: ${label}`);
  for (const [status, declared] of Object.entries(operation.responses)) {
    if (!/^[45]\d\d$/.test(status)) continue;
    for (const media of Object.values(deref(declared).content ?? {})) assert.equal(media.schema?.$ref, '#/components/schemas/ErrorResponse',
      `Error body must be ErrorResponse: ${label} ${status}`);
  }
}

// Exactly the E-routes, each with its success status and exactly its refusal codes.
assert.deepEqual(operations.map(({ path, method }) => `${method} ${path}`).sort(), Object.keys(ROUTES).sort(), 'Fragment holds E1-E5, E7-E10 only');
for (const { path, method, operation, parameters } of operations) {
  const label = `${method} ${path}`;
  const [route, success, refusals] = ROUTES[label];
  assert.ok(operation.responses[success], `${route} ${label} answers ${success}`);
  const found = Object.entries(operation.responses).filter(([status]) => /^[45]\d\d$/.test(status)).flatMap(([status, declared]) =>
    Object.values(deref(declared).content['application/json'].examples).map((example) => {
      const value = deref(example).value;
      assert.equal(String(value.status), status, `${route} ${label}: example status matches ${status}`);
      return `${status}:${value.code ?? null}`;
    }));
  assert.deepEqual([...new Set(found)].sort(), [...new Set(refusals)].sort(), `${route} ${label}: refusal codes`);
  for (const status of ['429', '503']) {
    if (operation.responses[status]) assert.ok(deref(operation.responses[status]).headers?.['Retry-After'], `${route} ${label} ${status} has Retry-After`);
  }
  const headers = parameters.filter((parameter) => parameter.in === 'header').map((parameter) => parameter.name).sort();
  assert.equal(headers.includes('Idempotency-Key'), route === 'E7', `${route} ${label}: Idempotency-Key only on E7 (F1)`);
  assert.equal(headers.includes('X-Partner-User'), route === 'E5', `${route} ${label}: X-Partner-User only on E5 (F14)`);
  const actor = parameters.find((parameter) => parameter.name === 'X-Partner-Actor');
  assert.equal(actor?.required ?? null, { E3: true, E7: true, E4: false, E5: false }[route] ?? null, `${route} ${label}: actor header`);
  const clientIp = parameters.find((parameter) => parameter.name === 'X-Partner-Client-Ip');
  assert.equal(clientIp?.required ?? null, route === 'E10' ? true : null, `${route} ${label}: client IP header only on E10, required`);
  if (route === 'E10') assert.equal(deref(operation.responses[success]).content['application/json'].schema.$ref, '#/components/schemas/LikeState',
    `${label}: answers the E3 like state`);
}
const schemas = spec.components.schemas;
assert.equal(schemas.Actor.pattern, ACTOR_PATTERN, 'Actor pattern as frozen');
assert.equal(spec.components.parameters.IdempotencyKey.schema.pattern, '^[A-Za-z0-9._-]{1,64}$', 'Idempotency-Key 1..64 (F22)');
assert.equal(schemas.CommentPage.properties.viewer, undefined, 'E4 page omits viewer (F8)');
assert.deepEqual(schemas.CountsItemGone.required, ['type', 'namespace', 'id', 'state'], 'expired/unavailable = key + state (F27)');
assert.equal(schemas.CountsItemGone.additionalProperties, false, 'expired/unavailable carry nothing else (F27)');
assert.deepEqual(schemas.Engagement.required.includes('notices'), false, 'E1 notices omitted when empty (F24)');
assert.deepEqual(deref(spec.paths[`${BASE}/defaults`].get.responses['200']).content['application/json'].schema,
  { $ref: '#/components/schemas/EngagementDefaultsAnswer' }, 'E9 answers API names (F23)');
assert.deepEqual(schemas.EngagementDefaultsAnswer.properties.comments, { $ref: '#/components/schemas/CommentsMode' }, 'E9 answer has no null (F23)');

// Error DTOs are the backend's, byte for byte as exported in the public document (F7).
for (const name of ['ErrorResponse', 'PublicationResult', 'ExistingPublication', 'PublishNotice']) assert.deepEqual(
  spec.components.schemas[name], publicSpec.components.schemas[name], `${name} equals the backend export`);

// Every example validates against its schema; a wrong actor must fail (validator control).
const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
const FRAGMENT_ID = `https://brewpage.app/${NAME}.json`;
ajv.addSchema({ $id: FRAGMENT_ID, components: spec.components });
const validator = (schema) => ajv.compile({ $ref: `${FRAGMENT_ID}${schema.$ref}` });
assert.equal(validator({ $ref: '#/components/schemas/Actor' })('YA:bad'), false, 'Validator control: a bad actor fails');
let checked = 0;
for (const { path, method, operation } of operations) {
  const media = [operation.requestBody?.content?.['application/json'],
    ...Object.values(operation.responses).map((declared) => deref(declared).content?.['application/json'])].filter(Boolean);
  for (const { schema, examples } of media) {
    assert.ok(schema?.$ref && examples, `${method} ${path}: every body has a named schema and examples`);
    const validate = validator(schema);
    for (const [name, example] of Object.entries(examples)) {
      assert.ok(validate(deref(example).value), `${method} ${path} example ${name}: ${ajv.errorsText(validate.errors)}`);
      checked += 1;
    }
  }
}

// Kept out of the public document and the docs site: no sync, copy or build step names it.
assert.ok(!Object.keys(publicSpec.paths).some((path) => path.startsWith('/api/partner')), 'Public openapi.json has no partner route');
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]);
for (const file of [...files(resolve(root, 'docs/src')), ...files(resolve(root, 'docs/public')), resolve(root, 'docs/astro.config.mjs'),
  resolve(root, '.github/workflows/docs.yml'), resolve(root, '.github/workflows/release.yml'), resolve(root, 'scripts/sync-openapi.mjs'),
  resolve(root, 'scripts/verify-openapi.mjs')]) assert.ok(!readFileSync(file, 'utf8').includes(NAME), `${file} must not publish ${NAME}`);
assert.match(readFileSync(resolve(root, '.github/workflows/docs.yml'), 'utf8'), /cp openapi\/openapi\.json openapi\/page-data-host\.json docs\/public\/\n/,
  'Docs build copies only the two public documents');

console.log(`Partner engagement fragment valid: ${operations.length} operations, ${Object.keys(spec.paths).length} paths, ${checked} examples; kept out of public docs.`);
