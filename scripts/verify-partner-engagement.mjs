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
const VOTE_PUT = ['403:VOTE_REFUSED', '409:VOTES_CLOSED'];
const V1 = '/api/partner/v1';
const CAMPAIGN = `${V1}/campaigns/{slug}`;
const CAMPAIGN_KEYED = [...KEYED, '404:CAMPAIGN_UNAVAILABLE'];
const LEDGER = [...KEYED, '400:ENGAGEMENT_INVALID'];
const LEDGER_CAMPAIGN = [...LEDGER, '404:CAMPAIGN_UNAVAILABLE'];
const LEDGER_ROUTES = ['V4', 'V5', 'V6', 'V7', 'V8'];

/** Route -> [E-number, success status, every refusal as `status:code` (null = no code, F16)]. */
const ROUTES = {
  [`get ${TARGET}/engagement`]: ['E1', '200', SCOPED],
  [`patch ${TARGET}/engagement`]: ['E1', '200', [...SCOPED, '400:ENGAGEMENT_INVALID', '404:CAMPAIGN_UNAVAILABLE']],
  [`delete ${TARGET}/engagement`]: ['E1', '200', SCOPED],
  [`post ${BASE}/counts`]: ['E2', '200', [...KEYED, '400:ENGAGEMENT_INVALID', '400:CLIENT_IP_REQUIRED']],
  [`put ${TARGET}/like`]: ['E3', '200', [...LIKE, ...VOTE_PUT]],
  [`delete ${TARGET}/like`]: ['E3', '200', [...LIKE, '405:VOTE_FINAL']],
  [`get ${TARGET}/visitor-like`]: ['E10', '200', VISITOR_READ],
  [`put ${TARGET}/visitor-like`]: ['E10', '200', [...VISITOR_LIKE, ...VOTE_PUT]],
  [`delete ${TARGET}/visitor-like`]: ['E10', '200', [...VISITOR_LIKE, '405:VOTE_FINAL']],
  [`get ${TARGET}/comments`]: ['E4', '200', [...SCOPED, '400:COMMENT_INVALID', '503:COMMENTS_UNAVAILABLE']],
  [`delete ${TARGET}/comments/{cid}`]: ['E5', '204', [...SCOPED, '503:COMMENTS_UNAVAILABLE']],
  [`post ${TARGET}/comments`]: ['E7', '201', [...SCOPED, '400:COMMENT_INVALID', '400:ENGAGEMENT_INVALID', '400:PARTNER_ACTOR_REQUIRED', '403:COMMENTS_CLOSED',
    '409:COMMENTS_FULL', '422:COMMENT_REFUSED', '422:COMMENT_LINK_NOT_ALLOWED', '429:COMMENT_RATE_LIMITED', '503:COMMENTS_BUSY',
    '503:COMMENTS_UNAVAILABLE']],
  [`post ${BASE}/actors/merge`]: ['E8', '200', [...KEYED, '400:PARTNER_ACTOR_REQUIRED', '400:ENGAGEMENT_INVALID']],
  [`post ${BASE}/actors/purge`]: ['E8', '200', [...KEYED, '400:PARTNER_ACTOR_REQUIRED']],
  [`get ${BASE}/defaults`]: ['E9', '200', KEYED],
  [`put ${BASE}/defaults`]: ['E9', '200', [...KEYED, '400:ENGAGEMENT_INVALID']],
  [`get ${V1}/campaigns`]: ['V1', '200', KEYED],
  [`get ${CAMPAIGN}`]: ['V1', '200', CAMPAIGN_KEYED],
  [`put ${CAMPAIGN}`]: ['V1', '200', [...KEYED, '400:ENGAGEMENT_INVALID']],
  [`put ${V1}/publications/{type}/{ns}/{id}/vote`]: ['V2', '200', [...SCOPED, '400:CLIENT_IP_REQUIRED', '400:PARTNER_ACTOR_REQUIRED',
    '400:ENGAGEMENT_INVALID', '409:LIKES_CLOSED', '429:LIKE_RATE_LIMITED', ...VOTE_PUT]],
  [`delete ${V1}/publications/{type}/{ns}/{id}/vote`]: ['V2', '405', [...KEYED, '405:VOTE_FINAL']],
  [`get ${V1}/votes`]: ['V4', '200', LEDGER_CAMPAIGN],
  [`get ${V1}/votes/summary`]: ['V4', '200', LEDGER_CAMPAIGN],
  [`post ${V1}/votes/void`]: ['V5', '200', [...LEDGER, '409:IDEMPOTENCY_KEY_REUSED']],
  [`post ${V1}/votes/restore`]: ['V5', '200', [...LEDGER, '409:IDEMPOTENCY_KEY_REUSED']],
  [`get ${V1}/votes/flags`]: ['V6', '200', LEDGER_CAMPAIGN],
  [`get ${CAMPAIGN}/bans`]: ['V7', '200', CAMPAIGN_KEYED],
  [`put ${CAMPAIGN}/bans/{key}`]: ['V7', '200', LEDGER_CAMPAIGN],
  [`delete ${CAMPAIGN}/bans/{key}`]: ['V7', '204', CAMPAIGN_KEYED],
  [`put ${CAMPAIGN}/disqualifications/{type}/{ns}/{id}`]: ['V8', '200', [...LEDGER_CAMPAIGN, '404:PUBLICATION_UNAVAILABLE']],
  [`delete ${CAMPAIGN}/disqualifications/{type}/{ns}/{id}`]: ['V8', '200', [...CAMPAIGN_KEYED, '404:PUBLICATION_UNAVAILABLE']],
};
/** Success schema: E3/E10 PUT alias V2 and keep `{liked, likes}` while votes are off. */
const SUCCESS_SCHEMA = {
  [`put ${TARGET}/like`]: 'LikeVoteResult', [`put ${TARGET}/visitor-like`]: 'LikeVoteResult', [`get ${TARGET}/visitor-like`]: 'VisitorLikeState',
  [`delete ${TARGET}/like`]: 'LikeState', [`delete ${TARGET}/visitor-like`]: 'LikeState', [`put ${V1}/publications/{type}/{ns}/{id}/vote`]: 'VoteResult',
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
assert.equal(spec.info.version, 'bp1-2026-12-06', 'Fixture version bumped for the vote API v1');
assert.match(spec.info.description, /vote-ledger\/spec\.md/, 'info names the vote-ledger spec as the v1 source');
assert.match(spec.info.description, /app\.engagement\.votes\.enabled/, 'info states v1 votes sit behind their switch');
assert.equal(readFileSync(resolve(root, `openapi/${NAME}.yaml`), 'utf8').split('keeps the campaign vote; the vote outside the campaign is voided merged_duplicate').length, 3,
  'E1 enroll clash keeps the campaign vote (description and field)');
assert.ok(!/one like per visitor network/.test(readFileSync(resolve(root, `openapi/${NAME}.yaml`), 'utf8')), 'Visitor wording is per window, a vote is final');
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
  assert.ok(names.every((name) => ['type', 'ns', 'id', 'cid', 'slug', 'key'].includes(name)), `Path carries only publication, campaign or vote keys: ${label}`);
  assert.ok(!parameters.some((parameter) => parameter.name === 'X-Partner-Actor' && parameter.in !== 'header'), `Actor is a header: ${label}`);
  for (const [status, declared] of Object.entries(operation.responses)) {
    if (!/^[45]\d\d$/.test(status)) continue;
    for (const media of Object.values(deref(declared).content ?? {})) assert.equal(media.schema?.$ref, '#/components/schemas/ErrorResponse',
      `Error body must be ErrorResponse: ${label} ${status}`);
  }
}

