# API Cheatsheet

Base URL: `https://brewpage.app` (`https://brewdata.app` redirects to it with 301)

---

## HTML Pages

```
POST   /api/html              → Publish page
GET    /api/html/{ns}/{id}    → Get page
PUT    /api/html/{ns}/{id}    → Update page
DELETE /api/html/{ns}/{id}    → Delete page
GET    /api/html?ns={ns}      → Owner-scoped list (X-Owner-Token)
```

**POST body:**
```json
{
  "content": "<h1>Hello</h1>"
}
```

**Headers:** `X-Owner-Token: tok_xxx` (update/delete) · `X-Password: secret` (protected pages)

Creation options use query parameters `ns`, `format`, `ttl`, `tags` and the `X-Password` header. REST omitted `ns` publishes privately; MCP omitted `namespace` generates a private namespace. Use exact returned links. Rendered HTML/code, original owner-only `/source`, and browser viewers are distinct representations.

---

## Key-Value Store

```
POST   /api/kv                 → Create store
PUT    /api/kv/{ns}/{id}/{key}  → Set key (X-Owner-Token)
GET    /api/kv/{ns}/{id}/{key}  → Get key
GET    /api/kv/{ns}/{id}        → List keys
DELETE /api/kv/{ns}/{id}/{key}  → Delete key
DELETE /api/kv/{ns}/{id}        → Delete store
```

Limits: **1,000 keys/store**, **1 MiB/value**

---

## JSON Documents

```
POST   /api/json              → Create arbitrary JSON document
GET    /api/json/{ns}/{id}     → Get document
PUT    /api/json/{ns}/{id}     → Update document (X-Owner-Token)
GET    /api/json?ns={ns}       → Owner-scoped list (X-Owner-Token)
DELETE /api/json/{ns}/{id}     → Delete document (X-Owner-Token)
```

Limits: **10,000 docs/namespace**, **1 MiB/document**

---

## Files

```
POST   /api/files                       → Upload (multipart; ns query parameter)
GET    /api/files/{ns}/{id}              → Read file bytes
GET    /api/files?ns={ns}                → Owner-scoped list (X-Owner-Token)
DELETE /api/files/{ns}/{id}              → Delete file
```

