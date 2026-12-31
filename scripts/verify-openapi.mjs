#!/usr/bin/env node
// No flag: both committed documents and their copies. --spec <public.json> / --host-spec <page-data-host.json>: one export file each.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { contractYaml } from './openapi-yaml.mjs';

const require = createRequire(new URL('../docs/package.json', import.meta.url));
const yaml = require('js-yaml');
const root = resolve(import.meta.dirname, '..');
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
const HOST_BASE = '/_bp/state/v1';
const LAMBDA_BASE = '/_bp/lambda/v1';

function flag(name) {
  const at = process.argv.indexOf(name);
  if (at < 0) return undefined;
  assert.ok(process.argv[at + 1], `${name} needs a file`);
  return resolve(process.argv[at + 1]);
}

function dereference(spec, ref) {
  assert.ok(ref.startsWith('#/'), `Only local schema references are permitted: ${ref}`);
  return ref.slice(2).split('/').reduce((value, key) => {
    const decoded = key.replaceAll('~1', '/').replaceAll('~0', '~');
    assert.ok(value && Object.hasOwn(value, decoded), `Unresolved reference: ${ref}`);
    return value[decoded];
  }, spec);
}

function walk(spec, value) {
  if (!value || typeof value !== 'object') return;
  if (value.$ref) dereference(spec, value.$ref);
  for (const child of Object.values(value)) walk(spec, child);
}

/** `{path, method, ...operation}` of every operation in the document. */
function operations(spec) {
  return Object.entries(spec.paths).flatMap(([path, item]) => Object.entries(item)
    .filter(([method]) => methods.has(method)).map(([method, operation]) => ({ path, method, ...operation })));
}

/** Rules both documents share: 3.1, local references, unique IDs, path parameters, security schemes, error bodies. */
function structure(spec, label) {
  assert.match(spec.openapi, /^3\.1\./, `${label} must use OpenAPI 3.1`);
  walk(spec, spec);
  const tagNames = (spec.tags ?? []).map((tag) => tag.name);
  assert.equal(new Set(tagNames).size, tagNames.length, `${label}: top-level tag names are unique`);
  const operationIds = new Set();
  for (const [path, item] of Object.entries(spec.paths)) {
    assert.ok(!/^\/api\/admin(?:\/|$)/.test(path), `Administrative path in ${label}: ${path}`);
    assert.ok(!path.includes('*'), `Wildcard route must have a named parameter: ${path}`);
    const names = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
    for (const [method, operation] of Object.entries(item)) {
      if (!methods.has(method)) continue;
      assert.ok(operation.operationId, `Missing operationId: ${method} ${path}`);
      assert.ok(!operationIds.has(operation.operationId), `Duplicate operationId: ${operation.operationId}`);
      operationIds.add(operation.operationId);
      const parameters = [...(item.parameters ?? []), ...(operation.parameters ?? [])]
        .map((parameter) => parameter.$ref ? dereference(spec, parameter.$ref) : parameter);
      const declared = parameters.filter((parameter) => parameter.in === 'path');
      assert.deepEqual(declared.map((parameter) => parameter.name).sort(), [...names].sort(),
        `Path parameter mismatch: ${method} ${path}`);
      for (const parameter of declared) assert.equal(parameter.required, true,
        `Path parameter must be required: ${method} ${path} ${parameter.name}`);
      for (const security of operation.security ?? spec.security ?? []) {
        for (const name of Object.keys(security)) assert.ok(spec.components?.securitySchemes?.[name],
          `Missing security scheme: ${name}`);
      }
      for (const [status, declaredResponse] of Object.entries(operation.responses)) {
        if (!/^4\d\d$|^5\d\d$/.test(status)) continue;
        const response = declaredResponse.$ref ? dereference(spec, declaredResponse.$ref) : declaredResponse;
        for (const media of Object.values(response.content ?? {})) assert.equal(
          media.schema?.$ref, '#/components/schemas/ErrorResponse',
          `Declared error body must use the actual error DTO: ${method} ${path} ${status}`);
      }
    }
  }
  return operationIds.size;
}

function taggedIds(spec, tag) {
  return operations(spec).filter((operation) => operation.tags?.includes(tag)).map((operation) => operation.operationId).sort();
}