// Exactly the E-routes, each with its success status and exactly its refusal codes.
assert.deepEqual(operations.map(({ path, method }) => `${method} ${path}`).sort(), Object.keys(ROUTES).sort(), 'Fragment holds E1-E5, E7-E10, V1-V8 only');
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
  const idempotency = parameters.find((parameter) => parameter.name === 'Idempotency-Key');
  assert.equal(idempotency?.required ?? null, { E7: false, V5: true }[route] ?? null, `${route} ${label}: Idempotency-Key optional on E7 (F1), required on V5`);
  assert.equal(headers.includes('X-Partner-User'), route === 'E5', `${route} ${label}: X-Partner-User only on E5 (F14)`);
  const actor = parameters.find((parameter) => parameter.name === 'X-Partner-Actor');
  assert.equal(actor?.required ?? null, { E3: true, E7: true, E4: false, E5: false }[route] ?? null, `${route} ${label}: actor header`);
  const clientIp = parameters.find((parameter) => parameter.name === 'X-Partner-Client-Ip');
  const optionalIp = route === 'E2' || label === `put ${V1}/publications/{type}/{ns}/{id}/vote`;
  assert.equal(clientIp?.required ?? null, route === 'E10' ? true : optionalIp ? false : null, `${route} ${label}: client IP required on E10, optional on E2 and V2 PUT`);
  if (SUCCESS_SCHEMA[label]) assert.equal(deref(operation.responses[success]).content['application/json'].schema.$ref,
    `#/components/schemas/${SUCCESS_SCHEMA[label]}`, `${label}: answers ${SUCCESS_SCHEMA[label]}`);
  if (operation.responses['429']) assert.equal(operation.responses['429'].$ref === '#/components/responses/LedgerRateLimited', LEDGER_ROUTES.includes(route),
    `${route} ${label}: ledger bucket only on V4-V8`);
  assert.equal(operation.tags[0], route.startsWith('V') ? 'partner-votes' : 'partner-engagement', `${route} ${label}: tag`);
}
const schemas = spec.components.schemas;
// v1 answers: open enums (x-extensible-enum, never enum), camelCase keys, no network/abuse internals.
const OPEN = ['Campaign', 'VoteResult', 'VisitorVoteState', 'VoteRow', 'SummaryRow', 'OpResult', 'Flag', 'Ban', 'Window', 'ActorKind'];
// Inline nodes only: referenced v1 schemas are listed themselves; PublicationRef.type stays the closed publication type set.
const nested = (value) => (value && typeof value === 'object' ? [value, ...Object.values(value).flatMap(nested)] : []);
for (const name of OPEN) for (const node of nested(schemas[name])) assert.equal(node.enum, undefined, `${name}: answer enums are open (x-extensible-enum)`);
for (const [name, field] of [['VoteResult', 'outcome'], ['VoteRow', 'source'], ['VoteRow', 'voidReason'], ['Flag', 'signal'], ['Ban', 'keyKind'],
  ['Campaign', 'status']]) assert.ok(Array.isArray(schemas[name].properties[field]['x-extensible-enum']), `${name}.${field} lists its open values`);