Limits: **5 MiB/file** (video **20 MiB**, **50 MiB** with a free profile's `X-Owner-Token`), **1,000 files/namespace**
**Errors:** `400` file over its limit; `413` `VIDEO_TOO_LARGE` video over its limit (`accountUrl`: free sign-up that raises it); `413` without a code: request over 25 MiB, or 51 MiB with a free profile's `X-Owner-Token`

---

## Sites

| Action | Method | Endpoint |
|--------|--------|----------|
| Upload site (ZIP) | `POST` | `/api/sites` |
| Upload site (files) | `POST` | `/api/sites` |
| Get site info | `GET` | `/api/sites/{ns}/{id}` |
| Serve site file | `GET` | `/api/sites/{ns}/{id}/files/{filePath}` |
| Delete site | `DELETE` | `/api/sites/{ns}/{id}` |

**Query params (upload):** `ns` (omitted: private), `tags` (comma-separated), `ttl` (days: up to 30 days without an account (15 for 5 MiB or more in total), up to 90 with a free profile; a default applies when omitted), `entry` (override entry file)
**Headers:** `X-Password` (protection), `X-Owner-Token` (owner grouping / info / delete)
**Response (201):** `id`, `namespace`, `entryFile`, `link`, `ownerLink`, `fileCount`, `totalSizeBytes`, `expiresAt`, `tags`, `ownerToken`
**Limits:** `GET /api/limits` (bytes). Entry: `entry`, else root `index.html`, else the shallowest HTML file. System files (`.DS_Store`, `__MACOSX/`, ...) are skipped and never count.
**Errors:** `400` site limit hit (message names it), bad ZIP or `..` path; `413` request over 25 MiB, too many parts or an overlong file name/path; `422` no servable file left

---

## Gallery & Stats

```
GET /api/gallery                   → Browse the public gallery
GET /api/gallery?q=query           → Search titles
GET /api/gallery?type=image        → Filter by card type (html, markdown, site, file, pdf, ...)
GET /api/stats                      → Platform statistics
GET /api/limits                     → Current upload limits (bytes)
GET /api/templates?q=wedding%20rsvp → Find an official template; POST a copy to its publishUrl
```

---

## Custom Domains

Show one HTML page (format `html`, no password) or one site on a domain you own. Free, 5 per profile; `X-Owner-Token` must be in a free BrewPage profile (`/api/domains` takes an admin token of the profile). `{type}`: `html` or `site`.

```
PUT    /api/publications/{type}/{ns}/{id}/domain        → Connect {"hostname":"www.example.com","move":false}; answers hint and DNS records[]
POST   /api/publications/{type}/{ns}/{id}/domain/check  → Check DNS now: pending_dns → verifying → active
GET    /api/publications/{type}/{ns}/{id}/domain        → Current state
DELETE /api/publications/{type}/{ns}/{id}/domain        → Remove it and free the slot
GET    /api/domains                                     → Domains of the profile: {limit, used, items}
POST   /api/html?domain=www.example.com                 → Publish and connect in one call (also POST /api/sites)
```

Follow `hint.text` and add only the `records` whose types `hint.records` names. With `hint.way` the hostname is already in use: prefer another one, or add them only after accepting its warning. With `move: false` a hostname that shows another publication answers 409 `DOMAIN_ATTACHED`; without it the hostname moves here. HTTPS is issued automatically and the BrewPage link keeps working.

---

## Page data

An HTML page or site can save what its visitors enter (form answers, guestbook, votes, scores). Publish it with a `state` member in the JSON body of `POST /api/html` (a `state` form field on `POST /api/sites`) and load `https://brewpage.app/js/state.js` in the page; `{}` is enough. The create answer's `stateApplied: true` confirms the settings were stored (`false`: none stored, see `notices`). The author reads and manages the entries with `X-Owner-Token`, or with the key of the management link as `X-Manage-Key`.

```
GET    /api/{ns}/{id}/state                    → Settings, each list's entry count and size, usage
PATCH  /api/{ns}/{id}/state                    → Replace the settings: lists left out go (entries stay), signIn stays; null turns page data off. One rule: PUT /api/html/{ns}/{id} (site: /api/sites/...) with only {"state":{...}}
GET    /api/{ns}/{id}/state/{col}              → Entries of one list: {items, next}; ?order=-createdAt&limit=20&cursor=
PUT    /api/{ns}/{id}/state/{col}/{key}        → Write an author entry (any JSON value)
DELETE /api/{ns}/{id}/state/{col}/docs/{docId} → Delete one entry
DELETE /api/{ns}/{id}/state/{col}?before=      → Delete entries by time (after, before)
```

Lists are `private` by default (each visitor reads and writes only their own entries), or `shared` (everyone reads); `write: "author"` makes a shared list author-only. The author reads everything.

Where list rules end (check or fix a save, act after it, take a slot once), add server code with Brew Lambda: the text of `lambda.js` as the `lambda` member of the `POST /api/html` JSON body (a `lambda` form field on `POST /api/sites`), sent with a free profile's `X-Owner-Token`; `null` on `PUT` removes it. Guide: [brewpage.app/lambda](https://brewpage.app/lambda).

```
GET    /api/{ns}/{id}/lambda                   → Code, switches, counters, usage, newest runs with logs
GET    /api/{ns}/{id}/lambda/runs?offset=      → Older runs
PATCH  /api/{ns}/{id}/lambda                   → {enabled, accountRead}
```

---

## Short URLs

Use the exact primary `link` and any `shortUrl` returned by the API; do not reconstruct publication URLs.

---

## Rate Limits

Limits depend on operation and visibility. Handle `429` and any `Retry-After` header returned by the running API.

## Size Limits

| Resource | Max Size | Max Count |
|----------|----------|-----------|
| HTML page | 5 MiB | — |
| KV value | 1 MiB | 1,000 keys/store |
| JSON doc | 1 MiB | 10,000 docs/namespace |
| File | 5 MiB | 1,000 files/ns |
| Video file | 20 MiB; 50 MiB with a free profile | 24-hour total: 64 MiB per IP without an account, 256 MiB per account |
| Site | 20 MiB total, 5 MiB/file (videos 20 MiB) | 300 files/site |
| Request | 25 MiB; 51 MiB for a file upload with a free profile | — |
| TTL | Up to 30 days without an account (15 for 5 MiB or more, a site in total), up to 90 with a free profile; a default applies when `ttl` is omitted | — |

Sizes are MiB; current values per type: `GET /api/limits`. The 50 MiB video limit is for REST uploads with a free profile's `X-Owner-Token` and for MCP calls on a connected BrewPage account; other MCP calls take video up to 20 MiB. Videos inside a site count toward the 24-hour total. Deployment and owner-specific TTL caps can differ. Eligible content may receive automatic TTL extensions; `expiresAt` is authoritative. Site republishing without a new TTL retains the existing expiry. A ZIP uploaded as `archive` to `/api/sites` is extracted for hosting; a ZIP sent to `/api/files` is hosted as a file.

Unpassworded `public` HTML, sites and files are listed in the gallery and sitemap and can be indexed by search engines; private and password-protected publications carry `noindex`. JSON and KV are never listed.