function publicContract(spec) {
  const schemas = spec.components.schemas;
  for (const name of ['filename', 'showTopBar']) assert.ok(
    schemas.HtmlUploadRequest.properties[name].type.includes('null'),
    `Optional HTML creation ${name} accepts null`);
  const hostingMetadata = ['access', 'deliveryMode', 'deliveryModeMatched', 'effectiveDeliveryMode',
    'hostingVersion', 'managementLink', 'modeLocked', 'requestedDeliveryMode', 'routingCohort'];
  for (const name of hostingMetadata) {
    assert.ok(!schemas.HtmlUpdateResponse.required.includes(name),
      `OLD HTML updates may omit hosting metadata: ${name}`);
    assert.ok(schemas.HtmlUploadResponse.required.includes(name),
      `NEW HTML creation requires hosting metadata: ${name}`);
  }
  assert.deepEqual(schemas.HostingUpdateRequest.required, ['deliveryMode'],
    'Hosting changes require only delivery mode; expectedVersion is optional and a stale one is reported, not rejected');
  assert.equal(schemas.HostingUpdateRequest.properties.expectedVersion.type, 'integer',
    'Hosting expectedVersion must be an integer');
  assert.equal(schemas.HostingUpdateRequest.properties.expectedVersion.minimum, 1,
    'Hosting expectedVersion starts at one');
  assert.deepEqual(schemas.HostingProjection.properties.hostingVersion.type, ['integer', 'null'],
    'Hosting version is nullable for legacy publications');
  assert.ok(schemas.HostingProjection.required.includes('hostingVersion'),
    'Serialized hosting version is required even when null');
  for (const name of ['deliveryModeReason', 'deliveryNotice']) {
    assert.equal(schemas.HostingProjection.properties[name]?.type, 'string', `Hosting projection exposes optional ${name}`);
    assert.ok(!schemas.HostingProjection.required.includes(name), `Hosting ${name} is omitted when nothing applies`);
  }
  const hostingPatch = spec.paths['/api/{type}/{ns}/{id}/hosting'].patch;
  assert.deepEqual(Object.keys(hostingPatch.responses).sort(), ['200', '400', '403', '404', '429', '503'],
    'Hosting PATCH reports mismatches in 200, never as a version conflict');
  assert.ok(hostingPatch.parameters.find((parameter) => parameter.name === 'type').schema.enum.includes('sites'),
    'Hosting PATCH routes sites to the tolerant mode-locked answer');
  for (const suffix of ['source', 'settings']) assert.deepEqual(
    spec.paths[`/api/html/{ns}/{id}/${suffix}`].get.security, [{ OwnerToken: [] }, { ManageKey: [] }],
    `HTML ${suffix} access requires owner authority: owner token or management key`);
  assert.deepEqual(spec.components.securitySchemes.ManageKey, { type: 'apiKey', description: spec.components.securitySchemes.ManageKey.description,
    name: 'X-Manage-Key', in: 'header' }, 'Management key is a header apiKey scheme');
  for (const [extension, operationId] of [['jpg', 'previewJpeg'], ['png', 'preview']]) {
    const preview = spec.paths[`/preview/{ns}/{id}.${extension}`]?.get;
    assert.ok(preview, `Preview .${extension} image route is published`);
    assert.equal(preview.operationId, operationId, `Preview .${extension} keeps operation ID ${operationId}`);
    assert.deepEqual(preview.tags, ['preview'], `Preview .${extension} uses the shared preview tag`);
    assert.ok(preview.responses['200'].content['image/jpeg'], `Preview .${extension} declares JPEG card bytes`);
    for (const status of ['302', '304', '429']) assert.equal(preview.responses[status].content, undefined,
      `Preview .${extension} ${status} has no response body`);
  }
  const gallery = spec.paths['/api/gallery'].get;
  const galleryType = gallery.parameters.find((parameter) => parameter.name === 'type');
  assert.deepEqual({ in: galleryType?.in, required: galleryType?.required, type: galleryType?.schema.type,
    count: galleryType?.schema.enum.length, families: galleryType?.schema.enum.slice(0, 14) },
  { in: 'query', required: false, type: 'string', count: 38, families: ['html', 'markdown', 'image', 'pdf', 'office',
    'video', 'audio', 'archive', 'font', 'table', 'log', '3d', 'site', 'file'] },
  'Gallery takes an optional type query of 38 card keywords');
  assert.equal(gallery.responses['400']?.content['application/json'].schema.$ref, '#/components/schemas/ErrorResponse',
    'Gallery answers an unknown type with a 400 ErrorResponse');
  const limits = spec.paths['/api/limits']?.get;
  assert.equal(limits?.operationId, 'getLimits', 'Upload limits are published as GET /api/limits');
  assert.equal(limits.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/LimitsResponse',
    'Limits answer with the LimitsResponse DTO');
  assert.deepEqual(Object.keys(schemas.LimitsResponse.properties).sort(), ['convert', 'customDomains', 'files', 'html', 'json', 'kv',
    'largeWithoutAccount', 'linkNames', 'newPublications', 'ownerMaxTtlDays', 'profileMaxTtlDays', 'reach', 'requestMaxBytes', 'sites'],
    'Limits expose the request size, per-type limits, new publications, profile TTL cap, optional owner reach and TTL cap, optional custom domains, link names, conversion');
  convertContract(spec);
  linkNameContract(spec);
  assert.deepEqual(taggedIds(spec, 'Custom Domains'), ['addDomain', 'attachDomain', 'checkDomain', 'checkPublicationDomain', 'detachDomain',
    'getDomain', 'getPublicationDomain', 'listDomains', 'removeDomain', 'removePublicationDomain', 'setPublicationDomain'],
    'Custom Domains publishes its eleven operations');
  assert.deepEqual(schemas.DomainItem.properties.status.enum, ['pending_dns', 'verifying', 'active', 'lost'],
    'A custom domain moves through pending_dns, verifying, active and lost');
  assert.equal(schemas.DomainItem.properties.records.items.$ref, '#/components/schemas/DomainRecord',
    'A custom domain answer lists its DNS records');
  for (const [path, schema] of [['/api/html', 'HtmlUploadResponse'], ['/api/sites', 'SiteUploadResponse']]) {
    assert.equal(spec.paths[path].post.parameters.find((parameter) => parameter.name === 'domain')?.in, 'query',
      `POST ${path} takes the optional domain parameter`);
    assert.ok(!schemas[schema].required.includes('customDomain'), `${schema} omits customDomain when no domain was set`);
  }
  assert.deepEqual(Object.keys(schemas.SiteLimitsResponse.properties).sort(), ['allowedExtensions', 'defaultTtlDays',
    'maxArchiveExpansionBytes', 'maxFileBytes', 'maxFiles', 'maxNameBytes', 'maxPathBytes', 'maxPathChars', 'maxTotalBytes',
    'maxTtlDays', 'skippedFileNames', 'skippedRootFolders'], 'Site limits expose exactly the user-facing fields');
  for (const [path, method] of [['/api/sites', 'post'], ['/api/sites/{ns}/{id}', 'put']]) {
    const statuses = Object.keys(spec.paths[path][method].responses);
    for (const status of ['400', '413', '422']) assert.ok(statuses.includes(status), `Site ${method} declares ${status}`);
    assert.ok(!statuses.includes('415'), `Site ${method} answers 422, not 415, when no servable file is left`);
    assert.equal(spec.paths[path][method].requestBody.content['multipart/form-data'].schema.properties.state?.type, 'string',
      `Site ${method} takes the optional page data settings as the JSON text field state`);
    assert.equal(spec.paths[path][method].requestBody.content['multipart/form-data'].schema.properties.lambda?.type, 'string',
      `Site ${method} takes the optional server code as the text field lambda`);
  }
  const pageDataOperations = operations(spec).filter((operation) => operation.tags?.includes('Page data'));
  assert.deepEqual(pageDataOperations.map((operation) => operation.operationId).sort(), ['addPageDataUsers', 'changePageDataSettings',
    'changePageDataUser', 'deletePageDataEntry', 'deletePageDataFile', 'deletePageDataRange', 'deletePageDataUser', 'downloadPageDataFile',
    'listPageDataEntries', 'listPageDataFiles', 'listPageDataUsers', 'readPageDataSettings', 'readPageDataTotals', 'writePageDataEntry'],
    'Page data publishes its fourteen owner operations');
  for (const operation of pageDataOperations) {
    assert.match(operation.path, /^\/api\/\{ns\}\/\{id\}\/state(?:\/|$)/, `${operation.operationId} is an untyped owner route under the publication`);
    assert.deepEqual(operation.security, [{ OwnerToken: [] }, { ManageKey: [] }],
      `${operation.operationId} requires owner authority: owner token or management key`);
  }
  const pageDataTag = spec.tags.find((tag) => tag.name === 'Page data').description;
  assert.ok(pageDataTag.includes(HOST_BASE) && pageDataTag.includes(HOST_DOCUMENT_URL),
    'Page data tag names the visitor host API and the address of its own document');
  assert.deepEqual(Object.keys(spec.paths).filter((path) => /\/_bp\/|^\/api\/hosts\/.*\/state/.test(path)), [],
    'Visitor host API and host state routes stay out of the contract paths');
  const notifications = operations(spec).filter((operation) => operation.tags?.includes('Notifications'));
  assert.deepEqual(notifications.map((operation) => operation.operationId).sort(), NOTIFICATION_OPERATIONS,
    'Notifications publishes its eight profile operations');
  for (const operation of notifications) {
    assert.match(operation.path, /^\/api\/profile\/notifications(?:\/|$)/, `${operation.operationId} is a profile notifications route`);
    assert.deepEqual(operation.security, [{ OwnerToken: [] }], `${operation.operationId} requires the owner token`);
  }
  assert.ok(spec.tags.some((tag) => tag.name === 'Notifications'), 'Notifications is a described top-level tag');
  newsNoticeContract(spec);
  secretsTagsContract(spec);
  commentModeContract(spec);
  lambdaContract(spec);
  assert.deepEqual([taggedIds(spec, 'Templates'), spec.paths['/api/templates']?.get?.security], [['templates'], [{}]],
    'Templates publishes the anonymous template catalogue');
  assert.deepEqual(Object.keys(spec.paths).filter((path) => path.startsWith('/api/stats/')), [],
    'Hidden home totals poll stays out of the contract paths');
  assert.deepEqual(Object.keys(spec.paths).filter((path) => path.includes('account')), [],
    'Account session routes stay out of the contract paths');
  for (const name of ['HtmlUploadRequest', 'HtmlUpdateRequest']) {
    assert.deepEqual(schemas[name].properties.state?.type, ['object', 'null'], `${name} takes the optional page data settings object`);
    assert.ok(!(schemas[name].required ?? []).includes('state'), `${name} never requires state`);
  }
  assert.deepEqual([schemas.StateListResponse.required, schemas.StateDeleteResponse.required, schemas.StateWriteResponse.required],
    [['items', 'next'], ['deleted'], ['createdAt', 'id', 'key', 'updatedAt', 'version']],
    'Page data answers: an entry page with next, a delete count, a write receipt with its version');
  visitorSignInContract(spec);
  assert.deepEqual([schemas.StateSettings.properties.accountOffer?.type, schemas.StateSettingsRequest.properties.accountOffer?.type,
    schemas.StateConfigResponse.properties.pageDataHint?.enum, schemas.PublicationListItemResponse.properties.pageDataHint?.enum],
    ['boolean', ['boolean', 'null'], ['form', 'local', 'game', 'relay'], ['form', 'local', 'game', 'relay']],
    'The sign-in offer can be turned off, and a page without Page data names its hint');
  assert.deepEqual(schemas.StateEntry.required, ['createdAt', 'id', 'key', 'sizeBytes', 'updatedAt', 'value', 'version', 'visitor'],
    'A page data entry carries key, id, visitor, version, size, times and value');
  for (const [suffix, operationId, answer] of [['badge', 'setBadge', 'BadgeResponse'], ['private', 'makePrivate', 'PublicationRotateResponse'],
    ['public', 'makePublic', 'PublicationRotateResponse']]) {
    const action = spec.paths[`/api/{type}/{ns}/{id}/${suffix}`]?.post;
    assert.equal(action?.operationId, operationId, `Owner action /${suffix} is published as ${operationId}`);
    assert.deepEqual(action.security, [{ OwnerToken: [] }, { ManageKey: [] }], `${operationId} requires owner authority: owner token or management key`);
    assert.equal(action.responses['200'].content['application/json'].schema.$ref, `#/components/schemas/${answer}`, `${operationId} answers with ${answer}`);
    assert.ok(action.responses['409'], `${operationId} declares its 409 refusal`);
  }
  assert.equal(spec.paths['/api/{type}/{ns}/{id}/public'].post.summary, 'Make a private publication public: new public link, ' +
    'the private one leads there for 30 days. Give the user the new link and manageUrl', 'makePublic: the private link leads to the public one for 30 days');
  assert.deepEqual(schemas.BadgeResponse.required, ['hidden', 'limit', 'used'], 'A badge answer carries the state and the profile counts');
  assert.equal(schemas.BadgeRequest.properties.hidden.type, 'boolean', 'A badge request takes the optional boolean hidden');
  assert.deepEqual(spec.paths['/api/json'].post.requestBody.content['application/json'].schema, {},
    'JSON creation admits arbitrary JSON values');
}

