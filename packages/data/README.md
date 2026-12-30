# brewpage-data

Typed loader and framework wrappers for [BrewPage](https://brewpage.app) Page data: pages published on BrewPage can save what visitors enter (guestbooks, sign-ups, polls, votes, uploads) with no backend of their own.

The wrappers ship types only: the Page data script itself is served by BrewPage, and they load it, never bundle a copy. The `brewpage-data` CLI and `brewpage-data/dev` add the local Brew Lambda runtime (the server-code engine, a dev server and `publish`; Node 22+).

```bash
npm i brewpage-data@0.5.0
```

Entry points: `brewpage-data` (types and loader), `brewpage-data/react`, `brewpage-data/vue`, `brewpage-data/svelte`, `brewpage-data/angular`, `brewpage-data/elements`. React (18+), Vue (3.2+), Svelte (4+) and Angular (17+) are optional peer dependencies: install only the one you use.

Guide and full reference: [brewpage.app/page-data](https://brewpage.app/page-data). Server code where list rules end (check or fix a save, act after it, take a slot once): [Brew Lambda](https://brewpage.app/lambda), below in [Server code locally](#server-code-locally).

## Setup

Put the script tag in your `index.html`, before your app:

```html
<script src="https://brewpage.app/js/state.js"></script>
```

Without the tag the package injects it on first use. Keep the tag anyway: the page's owner is recognised only when the script is in the page from the start.

Page data is turned on when the page is published (the `state` setting of the publish request). On `localhost` and from disk the same code runs against a local preview kept in the browser, so a dev server works with no setup.

## Plain TypeScript

```ts
import { openPageData } from "brewpage-data";

const { state, reason } = await openPageData();
if (!state) {
  console.log("Saving is off here:", reason);
} else {
  const book = state.col("guestbook");
  await book.add({ name: "Ada", text: "Hello!" });
  for (const entry of await book.list<{ name: string; text: string }>()) {
    console.log(entry.value.name, entry.value.text);
  }
}
```

`loadPageData()` resolves the SDK object itself (`window.brewpage`), or `null` outside a browser.

## React

```tsx
import { useCollection, usePageData, useRole, useStats } from "brewpage-data/react";

export function Guestbook() {
  const { ready, state, reason } = usePageData();
  const book = useCollection("guestbook");
  const stats = useStats("guestbook");
  const role = useRole();

  if (!ready) return <p>Loading…</p>;
  if (!state) return <p>Saving is off here ({reason}).</p>;
  return (
    <>
      <p>{stats?.count ?? 0} entries</p>
      <button onClick={() => book?.add({ text: "Hello!" })}>Sign</button>
      {role === "owner" && <p>You own this page.</p>}
    </>
  );
}
```

| Hook | Returns |
|---|---|
| `usePageData()` | `{ state, reason, ready }`; `ready` is false until the page's data has opened |
| `useCollection(name)` | the list, or `null` before ready or without Page data |
| `useStats(name, { countBy? })` | live totals, `null` until the first answer |
| `useRole()` | `"owner"` or `"visitor"` (`"visitor"` until ready), on a page with [visitor sign-in](#visitor-sign-in) also `"user"` or the role you gave |

## Vue

The same four names; every value is a ref.

```vue
<script setup lang="ts">
import { useCollection, usePageData, useStats } from "brewpage-data/vue";

const { ready, state, reason } = usePageData();
const book = useCollection("guestbook");
const stats = useStats("poll", { countBy: "choice" });
</script>

<template>
  <p v-if="!ready">Loading…</p>
  <p v-else-if="!state">Saving is off here ({{ reason }}).</p>
  <template v-else>
    <p>{{ stats?.by?.yes ?? 0 }} said yes</p>
    <button @click="book?.add({ text: 'Hello!' })">Sign</button>
  </template>
</template>
```

## Svelte

Readable stores; they work the same in Svelte 4 and 5.

```svelte
<script lang="ts">
  import { pageData, role, stats } from "brewpage-data/svelte";

  const totals = stats("guestbook");
</script>

{#if !$pageData.ready}
  <p>Loading…</p>
{:else if !$pageData.state}
  <p>Saving is off here ({$pageData.reason}).</p>
{:else}
  <p>{$totals?.count ?? 0} entries</p>
  <button on:click={() => $pageData.state?.col("guestbook").add({ text: "Hello!" })}>Sign</button>
  {#if $role === "owner"}<p>You own this page.</p>{/if}
{/if}
```

| Store | Value |
|---|---|
| `pageData` | `{ state, reason, ready }`; `ready` is false until the page's data has opened |
| `stats(name, { countBy? })` | live totals, `null` until the first answer |
| `role` | `"owner"` or `"visitor"` (`"visitor"` until ready), on a page with [visitor sign-in](#visitor-sign-in) also `"user"` or the role you gave |

## Angular

One function, every value a signal. Call `injectPageData()` in a field initializer or a constructor.

```ts
import { Component } from "@angular/core";
import { injectPageData } from "brewpage-data/angular";

@Component({
  selector: "app-guestbook",
  standalone: true,
  template: `
    @if (!data.ready()) {
      <p>Loading…</p>
    } @else if (!data.state()) {
      <p>Saving is off here ({{ data.reason() }}).</p>
    } @else {
      <p>{{ totals()?.count ?? 0 }} entries</p>
      <button (click)="sign()">Sign</button>
      @if (data.role() === "owner") {
        <p>You own this page.</p>
      }
    }
  `,
})
export class GuestbookComponent {
  readonly data = injectPageData();
  readonly totals = this.data.stats("guestbook");

  sign() {
    void this.data.state()?.col("guestbook").add({ text: "Hello!" });
  }
}
```

| Member | Value |
|---|---|
| `state`, `reason`, `ready` | signals; `ready()` is false until the page's data has opened |
| `role` | signal of `"owner"` or `"visitor"` (`"visitor"` until ready), on a page with [visitor sign-in](#visitor-sign-in) also `"user"` or the role you gave |
| `stats(name, { countBy? })` | signal of live totals, `null` until the first answer; it stops with the component |

## Custom elements

For plain HTML and any framework that renders custom elements (Astro, Solid, Qwik). Importing the entry registers both elements.

```html
<script type="module">
  import "brewpage-data/elements";

  document.querySelector("bp-page-data").addEventListener("bp-state", (event) => {
    const { state, reason } = event.detail;
    if (!state) console.log("Saving is off here:", reason);
  });
</script>

<bp-page-data></bp-page-data>
<p><bp-count list="guestbook"></bp-count> entries</p>
<p><bp-count list="poll" count-by="choice" value="yes"></bp-count> said yes</p>
```

| Element | Behaviour |
|---|---|
| `<bp-page-data>` | reflects the attributes `data-role` (`owner`, `visitor`, on a page with visitor sign-in also `user` or the role you gave) and `reason`; fires `bp-state` with `detail = { state, reason }` |
| `<bp-count list count-by value>` | its text is the list's live count, or the count of one `value` when `count-by` and `value` are set |

## Files

A list that takes files exposes `files === true`; upload a `File` or `Blob` and keep the returned `url` in an entry.

```ts
const photos = state.col("photos");
if (photos.files) {
  const file = await photos.upload(input.files[0]);
  await photos.add({ photo: file.url });
}
```

## Visitor sign-in

Does it matter who somebody is (the same person each time, roles, only invited people)? Publish the page with `signIn` in its `state`: people sign in with their BrewPage account, and BrewPage shows the sign-in line by itself. Otherwise a typed name is enough; anybody can type any name. Own entries on another device need no `signIn`.

```ts
state.onRole(() => show(state.user ? state.user.nickname : "guest"));   // now and on every change: read your lists again here
```

`state.user` is `null` or a person:

| Field | Value |
|---|---|
| `id` | compare people by it: nicknames repeat |
| `nickname`, `nicknameAuto` | typed by the person, or a random `anon-...` one |
| `grants` | `{ role }` when you gave a role, else `{}` |
| `email`, `firstName`, `lastName` | only what your page asked for (`signIn.ask`) and this person agreed to share; people you invited by email show that email |

`state.role` is `"visitor"` (not signed in), `"user"` (no role), `"owner"` or the role you gave: any text of up to 40 characters.

`window.brewpage.storage` holds the map of whoever is signed in: after a sign-in or sign-out (`state.onIdentity`) await `window.brewpage.storage.ready` and read again before you save, else the next save overwrites the account's value.

Signed in on the page, its owner manages people:

```ts
const people = await state.users.list({ q: "ann" });   // you first (if the search finds you), then 50 a page; more: { cursor: people.next }
await state.users.invite("ann@example.com", "teacher"); // no mail is sent
await state.users.setRole(id, null);
await state.users.block(id, true);
await state.users.remove(id);
```

Anybody else gets `not_owner`. A save the person's role does not allow is refused with `role_required`, one without a sign-in with `account_required`. Hiding a button protects nothing: put `read` and `write` on the list in `state.json`. Try it on your machine: [Visitor sign-in locally](#visitor-sign-in-locally).

In the owner's `list({ all: true })` on such a page `entry.user` is the `state.user.id` of the person who saved the entry, you included when you were signed in on the page. It is `null` for a guest's entry and for one you wrote outside the page, and once the person disconnected or was removed.

## Errors

Every rejection is a `StateError` with a `code` (typed as `StateErrorCode`) and a `message` that is safe to show.

```ts
import type { StateError } from "brewpage-data";

try {
  await book.add({ text });
} catch (e) {
  showNote((e as StateError).message);
}
```

## Showing visitor input

Render what visitors saved as text, never as HTML: React, Vue, Svelte and Angular templates do this by default; in plain code `append(window.brewpage.text(value))` (a text node) or `textContent = value`.

## Server code locally

A page with a `lambda.js` (server code) runs on your machine before you publish it (Node 22+):

```bash
npx brewpage-data dev ./site          # page at http://localhost:8787/?bp-local=dev, viewer at /_bp/dev/
npx brewpage-data dev ./site --live <link>   # reads that published page, refuses every write
BREWPAGE_OWNER_TOKEN=... npx brewpage-data publish ./site
```

`dev` checks `lambda.js` and `state.json` as publishing does and runs the same engine as BrewPage; it writes nothing to BrewPage, and `fetch()` to the internet works only with `--network`. The viewer shows entries, comments, notices and runs, sends triggers and switches the visitor (owner, visitor, signed-in visitor, a user of the page); its JSON is under `/_bp/dev/api/`. `publish` sends the folder in one request; the first run creates the page and saves its owner token and management link to the private receipts file, later runs update it with that token (or `BREWPAGE_OWNER_TOKEN`). Server code needs a token of your free BrewPage profile. In code, `brewpage-data/dev` exports `createDev()` for tests. Handlers, `bp` calls and limits: [brewpage.app/lambda](https://brewpage.app/lambda) ([llms-lambda.txt](https://brewpage.app/llms-lambda.txt) for agents).

### Visitor sign-in locally

`state.json` turns sign-in on, says what people are asked to share, and who reads and writes each list:

```json
{
  "signIn": { "ask": { "email": "optional", "name": "optional" }, "newRole": "student" },
  "collections": { "grades": { "mode": "shared", "write": ["teacher"], "read": ["teacher"] } }
}
```

| `signIn` key | Values |
|---|---|
| `ask` | `email`: `"optional"` or `"required"`; `name`: `"optional"`. Left out = not asked |
| `who` | `"anyone"` (default) or `"list"`: only people you added sign in; guests still read a shared list without `read` |
| `newRole` | role of people you did not add |
| `users` | link of another page of yours to share its people, or `"own"`; works on BrewPage only |

A role is any text; you declare it nowhere.

`onSignIn` in `lambda.js` may let a person in, refuse them or give a role; it only reads data and never runs for the owner:

```js
export async function onSignIn(event) {
  const { email, role } = event.visitor;   // email only when shared
  if (!email) return { refuse: "Please share your email: we check it against the class list." };
  if (!role) return { role: "student" };
}
```

`users.json` beside `state.json` holds the fake people:

```json
[
  { "name": "Ann", "nickname": "Annie", "email": "ann@example.com", "role": "teacher" },
  { "name": "Guest", "firstName": "Gus", "lastName": "Hill", "share": ["name"], "listed": false }
]
```

| Key | Meaning |
|---|---|
| `name` | how you call this person here (`dev.signIn("Ann")`, the picker); your page and code never get it |
| `nickname` | typed at the sign-in; left out = a random `anon-...` one |
| `email`, `firstName`, `lastName` | of their account; left out email = `person-1@example.com` by row |
| `share` | what they agree to share: `"email"`, `"name"`; counts only for what `ask` asks |
| `listed` | `true` (default): you invited their email; `false`: a stranger, who gets `newRole` or, with `who: "list"`, is refused |
| `role` | given by you to a listed person |

Without the file there are Ann and Ben with the first two roles of your lists, and Cleo, a stranger. The page's owner is always there as `owner` with `owner@example.com`. On a page with `signIn` this file is never published.

`state.signIn()` opens a local picker at `/_bp/dev/sign-in` in place of BrewPage's sign-in page. The order is BrewPage's: blocked people and `who`, then a required email, then `onSignIn`. An error, a timeout or a wrong answer of `onSignIn` keeps everybody but the owner out. The viewer's "Act as" and `dev.as({ user: "Ann" })` skip all these checks.

```js
import { createDev } from "brewpage-data/dev";

const dev = await createDev({ dir: "./site" });
await dev.signIn("Ann");                       // the person as state.user, or a DevError: sign_in_refused, unavailable, error (no required email, serverCode STATE_CONSENT_REQUIRED)
await dev.entry("grades", { mark: "a" });      // as Ann
await dev.as({ user: "Guest" }).call("report");
await dev.signIn("owner");                     // you, signed in on your page: state.users works
```

On such a page `onEntry`, `beforeWrite` and endpoints get `visitor` as `{ id, signedIn, user, role, nickname, nicknameAuto, grants }` and what the person shares: `email`, `firstName`, `lastName`. `user` is their `state.user.id`; `role` is `"owner"` for you. For anyone not signed in `user`, `role` and `nickname` are `null`. `bp.data` in your code reads every list whatever its `read` rule: check `visitor.role` before you return entries.

Roles, invitations and blocks are kept in `.brewpage/dev-state.json`; Reset in the viewer brings `users.json` back.

Not emulated: BrewPage accounts and the screen where people choose what they share, one user list for several pages (`signIn.users`), the choice when a guest and their account saved the same entry (the guest's stay with the guest), custom domains, and visitor files.

### Messages to the page's owner

```js
await bp.notify.owner({ title: "New booking", text: "Ada, mon-10", channels: ["telegram", "email"] });
```

`channels` is a list of `"telegram"` and `"email"`; repeats are ignored:

| `channels` | On BrewPage the owner gets |
|---|---|
| left out or `null` | the notice on the site and the usual notification email |
| `[]` | the notice on the site only |
| `["telegram"]`, `["email"]` or both | the notice on the site and this text in each named channel; the email shows a general line instead of a message that names another site |

Anything else (an address, a chat id, a bare string) is refused with `invalid_argument`: messages go only to the page's own owner. `{ sent: true }` means accepted.

Locally nothing is sent. The terminal prints each notice with its `channels`, the viewer lists them under Notices, and `dev.notices()` of `createDev()` returns `{ title, text, link?, channels? }`, `channels` only when the code gave a list. Error texts and the per-run limit are BrewPage's own. A `link` must be on the page's address (`event.page.url`, `req.page.url`); a connected custom domain and the manage page pass only on BrewPage. Not emulated: whether the owner has Telegram connected or an email address, the owner's notification settings, and grouping (on BrewPage many messages in an hour arrive as one summary).

## Example

[`examples/guestbook`](https://github.com/kochetkov-ma/brewpage-openapi/tree/main/packages/data/examples/guestbook): a React and Vite guestbook (add, list, live count).

```bash
npm ci && npm run build          # in packages/data
cd examples/guestbook
npm ci && npm run dev            # local preview on localhost
```

## Releasing (maintainers)

Before pushing a `data-v*` tag, with brewpage-app checked out at the commit in `lambda/source.json`: `node scripts/sync-lambda.mjs --check <brewpage-app checkout>` must pass (CI runs only `--check --self`).

## License

MIT