for (const node of nested(schemas)) for (const key of Object.keys(node.properties ?? {})) {
  assert.match(key, /^[a-z][A-Za-z0-9]*$/, `camelCase property: ${key}`);
  assert.doesNotMatch(key, /^(ip|ipAddress|prefix|asn|ua|userAgent|uaFamily|threshold|score|turnstile)/i, `No internal field exposed: ${key}`);
}
assert.deepEqual(schemas.VoteRow.properties.net.required, ['orgClass', 'country'], 'Only net{orgClass, country} is shared (N)');
assert.equal(schemas.VoteKey.pattern, '^[0-9a-f]{64}$', 'Returned keys are HMAC-SHA256 hex (K)');
assert.deepEqual(schemas.VoteRequest.properties.proof.enum, ['session', 'turnstile', 'pow', 'none'], 'V2 proof values (pow added after freeze)');
for (const [name, min, max] of [['OpReason', 1, 200], ['OpOperator', 1, 64], ['OpNote', undefined, 500]]) assert.deepEqual(
  [schemas[name].minLength, schemas[name].maxLength], [min, max], `${name} length as the server checks`);
assert.deepEqual([schemas.BanRequest.properties.reason, schemas.DisqualifyRequest.properties.reason], Array(2).fill({ $ref: '#/components/schemas/OpReason' }),
  'Ban and disqualify reasons are free one-line text');
assert.equal(schemas.VoidRequest.properties.reason.$ref, '#/components/schemas/VoidReason', 'Void reason stays the enum');
assert.deepEqual([schemas.VoidRequest.properties.selector.oneOf[0].properties.eventIds.maxItems, schemas.RestoreRequest.properties.eventIds.maxItems],
  [500, 500], 'eventIds 1-500');
assert.equal(schemas.CampaignSlug.pattern, '^[a-z0-9-]{3,32}$', 'Campaign slug as frozen');
assert.equal(schemas.Actor.pattern, ACTOR_PATTERN, 'Actor pattern as frozen');
assert.equal(spec.components.parameters.IdempotencyKey.schema.pattern, '^[A-Za-z0-9._-]{1,64}$', 'Idempotency-Key 1..64 (F22)');
assert.equal(schemas.CommentPage.properties.viewer, undefined, 'E4 page omits viewer (F8)');
assert.deepEqual(schemas.CountsItemGone.required, ['type', 'namespace', 'id', 'state'], 'expired/unavailable = key + state (F27)');
assert.equal(schemas.CountsItemGone.additionalProperties, false, 'expired/unavailable carry nothing else (F27)');
assert.deepEqual(schemas.Engagement.required.includes('notices'), false, 'E1 notices omitted when empty (F24)');
// liveUntil: accepted as date-time or null, answered by every E1 200; notice and refusal texts as the server writes them.
assert.ok(schemas.Engagement.required.includes('liveUntil'), 'E1 answers always carry liveUntil');
assert.ok(!schemas.EngagementPatch.required, 'E1 PATCH takes any one field alone');
for (const name of ['Engagement', 'EngagementPatch']) assert.deepEqual(
  [schemas[name].properties.liveUntil?.type, schemas[name].properties.liveUntil?.format], [['string', 'null'], 'date-time'], `${name}.liveUntil is a date-time or null`);
const patchExamples = (status) => Object.values(spec.paths[`${TARGET}/engagement`].patch.responses[status].content['application/json'].examples)
  .map((example) => deref(example).value);
assert.deepEqual(patchExamples('200').flatMap((value) => value.notices ?? []), [
  { code: 'keep-clamped', message: 'keepUntil was lowered to the longest keep allowed.' },
  { code: 'live-until-lowered', message: 'liveUntil was lowered to 31 days from now.' },
  { code: 'live-not-available', message: 'Live rooms are not available to this partner now; liveUntil was stored, but no room will open.' },
], 'E1 PATCH notices as the server writes them');
assert.deepEqual(patchExamples('400').map((value) => value.message), ['Likes and the badge exist only on html pages and sites.',
  'liveUntil must be an ISO 8601 date-time or null.', 'Live rooms exist only on html pages and sites.',
  'Send at least one of badge, likes, comments, keepUntil, liveUntil.'], 'E1 PATCH 400 texts as the server writes them');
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
assert.equal(validator({ $ref: '#/components/schemas/OpOperator' })('a\nb'), false, 'Validator control: a two-line operator fails');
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