/** Markdown conversion: one anonymous operation for a document or an address, `as` on both short links, `convert` in the limits. */
function convertContract(spec) {
  const schemas = spec.components.schemas;
  const convert = spec.paths['/api/convert']?.post;
  assert.deepEqual([convert?.operationId, convert?.security, Object.keys(convert?.requestBody.content ?? {}).sort(), Object.keys(convert?.responses ?? {}).sort()],
    ['convert', [{}], ['application/json', 'multipart/form-data'], ['200', '400', '413', '415', '422', '429', '502', '503']],
    'POST /api/convert takes a document or an address without an account and declares its answers');
  assert.deepEqual([Object.keys(schemas.ConvertResponse.properties).sort(), schemas.ConvertAddressRequest.required],
    [['format', 'markdown', 'notIncluded'], ['url']], 'A conversion answers its text, the kind of document and what was left out');
  for (const [status, codes] of [['400', ['INPUT_INVALID', 'ADDRESS_REFUSED']], ['413', ['TOO_LARGE']], ['415', ['FORMAT_UNSUPPORTED']],
    ['422', ['EMPTY', 'PROTECTED', 'DAMAGED', 'TOO_COMPLEX', 'SITE_BLOCKS']], ['502', ['SITE_FAILED']], ['503', ['BUSY', 'UNAVAILABLE']]]) {
    for (const code of codes) assert.ok(convert.responses[status].description.includes(`CONVERT_${code}`), `convert ${status} names CONVERT_${code}`);
  }
  for (const path of ['/{ns}/{id}', '/{ns}/{id}/{sub}']) assert.deepEqual(
    spec.paths[path]?.get.parameters.find((parameter) => parameter.name === 'as')?.schema.enum, ['markdown'], `GET ${path} takes as=markdown`);
  assert.deepEqual(Object.keys(dereference(spec, schemas.LimitsResponse.properties.convert.$ref).properties).sort(),
    ['enabled', 'extensions', 'maxFileBytes', 'urls'], 'Limits tell what conversion takes now');
  assert.deepEqual([schemas.NotificationSettingsResponse.properties.telegramState?.enum, Object.keys(schemas.LambdaRunNoticeView?.properties ?? {}).sort()],
    [['ready', 'not_linked', 'bot_not_started', 'unavailable'], ['channel', 'reason', 'state']],
    'Notification settings tell whether Telegram messages can arrive; a run lists its messages by channel');
}

