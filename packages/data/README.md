# brewpage-data

Typed loader and framework wrappers for [BrewPage](https://brewpage.app) Page data: pages published on BrewPage can save what visitors enter (guestbooks, sign-ups, polls, votes, uploads) with no backend of their own.

The wrappers ship types only: the Page data script itself is served by BrewPage, and they load it, never bundle a copy. The `brewpage-data` CLI and `brewpage-data/dev` add the local Brew Lambda runtime (the server-code engine, a dev server and `publish`; Node 22+).

```bash
npm i brewpage-data@0.4.0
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
| `useRole()` | `"owner"` or `"visitor"` (`"visitor"` until ready), on a page with [visitor sign-in](#visitor-sign-in) also `"user"` or a role name |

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
| `role` | `"owner"` or `"visitor"` (`"visitor"` until ready), on a page with [visitor sign-in](#visitor-sign-in) also `"user"` or a role name |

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
| `role` | signal of `"owner"` or `"visitor"` (`"visitor"` until ready), on a page with [visitor sign-in](#visitor-sign-in) also `"user"` or a role name |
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
| `<bp-page-data>` | reflects the attributes `data-role` (`owner`, `visitor`, on a page with visitor sign-in also `user` or a role name) and `reason`; fires `bp-state` with `detail = { state, reason }` |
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

A page published with `signIn` in its `state` has users and roles of its own. People sign in with their BrewPage account; the page gets a name and an id, never an email.

```ts
if (!state.user) button.onclick = () => state.signIn();   // inside the tap
else console.log(state.user.name, state.role);            // role: "owner", a role of signIn.roles, "user" or "visitor"
```

`state.user` is `{ id, name }` or `null`; names are not unique, so compare `id`. A save the visitor's role does not allow is refused with `role_required`, one without a sign-in with `account_required`. Hiding a button protects nothing: put `read` and `write` on the list in `state.json`. Try it on your machine: [Visitor sign-in locally](#visitor-sign-in-locally).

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

Render what visitors saved as text, never as HTML: React, Vue, Svelte and Angular templates do this by default; in plain code use `window.brewpage.text(value)` or `textContent`.

## Server code locally

A page with a `lambda.js` (server code) runs on your machine before you publish it (Node 22+):

```bash
npx brewpage-data dev ./site          # page at http://localhost:8787/?bp-local=dev, viewer at /_bp/dev/
npx brewpage-data dev ./site --live <link>   # reads that published page, refuses every write
BREWPAGE_OWNER_TOKEN=... npx brewpage-data publish ./site
```

`dev` checks `lambda.js` and `state.json` as publishing does and runs the same engine as BrewPage; it writes nothing to BrewPage, and `fetch()` to the internet works only with `--network`. The viewer shows entries, comments, notices and runs, sends triggers and switches the visitor (owner, visitor, signed-in visitor, a user of the page); its JSON is under `/_bp/dev/api/`. `publish` sends the folder in one request; the first run creates the page and saves its owner token and management link to the private receipts file, later runs update it with that token (or `BREWPAGE_OWNER_TOKEN`). Server code needs a token of your free BrewPage profile. In code, `brewpage-data/dev` exports `createDev()` for tests. Handlers, `bp` calls and limits: [brewpage.app/lambda](https://brewpage.app/lambda) ([llms-lambda.txt](https://brewpage.app/llms-lambda.txt) for agents).

### Visitor sign-in locally

`state.json` turns sign-in on and says who reads and writes each list:

```json
{
  "signIn": { "who": "anyone", "roles": ["teacher", "student"], "newRole": "student" },
  "collections": { "grades": { "mode": "shared", "write": ["teacher"], "read": ["teacher"] } }
}
```

`onSignIn` in `lambda.js` may let a person in, refuse them or give a role; it only reads data:

```js
export async function onSignIn(event) {
  if (event.visitor.name === "Guest") return { refuse: "Please use your real name." };
  if (!event.visitor.role) return { role: "student" };
}
```

`users.json` beside `state.json` holds the fake users; without the file there are Ann and Ben with your first two roles, and Cleo, who joins alone:

```json
[{ "name": "Ann", "role": "teacher" }, { "name": "Guest", "listed": false }]
```

`listed` (default `true`) puts the person on the author's list with that `role`; `false` is a stranger, who gets `newRole` or, with `who: "list"`, is refused. On a page with `signIn` this file is never published.

`state.signIn()` opens a local picker at `/_bp/dev/sign-in` in place of BrewPage's sign-in page. It checks `who`, runs `onSignIn` and answers with BrewPage's own texts and codes; an error, a timeout or an unknown role in `onSignIn` closes the sign-in. The viewer's "Act as" and `dev.as({ user: "Ann" })` skip both checks.

```js
import { createDev } from "brewpage-data/dev";

const dev = await createDev({ dir: "./site" });
await dev.signIn("Ann");                       // { id, name, role }, or a DevError: sign_in_refused, unavailable
await dev.entry("grades", { mark: "a" });      // as Ann
await dev.as({ user: "Guest" }).call("report");
```

`onEntry`, `beforeWrite` and endpoints get `visitor` as `{ id, signedIn, user, role, name }` on such a page, the last three `null` for anyone who is not a user. `bp.data` in your code reads every list whatever its `read` rule: check `visitor.user` before you return entries. The role `onSignIn` gave is kept in `.brewpage/dev-state.json` until Reset in the viewer.

Not emulated: BrewPage accounts and typed names, blocking and removing people, one user list for several pages (`signIn.users`), the choice when a guest and their account saved the same entry (the guest's stay with the guest), custom domains, and visitor files.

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