/** Visitor sign-in: list rules by word or roles, `signIn` with what the page asks for, people with nickname and grants, four user-list routes. */
function visitorSignInContract(spec) {
  const schemas = spec.components.schemas;
  const rule = (schema, name) => schemas[schema].properties[name]?.oneOf?.map((member) => member.enum ?? (member.type === 'array' ? [member.items.type] : member.type));
  const writers = [['visitors', 'author', 'accounts'], ['string']];
  assert.deepEqual([rule('StateListSettingsRequest', 'write'), rule('StateListSettings', 'write'), rule('StateListSettingsRequest', 'read'), rule('StateListSettings', 'read')],
    [[...writers, 'null'], writers, [['everyone', 'accounts'], ['string'], 'null'], [['accounts'], ['string']]],
    'write and read of a list take their words or an array of role names; the answer leaves read out for everyone');
  assert.deepEqual([schemas.StateSettingsRequest.properties.signIn?.oneOf?.map((member) => member.$ref ?? member.type), (schemas.StateSettings.required ?? []).includes('signIn'),
    Object.keys(schemas.StateSignInRequest.properties).sort(), Object.keys(schemas.StateSignInSettings.properties).sort(), schemas.StateSignInSettings.required, schemas.StateSignInRequest.properties.who.enum],
    [['#/components/schemas/StateSignInRequest', 'boolean', 'null'], false, ['ask', 'newRole', 'users', 'who'], ['ask', 'newRole', 'who'], ['who'], ['anyone', 'list']],
    'signIn is an object, a boolean or null in the request and optional in the answer; it asks, never lists roles; who is anyone or list');
  assert.deepEqual(Object.fromEntries(Object.entries(schemas.StateSignInAsk?.properties ?? {}).map(([name, value]) => [name, value.enum])),
    { email: ['optional', 'required'], name: ['optional'] }, 'A page asks for an email, optional or required, and for a name, only optional');
  const list = '/api/{ns}/{id}/state/_users';
  const person = `${list}/{userId}`;
  const routes = [['get', list, 'listPageDataUsers', ['200', '400', '403', '404', '429', '503']], ['post', list, 'addPageDataUsers', ['200', '400', '403', '404', '409', '413', '429', '503']],
    ['patch', person, 'changePageDataUser', ['200', '400', '403', '404', '409', '413', '429', '503']], ['delete', person, 'deletePageDataUser', ['204', '400', '403', '404', '429', '503']]];
  for (const [method, path, id, statuses] of routes) {
    const route = spec.paths[path]?.[method];
    assert.deepEqual([route?.operationId, Object.keys(route?.responses ?? {}).sort()], [id, statuses], `${method} ${path} declares its answers`);
    assert.ok(route.responses['403'].description.includes('STATE_PROFILE_REQUIRED'), `${id} 403 names STATE_PROFILE_REQUIRED`);
  }
  assert.ok(spec.paths[list].post.responses['409'].description.includes('STATE_USERS_FULL'), 'addPageDataUsers 409 names STATE_USERS_FULL');
  assert.ok(spec.paths['/api/{ns}/{id}/state'].patch.responses['409'].description.includes('STATE_USERS_EXIST'), 'changePageDataSettings 409 names STATE_USERS_EXIST');
  assert.deepEqual(spec.paths[list].get.parameters.filter((parameter) => parameter.in === 'query').map((parameter) => [parameter.name, parameter.required ?? false]).sort(),
    [['cursor', false], ['q', false], ['role', false]], 'listPageDataUsers takes the optional q, role and cursor');
  const always = ['addedAt', 'firstSignInAt', 'grants', 'id', 'lastSignInAt', 'nickname', 'nicknameAuto', 'status'];
  assert.deepEqual([Object.keys(schemas.StateUser.properties).sort(), schemas.StateUser.required, schemas.StateUser.properties.status.enum],
    [[...always, 'email', 'firstName', 'lastName', 'owner'].sort(), always, ['invited', 'active', 'blocked']],
    'A person of a page has id, nickname, grants, status and times; email, first and last name only when shared or invited, owner only on the owner');
  assert.deepEqual([Object.keys(schemas.StateUserListResponse.properties).sort(), schemas.StateUserListResponse.required],
    [['items', 'next', 'pages', 'roles'], ['items', 'next', 'pages']], 'The list names the pages that share it, its next page and, on the first page, the roles in use');
  assert.deepEqual(['StateNewUserRequest', 'StateUserChangeRequest', 'StateGrantsRequest', 'Grants'].map((name) => Object.keys(schemas[name]?.properties ?? {}).sort()),
    [['email', 'grants'], ['blocked', 'grants'], ['role'], ['role']], 'People are added by email with grants and changed by grants or blocked; a role lives only in grants');
  assert.deepEqual([schemas.StateEntry.properties.user?.type, schemas.StateEntry.required.includes('user')], [['string', 'null'], false],
    'An entry names the person who saved it, null for nobody, absent on a page without visitor sign-in');
  for (const name of ['signInPages', 'signInAccountsToday', 'totalSignInAccounts']) {
    const field = schemas.StatsResponse.properties[name];
    assert.deepEqual([field?.type, (schemas.StatsResponse.required ?? []).includes(name), field?.description?.endsWith('absent while visitor sign-in is off')],
      [['integer', 'null'], false, true], `Platform stats carry ${name}, absent while visitor sign-in is off`);
  }
}

/** Link names: create parameter, owner route with its coded refusals, optional answer fields; the availability check stays hidden. */
function linkNameContract(spec) {
  const schemas = spec.components.schemas;
  const nullableName = ['string', 'null'];
  assert.deepEqual([dereference(spec, schemas.LimitsResponse.properties.linkNames.$ref).properties, schemas.LimitsResponse.required.includes('linkNames')],
    [{ enabled: { type: 'boolean' } }, true], 'Limits always carry linkNames {enabled}');
  for (const path of ['/api/html', '/api/sites', '/api/files']) {
    const parameter = spec.paths[path].post.parameters.find((candidate) => candidate.name === 'linkName');
    assert.deepEqual([parameter?.in, parameter?.required ?? false, parameter?.schema], ['query', false, { type: 'string' }],
      `POST ${path} takes the optional linkName query parameter`);
    assert.match(parameter.description, /^Optional\. Readable name for the public link .*link-name-needs-account.*POST \/api\/\{type\}\/public\/\{id\}\/link-name\.$/,
      `POST ${path} linkName names the profile requirement, the create notices and the owner route`);
  }
  const route = spec.paths['/api/{type}/{ns}/{id}/link-name']?.post;
  assert.equal(route?.operationId, 'setLinkName', 'Link names are set, changed and removed by setLinkName');
  assert.deepEqual(route.security, [{ OwnerToken: [] }, { ManageKey: [] }], 'setLinkName requires owner authority: owner token or management key');
  assert.deepEqual(route.parameters.find((parameter) => parameter.name === 'type').schema.enum, ['html', 'files', 'sites'],
    'Only pages, sites and files take a link name');
  assert.deepEqual(Object.keys(route.responses).sort(), ['200', '400', '403', '404', '409', '429', '503'], 'setLinkName declares its answers');
  for (const [status, codes] of [['400', ['LINK_NAME_INVALID']], ['403', ['LINK_NAME_NEEDS_ACCOUNT']], ['404', ['FEATURE_DISABLED']],
    ['409', ['LINK_NAME_UNAVAILABLE', 'LINK_NAME_PUBLIC_ONLY', 'LINK_NAME_LIMIT']], ['429', ['LINK_NAME_LIMITED', 'LINK_NAME_PAUSED', 'Retry-After']]]) {
    for (const code of codes) assert.ok(route.responses[status].description.includes(code), `setLinkName ${status} names ${code}`);
  }
  assert.deepEqual([route.requestBody.content['application/json'].schema.$ref, schemas.LinkNameRequest.properties.linkName.type],
    ['#/components/schemas/LinkNameRequest', nullableName], 'setLinkName takes {"linkName": string|null}; null or empty removes the name');
  assert.equal(route.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/LinkNameResponse', 'setLinkName answers with LinkNameResponse');
  const answer = schemas.LinkNameResponse.properties;
  assert.deepEqual([answer.link?.type, answer.linkName?.type, answer.previousLinkName?.type, answer.notices?.items?.$ref],
    ['string', nullableName, nullableName, '#/components/schemas/PublishNotice'], 'A link-name answer carries the hosting fields, linkName, previousLinkName and notices');
  for (const name of ['HostingProjection', 'HostingReadResponse', 'HtmlUploadResponse', 'SiteUploadResponse', 'FileUploadResponse',
    'PublicationRotateResponse', 'PublicationListItemResponse']) {
    assert.deepEqual(schemas[name].properties.linkName?.type, nullableName, `${name} carries the optional linkName, string or null`);
    assert.ok(!(schemas[name].required ?? []).includes('linkName'), `${name} omits linkName while link names are off`);
  }
  assert.deepEqual([schemas.HostingReadResponse.properties.linkNamesLeft?.type, (schemas.HostingReadResponse.required ?? []).includes('linkNamesLeft')],
    ['integer', false], 'The owner hosting read carries the optional linkNamesLeft');
  assert.deepEqual(Object.keys(spec.paths).filter((path) => /link-names|bug-report/.test(path)), [],
    'The availability check and bug-report routes stay out of the contract paths');
}

/** News notices: type news with an optional body object, an action link with its button label; sign-in routes stay on the account host. */
function newsNoticeContract(spec) {
  const schemas = spec.components.schemas;
  const item = schemas.NotificationItem;
  assert.deepEqual(item.properties.type.enum, ['page_expiring', 'page_removed', 'page_taken_down', 'page_restored', 'page_link_changed',
    'page_deleted', 'page_extended', 'entries_new', 'comments_new', 'lambda_notice', 'quota_close', 'quota_reached', 'published', 'updated', 'domain_problem',
    'domain_paused', 'domain_setup', 'domain_active', 'domain_lost', 'domain_released', 'secret_opened', 'secret_expired', 'secret_deleted', 'news'],
  'A notification type is one of the fourteen page types (lambda_notice: a message of the page\'s server code), six custom-domain types, three secret types or news');
  assert.deepEqual(item.properties.group.enum, ['pages', 'entries', 'comments'],
    'A notice group is pages, entries or comments; activity, news and domain notices have none');
  assert.deepEqual([item.properties.news?.oneOf, item.required.includes('news')], [[{ $ref: '#/components/schemas/NotificationNews' }], false],
    'A notification carries the optional news body, absent for other types');
  const news = schemas.NotificationNews;
  assert.deepEqual([Object.fromEntries(Object.entries(news.properties).map(([name, value]) => [name, value.type])), news.required],
    [{ html: 'string', text: 'string', title: 'string' }, ['text', 'title']], 'A news body has title and plain text; its safe HTML is optional');
  const link = schemas.NotificationLink;
  assert.deepEqual([link.properties.rel.enum, link.properties.label?.type, link.required],
    [['page', 'data', 'manage', 'settings', 'domain', 'terms', 'action'], 'string', ['rel', 'url']], 'Only a news action link adds its optional button label');
  assert.deepEqual(Object.keys(spec.paths).filter((path) => /telegram|\/auth\//.test(path)), [],
    'Sign-in and Telegram link routes stay out of the contract paths');
}

/** One-time secrets: owned create, status/reveal with the optional owner arm, owner routes by ref; owner tags: list filter, item field, set/get routes. */
function secretsTagsContract(spec) {
  const schemas = spec.components.schemas;
  const owner = [{ OwnerToken: [] }, { ManageKey: [] }];
  const optional = [{}, { OwnerToken: [] }];
  const routes = [['post', '/api/secrets'], ['get', '/api/secrets'], ['get', '/api/secrets/{id}'], ['post', '/api/secrets/{id}/reveal'],
    ['get', '/api/secrets/owner/{ref}'], ['patch', '/api/secrets/owner/{ref}'], ['post', '/api/secrets/owner/{ref}/burn'], ['delete', '/api/secrets/owner/{ref}']];
  assert.deepEqual([taggedIds(spec, 'One-time secrets'), routes.map(([method, path]) => [spec.paths[path]?.[method]?.operationId, spec.paths[path]?.[method]?.security])],
    [['burnSecret', 'createSecret', 'deleteSecret', 'getSecret', 'getSecretStatus', 'listSecrets', 'revealSecret', 'updateSecret'],
      [['createSecret', optional], ['listSecrets', [{ OwnerToken: [] }]], ['getSecretStatus', optional], ['revealSecret', optional],
        ['getSecret', owner], ['updateSecret', owner], ['burnSecret', owner], ['deleteSecret', owner]]],
    'One-time secrets publishes create/status/reveal with an optional owner token and five owner operations by ref');
  const create = schemas.SecretCreateRequest;
  assert.deepEqual([create.required, create.properties.iv.pattern, create.properties.ttl.enum, create.properties.maxViews.minimum,
    create.properties.maxViews.maximum, create.properties.ciphertext.maxLength, create.properties.kind.enum, create.properties.keyCheck.pattern,
    create.properties.title.maxLength],
    [['ciphertext', 'iv', 'title'], '^[A-Za-z0-9_-]{16}$', ['1h', '1d', '7d', '30d'], 1, 10, 54000, ['text', 'file'], '^[A-Za-z0-9_-]{22}$', 200],
    'A secret is base64url ciphertext and a 12-byte iv with a title, kind text or file, a 22-char key check, ttl 1h-30d, 1-10 views');
  assert.deepEqual(schemas.SecretCreateResponse.required, ['expiresAt', 'id', 'kind', 'manageUrl', 'maxViews', 'ownerToken', 'ref', 'title'],
    'A created secret answers id, ref, owner token and manage link; never a key');
  for (const status of ['/api/secrets/{id}', '/api/secrets/{id}/reveal']) {
    const operation = Object.values(spec.paths[status])[0];
    assert.ok(operation.responses['410'].description.includes('SECRET_GONE'), `${operation.operationId}: every ended secret answers 410 SECRET_GONE`);
  }
  assert.deepEqual([schemas.SecretStatusResponse.properties.state.enum, schemas.SecretItem.properties.state.enum,
    Object.keys(schemas.SecretItem.properties).filter((name) => ['id', 'ciphertext', 'iv', 'keyCheck', 'ownerToken'].includes(name)),
    schemas.SecretCountsResponse.required, schemas.PublicationListResponse.properties.secretCounts?.oneOf],
    [['active'], ['waiting', 'opened', 'spent', 'expired', 'deleted', 'removed'], [], ['active', 'spent'], [{ $ref: '#/components/schemas/SecretCountsResponse' }]],
    'Status reads only live secrets; the owner item has six states and never the link id, content or key check; the owner list carries secretCounts');
  const list = spec.paths['/api/publications'].get.parameters.find((parameter) => parameter.name === 'tag');
  assert.deepEqual([list?.in, list?.schema], ['query', { type: 'string' }], 'Owner listing takes the exact tag filter');
  assert.equal(schemas.PublicationListItemResponse.properties.tags?.type, 'array', 'Owner list items carry their tags');
  const tagsPath = '/api/publications/{type}/{ns}/{id}/tags';
  assert.deepEqual([spec.paths[tagsPath]?.get?.operationId, spec.paths[tagsPath]?.post?.operationId, spec.paths['/api/publications/tags']?.get?.operationId,
    spec.paths[tagsPath].post.security], ['getTags', 'setTags', 'listTags', [{ OwnerToken: [] }, { ManageKey: [] }]],
  'Tags are read and replaced with owner authority, and listed for autocomplete');
  const tags = schemas.TagsRequest.properties.tags;
  assert.deepEqual([tags.maxItems, tags.items.minLength, tags.items.maxLength], [10, 1, 32], 'A tag set is up to 10 tags of 1-32 characters');
}

/** Comment mode: read with owner token or management key, set with an owner token only (account credentials, R21); notes stay out. */
function commentModeContract(spec) {
  const schemas = spec.components.schemas;
  const route = spec.paths['/api/publications/{type}/{ns}/{id}/discussion'];
  assert.deepEqual([route?.get?.operationId, route?.get?.security, route?.put?.operationId, route?.put?.security,
    schemas.CommentModeRequest?.properties?.comments?.enum, schemas.CommentModeResponse?.properties?.comments?.enum,
    schemas.CommentModeResponse?.properties?.locked?.type],
    ['getCommentMode', [{ OwnerToken: [] }, { ManageKey: [] }], 'setCommentMode', [{ OwnerToken: [] }],
      ['off', 'signed_in', 'everyone'], ['off', 'signed_in', 'everyone'], 'boolean'],
    'Comment mode is read by either owner proof, set by an owner token, off, signed_in or everyone, with locked');
  assert.deepEqual(Object.keys(spec.paths).filter((path) => /\/notes|\/comments/.test(path)), [],
    'Owner notes and reader comment routes stay out of the contract paths');
}

/** Brew Lambda: three owner operations by either owner proof, the `lambda` publish field, its refusal codes on each publish. */
function lambdaContract(spec) {
  const schemas = spec.components.schemas;
  const owner = [{ OwnerToken: [] }, { ManageKey: [] }];
  const routes = [['get', '/api/{ns}/{id}/lambda'], ['get', '/api/{ns}/{id}/lambda/runs'], ['patch', '/api/{ns}/{id}/lambda']];
  assert.deepEqual([taggedIds(spec, 'Brew Lambda'), routes.map(([method, path]) => [spec.paths[path]?.[method]?.operationId,
    spec.paths[path]?.[method]?.security])],
  [['changeServerCode', 'readServerCode', 'readServerCodeRuns'], [['readServerCode', owner], ['readServerCodeRuns', owner],
    ['changeServerCode', owner]]],
  'Brew Lambda publishes its three owner operations (read, older runs, switches) with owner authority: owner token or management key');
  assert.deepEqual([schemas.HtmlUploadRequest.properties.lambda?.type, schemas.HtmlUpdateRequest.properties.lambda?.type,
    (schemas.HtmlUploadRequest.required ?? []).includes('lambda'), Object.keys(schemas.LambdaSwitchRequest.properties).sort()],
  ['string', ['string', 'null'], false, ['accountRead', 'enabled']],
  'An HTML publish takes the optional lambda.js text (null on update removes it); the switches are enabled and accountRead');
  const codeOnly = spec.paths['/api/sites/{ns}/{id}'].put.requestBody.content['application/json']?.schema;
  assert.deepEqual([codeOnly?.properties?.lambda?.type, codeOnly?.required, Object.keys(spec.paths['/api/sites'].post.requestBody.content)],
    [['string', 'null'], ['lambda'], ['multipart/form-data']],
    'A site update takes the code-only JSON body {"lambda": string|null} (null removes the code); a site create stays multipart');
  for (const [path, method] of [['/api/html', 'post'], ['/api/html/{ns}/{id}', 'put'], ['/api/sites', 'post'], ['/api/sites/{ns}/{id}', 'put']]) {
    const responses = spec.paths[path][method].responses;
    assert.deepEqual([responses['400']?.description.includes('LAMBDA_INVALID'), responses['413']?.description.includes('LAMBDA_TOO_LARGE'),
      responses['503']?.description.includes('LAMBDA_UNAVAILABLE')], [true, true, true], `${method} ${path} names the lambda refusals`);
  }
  const optional = (schema, name) => [schemas[schema].properties[name]?.type, (schemas[schema].required ?? []).includes(name)];
  assert.deepEqual([optional('GalleryItem', 'lambda'), optional('HtmlUploadResponse', 'stateApplied'), optional('SiteUploadResponse', 'stateApplied'),
    optional('NotificationItem', 'detail')], [['boolean', false], ['boolean', false], ['boolean', false], ['string', false]],
  'Optional GalleryItem.lambda, stateApplied on HTML and site creates, lambda_notice detail');
  const counters = ['commentedPublications', 'commentsLast7Days', 'commentsToday', 'lambdaPublicationsToday', 'lambdaRunsToday',
    'pageDataSavesToday', 'totalComments', 'totalLambdaPublications', 'totalLambdaRuns', 'totalPageDataSaves'];
  assert.deepEqual(counters.map((name) => schemas.StatsResponse.properties[name]?.type), counters.map(() => ['integer', 'null']),
    'Platform stats count comments, Page data saves and Brew Lambda runs and publications');
}

/** The host document: only visitor routes of one page, cookie security, the state header on all but the file read. */
function hostContract(spec) {
  assert.equal(spec.info.title, 'BrewPage Page data host API', 'Host document keeps its title');
  assert.deepEqual(spec.servers.map((server) => server.url), ['https://{host}'], "Host document is served on the page's own address");
  assert.deepEqual(operations(spec).map(({ method, path }) => `${method.toUpperCase()} ${path}`).sort(), HOST_ROUTES,
    'Host document publishes its twenty-one operations on fourteen paths');
  const schemes = spec.components.securitySchemes;
  assert.deepEqual([schemes.VisitorCookie.type, schemes.VisitorCookie.in, schemes.VisitorCookie.name], ['apiKey', 'cookie', '__Host-bp-v'],
    'Visitors are known by the host-only visitor cookie');
  for (const operation of operations(spec)) {
    const headers = (operation.parameters ?? []).map((parameter) => parameter.$ref ? dereference(spec, parameter.$ref) : parameter)
      .filter((parameter) => parameter.in === 'header' && parameter.name === 'X-BP-State');
    assert.equal(headers.length, operation.operationId === 'readFile' ? 0 : 1,
      `${operation.operationId}: X-BP-State on every operation except the file read`);
  }
  const codes = spec.components.schemas.ErrorResponse.properties.code.enum;
  assert.deepEqual([codes.filter((code) => !/^STATE_[A-Z_]+$/.test(code)), codes.includes('STATE_REFUSED')],
    [['LAMBDA_FAILED', 'LAMBDA_TIMEOUT'], true],
    'Host errors carry a STATE_* code; a Brew Lambda endpoint adds LAMBDA_FAILED and LAMBDA_TIMEOUT, a beforeWrite refusal STATE_REFUSED');
  const endpoint = spec.paths[`${LAMBDA_BASE}/{name}`]?.post;
  assert.deepEqual([endpoint?.operationId, endpoint?.tags, endpoint?.security, Object.keys(endpoint?.responses ?? {}).sort()],
    ['callEndpoint', ['Brew Lambda'], [{ VisitorCookie: [] }], ['200', '400', '403', '404', '413', '429', '502', '503', '504']],
    'A Brew Lambda endpoint call needs the visitor cookie and answers the endpoint JSON or a coded refusal');
  const ping = spec.components.schemas.Ping?.properties ?? {};
  assert.deepEqual([spec.components.schemas.ErrorResponse.properties.code.enum.includes('STATE_ACCOUNT_REQUIRED'), ping.identity?.enum,
    ping.accountOffer?.enum, spec.paths[`${HOST_BASE}/_account/claim`]?.post?.parameters?.find((p) => p.name === 'keep')?.schema?.enum],
    [true, ['anonymous', 'account'], [false], ['browser', 'account']],
    'Signed-in page data: STATE_ACCOUNT_REQUIRED, ping identity and offer, claim keeps the browser or the account side');
  assert.deepEqual([['STATE_SIGN_IN_REFUSED', 'STATE_ROLE_REQUIRED', 'STATE_CONSENT_REQUIRED'].filter((code) => !codes.includes(code)), ping.role?.enum, ping.signIn?.enum,
    ping.user?.oneOf?.map((member) => member.$ref ?? member.type), Object.keys(spec.components.schemas.SignedInUser?.properties ?? {}).sort(),
    spec.components.schemas.SignedInUser?.required],
    [[], undefined, [true], ['#/components/schemas/SignedInUser', 'null'], ['email', 'firstName', 'grants', 'id', 'lastName', 'nickname', 'nicknameAuto'],
      ['id', 'nickname', 'nicknameAuto', 'grants']],
    'Visitor sign-in: its three refusals, any role text, signIn and the signed-in person in the ping, email and names only when shared');
  const people = spec.components.schemas.PageUsers?.properties ?? {};
  assert.deepEqual([operations(spec).filter((operation) => operation.path.startsWith(`${HOST_BASE}/_users`)).map((operation) => [operation.operationId, operation.security]).sort(),
    Object.keys(people).sort(), spec.components.schemas.PageUser?.required],
    [['addUsers', 'changeUser', 'deleteUser', 'listUsers'].map((id) => [id, [{ VisitorCookie: [] }]]), ['items', 'next', 'roles'],
      ['id', 'nickname', 'nicknameAuto', 'grants', 'status', 'addedAt', 'firstSignInAt', 'lastSignInAt']],
    "The signed-in owner manages people on the page's own address by the visitor cookie; the answer never names other pages");
}

const HOST_DOCUMENT_URL = 'https://kochetkov-ma.github.io/brewpage-openapi/page-data-host.json';
const NOTIFICATION_OPERATIONS = ['countUnreadNotifications', 'deleteNotification', 'getNotificationPageSwitch', 'getNotificationSettings',
  'listNotifications', 'markNotificationsRead', 'setNotificationPageSwitch', 'updateNotificationSettings'];
const HOST_ROUTES = [
  `DELETE ${HOST_BASE}/_account`, `DELETE ${HOST_BASE}/_users/{id}`, `DELETE ${HOST_BASE}/{col}/_files/{id}`, `DELETE ${HOST_BASE}/{col}/_id/{id}`, `DELETE ${HOST_BASE}/{col}/{key}`,
  `GET ${HOST_BASE}`, `GET ${HOST_BASE}/_users`, `GET ${HOST_BASE}/{col}`, `GET ${HOST_BASE}/{col}/_files/{id}`, `GET ${HOST_BASE}/{col}/_stats`,
  `GET ${HOST_BASE}/{col}/{key}`, `PATCH ${HOST_BASE}/_users/{id}`, `POST ${LAMBDA_BASE}/{name}`, `POST ${HOST_BASE}`, `POST ${HOST_BASE}/_account`, `POST ${HOST_BASE}/_account/claim`,
  `POST ${HOST_BASE}/_account/start`, `POST ${HOST_BASE}/_session`, `POST ${HOST_BASE}/_users`, `POST ${HOST_BASE}/{col}/_files`,
  `PUT ${HOST_BASE}/{col}/{key}`,
];
/** Committed document name -> its label and own rules. */
const DOCUMENTS = {
  openapi: { label: 'Public OpenAPI', rules: publicContract },
  'page-data-host': { label: 'Page data host OpenAPI', rules: hostContract },
};

function verify(name, path) {
  const { label, rules } = DOCUMENTS[name];
  const text = readFileSync(path, 'utf8');
  const spec = JSON.parse(text);
  const count = structure(spec, label);
  rules(spec);
  return { label, text, spec, count };
}

/** Committed copies: derived YAML, the docs site copy and the export provenance all describe the same JSON bytes. */
function committed(name) {
  const path = resolve(root, `openapi/${name}.json`);
  const { label, text, spec, count } = verify(name, path);
  const derived = readFileSync(resolve(root, `openapi/${name}.yaml`), 'utf8');
  assert.deepEqual(yaml.load(derived), spec, `${label}: derived YAML must equal the generated JSON`);
  assert.equal(derived, contractYaml(yaml, text), `${label}: YAML serialization must match the deterministic sync script`);
  assert.equal(readFileSync(resolve(root, `docs/public/${name}.json`), 'utf8'), text,
    `${label}: committed docs site JSON copy must match byte for byte`);
  const provenance = JSON.parse(readFileSync(resolve(root, `openapi/${name}.provenance.json`), 'utf8'));
  assert.equal(provenance.jsonSha256, createHash('sha256').update(readFileSync(path)).digest('hex'),
    `${label}: export provenance must identify the exact generated JSON bytes`);
  assert.equal(provenance.backendBuildVersion, spec.info.version, `${label}: backend build version must match the document version`);
  assert.match(provenance.backendCommit, /^[a-f0-9]{40}$/, `${label}: export must identify the backend source commit`);
  assert.match(provenance.backendSourceSha256, /^[a-f0-9]{64}$/, `${label}: export must identify backend source content`);
  return { label, spec, count, provenance };
}

function report({ label, spec, count }) {
  console.log(`${label} valid: ${count} operations, ${Object.keys(spec.paths).length} paths; references, IDs, parameters and security verified.`);
}

const publicSpec = flag('--spec');
const hostSpec = flag('--host-spec');
if (publicSpec) report(verify('openapi', publicSpec));
if (hostSpec) report(verify('page-data-host', hostSpec));
if (!publicSpec && !hostSpec) {
  const [main, host] = Object.keys(DOCUMENTS).map(committed);
  for (const key of ['backendBuildVersion', 'backendCommit', 'backendSourceSha256']) assert.equal(host.provenance[key], main.provenance[key],
    `Both documents come from one export: ${key}`);
  report(main);
  report(host);
}
