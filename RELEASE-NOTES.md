# Release Notes

## MCP 3.18.1 — How long large publications stay without an account

- Without an account, a new publication of 5 MB or more now stays up to 15 days. A site counts all its files, unpacked. It is always published: when you ask for longer, the answer says how to keep it longer with a free profile.
- Smaller publications stay up to 30 days without an account and up to 90 with a free profile, as before.
- Claude and Meta AI now also tell you how to keep such a publication longer.
- The 13 tools keep their names and arguments.

## API contract 2.150.0 — 2026-12-31

- Synced from the integration-tested contract of brewpage-app release v2.150.0 (source `b87be2593517a3a8f2af28976ef6bc3df1c01139`), clean tree. 89 paths and 122 operations, unchanged; Page data host 21 operations, unchanged.
- `GET /api/limits` has a new `largeWithoutAccount` (`fromBytes`, `maxTtlDays`): a new page, file or site of that size without an account stays at most that many days. It is absent for a token in a profile. The `ttl` texts of these creates say the same.
- A longer `ttl` is shortened, never refused; the `ttl-clamped` notice says how to keep the publication longer.
- The text for a page with a password on a custom domain now says to choose another publication.

## MCP 3.18.0 — Clear steps for your own domain, and no double publishing

- Connecting your own domain: your AI app now gets BrewPage's own short instruction with the DNS records to add. When the address is already in use, the answer first says what would stop working and suggests another address. The DNS records and steps come after you agree.
- When a domain already shows one of your pages, your AI app asks you before connecting it to another one. This also holds when you publish a new page together with a domain: the page is published with its link, and the domain stays where it is until you agree. Before, the domain could move without a question.
- The tools no longer suggest removing a page's password to connect a domain, or deleting DNS records after a domain is removed.
- When the connection breaks during a change (publishing, editing, deleting, settings, page data, domains, tokens), the answer now says that the change may already have happened and how to check. Before, it could report success or suggest doing it again, which could leave you with two pages.
- When several settings are changed at once and one of them fails, the answer says which ones are saved and which are left.
- When a page is published but its domain cannot be connected, you still get the page's link, and only the domain is left to connect.
- When the connection breaks while page data is read, you see an error. Before, the answer could look empty.
- The 13 tools keep their names. `domains` has two new optional settings: `move` moves a domain from another page, `acceptInUse` returns the DNS records of an address already in use. Both are for use after you agree.

## API contract 2.148.1 — 2026-12-31

- Synced from the integration-tested contract of brewpage-app release v2.148.1 (source `a1778089e7ce943529a1feba4a16cacb4a8ed77a`), clean tree. 89 paths and 122 operations, unchanged; Page data host 21 operations, unchanged.
- An answer about a custom domain has a new `hint`: one ready sentence, what to do next and which DNS records to add now.
- Connecting a domain takes an optional `move`. With `move: false` a domain that shows another publication stays there, and the answer names that publication.
- Uploading the same site files again with another start page and your owner token opens the page you chose, on the same link.

## MCP 3.17.0 — A title of up to 200 characters never stops a publish

- Ask your AI app to publish something under a title, and it is published at once. Before, the call was refused when the page had another title, and for files, JSON and key-value stores.
- BrewPage names a page by its own title or first heading, and a file by its filename. When that is not the title you asked for, the answer says what names the publication and, where it can, how to change it.
- When a file link needs a sign-in, the answer now also offers to publish the text itself.
- When BrewPage refuses a page because its code hides the badge, Claude and Meta AI now say what is accepted and where you can turn the badge off.
- When a page cannot be extended because it is in no BrewPage profile, Claude and Meta AI now say how it gets into one.
- When you connect a root domain, the instructions now say what to do with a mail (MX) record that points to it, so that your mail keeps arriving.
- When pages share one list of people, Claude and Meta AI now say more exactly how a page gets a list of its own.
- The built-in guide names the current room for one visitor: 50 entries and 64 KiB.
- The 13 tools keep their names and arguments. Calls that worked before work as before.

## API contract 2.147.6 — 2026-12-28

- Synced from the integration-tested contract of brewpage-app release v2.147.6 (source `c6b05d45db685aeb3c4255fb5466e44a2f7911f3`), clean tree. 89 paths and 122 operations, unchanged; Page data host 21 operations, unchanged.
- `GET /api/limits` lists the file types you can upload: `files.allowedExtensions`.
- When a file is refused for its type, the answer now says where to find the allowed types. It no longer carries `supportedTypes`, which listed page formats, not file types.

## MCP 3.16.0 — Visitors choose what they share, and you see where you signed in

- Ask your AI app for a page that asks visitors for their email or name. Each visitor sees what the page asks for and chooses what to share. You can require the email; the name is always their choice.
- Everybody on such a page has a nickname: their own, or a random one.
- A role can be any text now, for example "class 5B teacher", and you no longer list the roles first.
- Your AI app finds people on your page by nickname, name, email or role, and shows who saved each entry.
- New: ask which pages you signed in to and what each author sees. Your AI app can change your nickname there, stop sharing your email or name, or disconnect you from one page or from all of them. Connect your BrewPage account for this.
- Your AI app can only take sharing away. To share more, you do it yourself on BrewPage.
- Three answers about visitor sign-in now say more clearly in Claude and Meta AI what is missing: a new list name when more people should read a list, or a page in your profile.
- When only invited people sign in but guests can still read a list, your AI app now sees a warning that names the list.
- Changed names: in a page's code `s.user.name` is now `s.user.nickname`, and in server code `event.visitor.name` is now `event.visitor.nickname`, with `event.visitor.email` when the person shared it. In the settings `signIn.ask` is new and `signIn.roles` is no longer used. If your page has visitor sign-in, ask your AI app to update its code.
- When your AI app adds people, their role goes into `grants`, and you no longer type a name for them.
- The 13 tools keep their names. Calls that do not add or change people work as before.

## API contract 2.145.3 — 2026-12-26

- Synced from the integration-tested contract of brewpage-app release v2.145.3 (source `ce7e46113edce54475614d981ad55f2f47890367`), clean tree. 89 paths and 122 operations, unchanged; Page data host 21 operations, unchanged.
- When visitors cannot save because an entry or their entries are too big, the page data settings say so: `visitorSizeLimitReached` names the setting to raise.
- A key-value call with a wrong body now shows the right one, and `ttl` sent with an update says how to keep the page longer.

## API contract 2.144.0 — 2026-12-25

- Synced from the integration-tested contract of brewpage-app release v2.144.0 (source `5835165080ba407b91010ec97d3d028674e86541`), clean tree. 89 paths and 122 operations, unchanged; Page data host 21 operations, four new.
- A page with visitor sign-in can ask visitors for their email or name: `signIn.ask` with `email` (`optional` or `required`) and `name` (`optional`). Each visitor chooses what to share, and you see only that.
- A role is any text of up to 40 characters. `signIn.roles` is gone: when it is sent, it is ignored with a notice.
- The list of people comes in pages of 50 and can be searched: `GET /api/{ns}/{id}/state/_users` takes `q`, `role` and `cursor`. You are first in the list.
- Changed for clients: a person has `nickname` and `grants` instead of `name` and `role`, and `email` is left out when there is none. When you add or change people, send the role as `grants`: `name` and a bare `role` answer `400`.
- On a page with visitor sign-in an entry says who saved it: `user`, also the last column of the CSV.
- Page data host: the owner, signed in on the page, can list, invite, change and remove people there. A save with `If-None-Match: *` never replaces an entry that is already there.
- `GET /api/limits` says how many new publications (`newPublications`) and new KV keys (`maxNewKeysAtOnce`, `newKeysPerHour`) one IP can create without an account.

## Page data packages 0.5.0 — Visitors choose what they share, on your machine too

- `npx brewpage-data dev` signs people in as BrewPage does now: your page asks for an email or a name with `signIn.ask`, and it gets only what the person shares.
- Everybody has a nickname, their own or a random `anon-...` one: `state.user.nickname`.
- You can sign in locally as the page's owner and manage people from the page: `state.users` lists and searches them, invites by email, gives a role, blocks and removes.
- A role is any text of up to 40 characters; you no longer list the roles in the settings.
- In `users.json` you can give your made-up people a nickname, an email, a first and last name, and say what they share. A file with only `name` and `role` still works.
- Changed names: `state.user.name` is now `state.user.nickname`; in `lambda.js`, `event.visitor.name` is now `event.visitor.nickname`, and `event.visitor.email` is there when the person shared it. `signIn.roles` is ignored with a notice. The TypeScript types show what to change.
- Pages without `signIn` work as before.

## MCP 3.15.0 — Sites with images, and answers that name the way on

- Your AI app can publish a site with images and fonts in one call. Before, the call said "Published" and the images were broken.
- An image that would not open now stops the call: nothing is published, and the answer says how to send it.
- With a connected BrewPage account such a site lands in your profile, no token needed.
- When a file cannot be fetched from a link, your AI app learns why: nothing is there, the link needs sign-in, it opens a web page, the file is too large or the source is too slow.
- Fewer repeated calls: when your AI app uses a wrong field name, the answer lists the fields that fit.
- When your AI app sends a management link in the wrong field, the answer names the right one instead of asking you for the link again.
- A page link sent together with its kind works.
- The request size matches the publishing limit: up to 28 MiB in one call. Above it the answer names the ZIP upload.
- When a list of saved visitor entries is empty because Page data is off or the page has no such list, your AI app now sees that reason.
- The 13 tools keep their names, and existing calls work as before.

## API contract 2.141.0 — 2026-12-24

- Synced from the integration-tested contract of brewpage-app release v2.141.0 (source `74d917c1891de85aeec02e1b6a11d5035c3e4021`), clean tree. 89 paths and 122 operations, Page data host 17 operations, both unchanged.
- The owner's list of saved visitor entries says why it may be empty: optional `notices` with `state-off` (Page data is off) or `state-list-not-declared` (the page has no such list).
- Refusals name the way on: owner calls name the headers that carry the owner token or the management key, a page with a password names `X-Password`, and the hourly update limit names the page. Status and `code` stay the same.
- Creating or updating a site can return the notice `site-files-missing`: the entry page links to files that were not sent.

## MCP 3.14.0 — Pages with visitor sign-in, users and roles

- Ask your AI app for a page where people sign in, for example a class page with teachers and students. You choose the roles, and who can read and who can write each list. The page needs to be in your BrewPage profile.
- Your AI app can add people by email with a role, change a role, block someone or remove them, and show you who has signed in. BrewPage sends them no mail: send them the link yourself.
- Several of your pages can share one list of people.
- To change people, connect your BrewPage account or give your AI app a token of your profile. A management link alone is not enough.
- The 13 tools keep their names, and existing calls work as before.

## API contract 2.138.0 — 2026-12-24

- Synced from the integration-tested contract of brewpage-app release v2.138.0 (source `efd9e5b676071b5108155d405390a415c0af78e0`), clean tree. 89 paths and 122 operations, four new; Page data host 17 operations, unchanged.
- A page in your BrewPage profile can have visitor sign-in: `state` takes `signIn` (`who`, `roles`, `newRole`, `users`), or `true` for the defaults. `null` or `false` turns it off, and its people stay.
- `write` of a list, and its new `read`, take a word or an array of role names. A client that reads `write` as a string only must accept an array too.
- Four new operations manage the people of a page: `GET` and `POST /api/{ns}/{id}/state/_users`, `PATCH` and `DELETE /api/{ns}/{id}/state/_users/{userId}`. They need the profile that holds the page: a management key alone answers `403` `STATE_PROFILE_REQUIRED`.
- Page data host: on a page with visitor sign-in the ping carries `signIn` and `user`, and `role` can be any role name of the page. Two new refusals: `STATE_SIGN_IN_REFUSED` and `STATE_ROLE_REQUIRED`.
- Server code can have an `onSignIn` handler; its runs are listed with the trigger `sign_in`.

## Page data packages 0.4.0 — Visitor sign-in on your machine

- `npx brewpage-data dev` runs a page with visitor sign-in: switch between made-up people with roles, or sign in as one of them, and see what each can read and save. Your own set goes into `users.json`; without it you get three samples.
- `onSignIn` in `lambda.js` runs before each local sign-in, as on BrewPage: let the person in, refuse with your own text or set a role.
- Made-up people stay on your machine: publishing sends only your `signIn` settings.
- The TypeScript types now include `state.user`, role names in `state.role` and the refusals `role_required` and `sign_in_refused`. `Role` was only `"owner"` or `"visitor"` before.
- Saves you make as the page's owner now run `beforeWrite` and `onEntry` in `dev` too, as on BrewPage. Before, `dev` skipped both.
- Everything else on pages without `signIn` works as before.

## MCP 3.13.0 — Your page's server code can message you

- Ask your AI app for a page that tells you about a booking or an order: its server code can now message you in Telegram or by email, in your own words.
- Your AI app can turn these Telegram messages off or on, and it tells you what is missing: connect Telegram to your BrewPage profile, or press Start in @brewpage_bot.
- When you ask why a message did not come, your AI app can see for each run whether it was sent, is waiting, went into a summary or failed, and why.
- Your AI app now knows that a published page, site page or document (PDF, Word, Excel, PowerPoint, OpenDocument) can be read as Markdown: add `?as=markdown` to its BrewPage link. It does not work on your own domain.
- The 13 tools keep their names, and existing calls work as before.

## API contract 2.137.0 — 2026-12-24

- Synced from the integration-tested contract of brewpage-app release v2.137.0 (source `35f10c62f1f4ddbfb952a7d1db5799c71bcbfb7a`, the tag), clean tree. 87 paths and 118 operations, one new; Page data host 17 operations, unchanged.
- New `POST /api/convert`: send a document (PDF, Word, Excel, PowerPoint, OpenDocument, EPUB, email, HTML) or a public web address and get its text as Markdown. No account needed, and nothing is published.
- Add `?as=markdown` to a BrewPage link to read a published page, site page or document as Markdown; `dl=1` downloads it. It does not work on your own domain.
- `GET /api/limits` adds `convert`: whether conversion works now, whether it takes web addresses, the largest document and the accepted extensions.
- Notification settings have a new group `telegram` for the messages your page's server code sends, and `telegramState` says whether they can reach you. Each run of the server code lists its messages in `notices` with their delivery.

## Page data packages 0.3.0 — Messages in Telegram and by email

- `bp.notify.owner` in `lambda.js` takes `channels`: `["telegram", "email"]` or one of them. On BrewPage your text then reaches you there too, besides the notice on the site.
- `npx brewpage-data dev` checks `channels` as BrewPage does and shows them with each notice in the terminal and in the viewer. Nothing is sent from your machine.
- On BrewPage many messages in an hour arrive as one summary; `dev` shows each one on its own.
- The TypeScript types now include `bp.lambda(name, body)`, the page's call to its server code, and the error codes it can answer.
- Version 0.2.1 refuses `channels`, so update before you use it. Code without `channels` works as before.

## MCP 3.12.3 — Security updates

- The libraries inside the server are up to date again, with fixes for the security problems known in them: in the Windows part, in reading page titles and in the web library.
- Publishing with a title no longer fails when the page holds certain damaged characters.
- The Page data guide your AI app reads matches the current one on BrewPage again.
- The local server now needs Node.js 20.19 or newer; before it was 20.

## API contract 2.134.4 — 2026-12-23

- Synced from the live contract of brewpage-app release v2.134.4 (source `c1c9ac7fa2053291ed235c19f7862b6fc9d56a7e`, the tag). 86 paths and 117 operations, unchanged; Page data host 17 operations, unchanged.
- The description of `GET /galleries` now says that the list is refreshed in the background; it named a cache of about two hours before. Parameters and answers are unchanged.

## MCP 3.12.2 — Sites of up to 300 files

- Your AI app can publish and update a site of up to 300 files in one call, the same limit as on BrewPage itself. It was 200.
- The sign-in hint names every way to sign in: Google, GitHub, Telegram or email.
- The npm page is short again: setup, tools and running your own server. The reference of the 2.x tools moved to the docs site.

## API contract 2.133.4 — 2026-12-22

- Synced from the live contract of brewpage-app release v2.133.4 (source `133fcc6ee87a81a9615203ba7c9f3928a4ba1fcf`, the tag). 86 paths and 117 operations, unchanged; Page data host 17 operations, unchanged.
- Resolving a link (`GET /api/links/resolve`) to a public page or site that is not ready yet answers the same `503` with `code` `PUBLICATION_OPENS_SOON` and `Retry-After: 15`: it opens in about a minute, so send the same request again then. It answered `404` before.
- The contract now lists this `503` on all nine reads that can answer it: page, page source, page settings, site, site file, link resolve, owner check and both short links.

## API contract 2.133.0 — 2026-12-22

- Synced from the integration-tested contract of brewpage-app release v2.133.0 (source `d7cd76cb90fe49f21d37dfd29cc03bd3c08957bb`, the tag), clean tree. 86 paths and 117 operations, unchanged; Page data host 17 operations.
- A public page or site that is not ready yet answers `503` with `code` `PUBLICATION_OPENS_SOON` and `Retry-After: 15`: it opens in about a minute, so read it again then. It answered `410` before; `410` now means it is gone.
- `422` `OBFUSCATED_CODE_NOT_ALLOWED` says what to do next: for a page, try again later and write to info@brewpage.app if it is refused again; for server code, send readable source.
- When `POST /api/html` or `POST /api/files` reaches its limit, the `429` message adds that many files can go up as one site: a ZIP with an `index.html`.
- Connecting a domain that isn't registered yet (`400` `DOMAIN_NOT_REGISTERED`) now also names a free option: a brewpage.app link name for a public page in your profile.

## MCP 3.12.1 — Clear answers when a page is gone or needs its owner

- When a link does not open or a page was deleted, your AI app gets a clear answer instead of an error, with the same explanation as before.
- When a change needs the page's owner token, management link or your account, the answer says so plainly instead of reporting an error.
- One sign-in now also covers Page data and custom domains, so your AI app no longer asks again the first time it reads visitor answers or connects a domain.
- The local server stays fast over long sessions on Node.js 20 and 22.

## MCP 3.12.0 — Clear answers when a page is gone or needs its owner

- Not published to npm; its changes ship in 3.12.1.
- When a link does not open or a page was deleted, your AI app gets a clear answer instead of an error, with the same explanation as before.
- When a change needs the page's owner token, management link or your account, the answer says so plainly instead of reporting an error.
- One sign-in now also covers Page data and custom domains, so your AI app no longer asks again the first time it reads visitor answers or connects a domain.

## API contract 2.131.22 — 2026-12-21

- Synced from the integration-tested contract of brewpage-app release v2.131.22 (source `6daf45b53bbd1a3178e636ee2a41eb450afe81c8`, the tag), clean tree. 86 paths and 117 operations, unchanged; Page data host 17 operations.
- To remove your own publication, send `POST /api/reports` with `category` `cannot_delete` and `reporterEmail`, plus details proving it is yours; other categories never remove a page on an authorship claim, and a request without an email is not accepted.

## MCP 3.11.0 — Videos up to 50 MiB with your account

- Connect your BrewPage account in your AI app and ask it to publish a video from a link: one video can now be up to 50 MiB. Without an account it is up to 20 MiB, as before.
- When a file is too big, the answer says which limit applies and how to get the higher one; when its source is too slow, the answer says that too.
- When BrewPage is busy with other large uploads, the answer says that nothing was saved and when to try again.
- Memory is released as soon as a call ends.

## API contract 2.130.0 — 2026-12-15

- Synced from the integration-tested contract of brewpage-app release v2.130.0 (source `04e8e2151b5092c5dbb747ea4e3f24343be3c498`, the tag), clean tree. 86 paths and 117 operations, unchanged; Page data host 17 operations.
- One video on `POST /api/files` and `PUT /api/files/{ns}/{id}` can be up to 50 MiB with an `X-Owner-Token` in a free profile, 20 MiB without an account; all videos in 24 hours up to 256 MiB per account, 64 MiB per IP without one.
- `files` of `GET /api/limits` adds `accountMaxVideoBytes`, `maxVideoBytesPerDay` and `accountMaxVideoBytesPerDay`.
- A video over the limit answers `413` with `code` `VIDEO_TOO_LARGE` (it was `400`), with `accountUrl` when a free account raises the limit; a file upload request over its size limit answers `413` without a `code`. Partner-key calls keep 20 MiB and `400`.

## MCP 3.10.0 — More apps can sign in

- More AI apps, such as Mistral Vibe, can now sign in to your BrewPage account: connect them to `https://brewpage.app/mcp/account`.
- The Gemini CLI extension now uses the hosted server; if you signed in with the old local login, run `/mcp auth brewpage` once.

## MCP 3.9.2 — A title no longer stops your page

- When your assistant sends a title along with a page that has none of its own, the page is now published, and the answer says how to name it.
- A title that differs from the one inside your page still stops before publishing, with a clear way to continue.

## MCP 3.9.1 — Plainer answers in some AI apps

- In some AI apps, such as Claude, every answer, notice and error now simply says what happened, what is accepted and what is private.
- Guides, your pages and the other apps are unchanged.

## MCP 3.9.0 — Link-only pages from some AI apps

- Pages published from some AI apps, such as Claude, open only by their link until you connect a BrewPage account.
- Connect your account in the app to list a page publicly.
- The local server is unchanged.

## MCP 3.8.2 — Better insight into where assistants get stuck

- The hosted server can now tell separate assistants apart in its logs without keeping any address, browser or token, so we can find and fix the steps where they fail.
- Tools, answers and the local server are unchanged.

## MCP 3.8.1 — Clearer answers from your assistant

- If your local server has a default owner token, the assistant now uses it instead of asking you for one.
- Reading a page's source no longer risks copying a helper note into the page when it is published again.
- Assistants that read only the structured part of an answer now get every safety and next-step note, with no private values in it.

## MCP 3.8.0 — Any BrewPage link just works

- Give your assistant any BrewPage address, whether a subdomain, a named link or your own domain, and it reads the page the way your browser opens it. No owner token needed to read.
- Changing or deleting still needs your account or the page's owner token; a link alone never manages a page.
- When a link does not open, the assistant now says so plainly instead of guessing other addresses.
- Fewer dead ends when the assistant mixes up a link, a page id or the management link: it now works out what you meant.

## MCP 3.7.0 — Run your own copy of the server

- You can now run your own copy of the BrewPage MCP server, for example on a Yandex Cloud VM: one container, a ready compose file, and it publishes to brewpage.app as before.
- Sign your own copy in to your BrewPage profile with a link: open it, check the code and press Allow. Typing the code on another device or pasting a Publish token works too.
- An access token keeps your copy private to your own assistants.
- Nothing changes for the hosted server at https://brewpage.app/mcp or for local installs.

## MCP 3.6.1 — Listing and reading work on the first try

- Asking for a list without signing in or giving an owner token now shows the public gallery, with a note that your own publications need an account or token.
- A management link alone now reads the page's content, as it already did for settings and statistics.

## MCP 3.6.0 — No more random private namespaces

- Publishing without a namespace no longer makes up a new random private namespace for each page: BrewPage chooses it, and the result tells you which one. Such pages stay private: unlisted, opened only by their link.

## API contract 2.122.0 — 2026-12-11

- Synced from the integration-tested contract of brewpage-app release v2.122.0 (source `54e948bb57544500ce111036c1cd100a99bf5c55`, the tag), clean tree. 86 paths and 117 operations, unchanged; Page data host 17 operations.
- Platform stats totals and views (`GET /api/stats`: `createdToday`, `totalCreated`, `viewsToday`, `totalViews`) count pages, files, sites and one-time secrets; KV entries and JSON documents appear only in their own breakdown rows. Field names are unchanged.
- "Today" in the stats is the calendar day in the `tz` zone (UTC by default), not the last 24 hours.

## API contract 2.109.0 — 2026-12-03

- Synced from the integration-tested contract of brewpage-app release v2.109.0 (source `ef7ebc3d793df5318f19b5580ebcf4cee159436a`, the tag), clean tree. 85 paths and 116 operations, unchanged; Page data host 17 operations.
- The public gallery can be filtered by card type: `GET /api/gallery?type=image` lists only images, and `type` works together with the `q` title search. An unknown type answers 400.

## API contract 2.105.0 — 2026-12-03

- Synced from the integration-tested contract of brewpage-app release v2.105.0 (source `ff9953f325d9b584b5d3799207577d17645270b5`, the tag), clean tree. 85 paths and 116 operations, unchanged; Page data host 17 operations.
- The API description no longer says the MCP server picks a generated private namespace: a create without `ns` stays private and the answer names its namespace.

## API contract 2.100.1 — 2026-12-02

- Synced from the integration-tested contract of brewpage-app release v2.100.1 (source `c2c6e2aa6a35a4eac01556f38ff79ae535a74de1`, the tag), clean tree. 85 paths and 116 operations, unchanged; Page data host 17 operations.
- Gallery promo chips can name `lambda`: the template runs Brew Lambda server code. The template catalogue adds `riddle-lock` and `wedding-guestbook`.

## API contract 2.98.0 — 2026-12-02

- Synced from the integration-tested contract of brewpage-app release v2.98.0 (source `b89c5e75fb78255608dac2cdcf20d0f30b4803bd`, the tag), clean tree. 85 paths and 116 operations; Page data host 17 operations.
- Your HTML page or site can have its own server code: one file, `lambda.js`, that runs on BrewPage and never in the browser. Send it as `lambda` when you publish, with your profile's token; an update with only `lambda` changes just the code.
- Read the code, its switches, counters and run history, and switch it off: `GET` and `PATCH /api/{ns}/{id}/lambda`, older runs at `/lambda/runs`.
- The page calls its own endpoints with `bp.lambda(name, body)`: the Page data host API documents `POST /_bp/lambda/v1/{name}`.
- A create answer says whether its Page data settings were stored (`stateApplied`), gallery items show which pages run server code, and a message your page's code sends you arrives as a notice with its text.
- Platform stats now count comments, Page data saves and server code runs.

## MCP 3.5.1 — Server code arrives exactly as written

- Server code sent with a site now arrives byte for byte, line endings included, and when code needs a free profile the next step is one `update_publication` with `lambda`, never a second publish.

## Page data packages 0.2.1 — 2026-12-02

- `npx brewpage-data publish` now keeps your `lambda.js` byte for byte, and `dev` warns about settings BrewPage would ignore.

## MCP 3.5.0 — Server code for pages

- Assistants can now add server code to your pages and sites: a small `lambda.js` that runs on BrewPage, for example to confirm a booking. It needs your free BrewPage profile.
- `publish` and `update_publication` take it as `lambda`; an update with only `lambda` changes just the code, and `null` removes it.
- `read_publication` with `view: "lambda"` shows the code, its switches and recent runs with their logs; `publication_settings` with `lambda` switches it off or on.
- `get_guide` with `topic: "lambda"` gives the assistant the short recipe to read first.
- Local installations can pin `brewpage-mcp@3.5.0`. The remote endpoint is `https://brewpage.app/mcp`. The 13 tool names are unchanged and existing calls keep their arguments.

## Page data packages 0.2.0 — 2026-12-02

- Run a page's server code (`lambda.js`) on your own machine before publishing: `npx brewpage-data dev ./site` opens the page locally, and a viewer shows saved entries, comments, owner notices and each run.
- The viewer lets you act as a visitor, a signed-in visitor or the owner, and send test calls to your endpoints.
- `dev --live <link>` reads a published page's real data without changing it.
- `npx brewpage-data publish ./site` publishes the folder in one step; the next run updates the same page. Server code needs your free BrewPage profile.
- Needs Node 22 or newer.

## MCP 3.4.1 — Sign-in recommended, one consent

- BrewPage still works without signing in. Signing in is now recommended, so the pages you publish land in your BrewPage account: open them on any device and in every signed-in client. Steps for each client: https://brewpage.app/integrations#mcp-sign-in
- One consent covers publishing, your publication list and account status. Page data, domain and account changes still ask for their permission when first used, and that consent keeps the permissions you already gave.
- On macOS, `npx -y brewpage-mcp@3.4.1 login` asks for that same set by default. `--scope` flags still replace it, so list every permission you want.
- When you have not signed in, the account status answer says publishing works now, that signing in is recommended, and how to start it in your client.
- Local installations can pin `brewpage-mcp@3.4.1`. The remote endpoint is `https://brewpage.app/mcp`. The 13 tool names are unchanged and existing calls keep their arguments.

## API contract 2.96.0 — 2026-12-01

- Synced from the integration-tested contract of brewpage-app release v2.96.0 (source `e91a4059ce5ba800b72b7152add73b96ae5c015f`, the tag), clean tree. 83 paths and 113 operations, unchanged.
- `pageDataHint` (owner Page data settings read and `GET /api/publications` items) can now also be `relay`: the page sends what visitors enter to an outside service, and Page data would keep it on BrewPage.

## API contract 2.94.2 — 2026-12-01

- Synced from the integration-tested contract of brewpage-app release v2.94.2 (source `6a11794a5549a68ea86c596dc7d25b0bd76c671c`, the tag), clean tree. 83 paths and 113 operations, unchanged.
- Report a publication (`POST /api/reports`): `reporterEmail` stays optional, but is required when `category` is `cannot_delete` (deletion request). Without a valid email the answer is 400 `EMAIL_REQUIRED`: "An email is required for deletion requests so we can confirm and reply."

## API contract 2.92.0 — 2026-11-30

- Synced from the integration-tested contract of brewpage-app release v2.92.0 (source `c173a79d6b3a9086c43e86170396589475e4f726`, the tag), clean tree. 83 paths and 113 operations, unchanged.
- The API description now says no API key is needed and that signing in to the remote MCP server at https://brewpage.app/mcp is optional and recommended (it used to say "no auth").

## API contract 2.91.0 — 2026-11-29

- Synced from the integration-tested contract of brewpage-app release v2.91.0 (source `38f4ad92373dc873fac93b523063b7e057ff24eb`, the tag), clean tree. 83 paths and 113 operations, unchanged.
- Gallery promo chips can name `file-uploads` and `comments`. Custom-domain routes say what to do when the token is in no profile: sign in, add the token, repeat.
- The template catalogue (`GET /api/templates`) now offers a blog post template.

## API contract 2.88.1 — 2026-11-28

- Synced from the integration-tested contract of brewpage-app release v2.88.1 (source `ec68b99ff97539ff6b0d6fb9fab141d27fd5adfa`, the tag), clean tree. 83 paths and 113 operations, unchanged.
- Gallery items (`GET /api/gallery`), promo items (`GET /api/gallery/promo`) and your publication list (`GET /api/publications`) show `comments`: how many comments a publication has, deleted ones excluded, 0 when none.

## MCP 3.4.0 — Choose who can comment

- Pages, sites, files and JSON can now get comments from people. `publication_settings` with `comments` chooses who may comment: `off`, `signed_in` (people signed in to BrewPage) or `everyone`; `comments: null` tells you the current choice and the comment count.
- Only your BrewPage account changes it: connect BrewPage in the client, or use an owner token added to your profile. A management link only reads it, and the answer says where to change it.
- `notifications` shows new comments on your publications and can turn that group off.
- The Page data guide mentions lists only signed-in visitors write to (`"write":"accounts"`).
- Local installations can pin `brewpage-mcp@3.4.0`. The remote endpoint is `https://brewpage.app/mcp`. The 13 tool names are unchanged and existing calls keep their arguments.

## Page data packages 0.1.2 — 2026-11-28

- The types cover visitor sign-in on a page: `identity`, `saved`, `accountOffer`, `claim`, `onIdentity`, `signIn`, `signOut`, `claimAnonymous`, and the error code `account_required`. No change to how the wrappers work.

## API contract 2.88.0 — 2026-11-28

- Synced from the integration-tested contract of brewpage-app release v2.88.0 (source `913a25ed483d5013437e164271091d49d5539ef3`, the tag), clean tree. 83 paths and 113 operations (was 82 and 111).
- Comments: `GET /api/publications/{type}/{ns}/{id}/discussion` (`getCommentMode`, owner token or management key) reads who can comment (`off`, `signed_in`, `everyone`), whether these credentials can change it (`locked`) and the comment count. `PUT` (`setCommentMode`, an owner token) sets it; only account credentials change it, a management key or a page token no profile holds gets the current value and the notice `comments-need-account`. Outside a profile the mode is fixed: public pages everyone, private ones off (`comments-need-profile`).
- Page data: a list can take writes only from visitors signed in to BrewPage (`write: "accounts"`), and `accountOffer: false` hides the offer to sign in on the page. A page or site without Page data names what would help it in `pageDataHint` (`form`, `local` or `game`) on the owner list and the Page data settings; a create may say the same in a `page-data-hint-*` notice.
- Notifications add the type `comments_new` and the settings group `comments` (new comments on your publications).
- The Page data host document adds sign-in for visitors: start, finish with the one-time code, sign out, and move guest entries to the account (`/_bp/state/v1/_account`, 16 operations on 11 paths). The status read adds `identity`, `saved`, `accountOffer` and `claim`; a list for signed-in visitors refuses others with `STATE_ACCOUNT_REQUIRED`.
- MCP: `publication_settings` takes `comments` (`off`, `signed_in`, `everyone`; `null` reports it; only the owning account changes it, a management link only reports it) and `notifications` the `comments` group in brewpage-mcp 3.4.0. The brewpage-data types add the sign-in members of the SDK.

## API contract 2.87.0 — 2026-11-28

- Synced from the integration-tested contract of brewpage-app release v2.87.0 (source `a406f4a651f7f2334484d5247c5af34e3db8b92f`, the tag), clean tree. 82 paths and 111 operations, unchanged.
- Custom domains are never paused: BrewPage keeps checking a pending domain on its own, at least about hourly, and turns it on once the records are right. The check route only speeds this up. `nextCheckAt` is always the next automatic check; `CHECK_PAUSED` appears only on older rows and the next automatic check replaces it.
- Notifications add the type `domain_setup`: a custom domain still not set up a day after adding, with the records still to change.
- `LINK_NAME_PUBLIC_ONLY` names the next step: make the publication public first, then set the name on the new id.
- The Page data host document changes only its version. MCP 3.3.1 is unchanged.

## API contract 2.80.4 — 2026-11-23

- Synced from the integration-tested contract of brewpage-app release v2.80.4 (source `8e206ea27ab5196933d655e5b51f9593d4734165`, the tag), clean tree. 82 paths and 111 operations (was 81 and 110).
- Delete a notification: `DELETE /api/profile/notifications/{id}` (`deleteNotification`, owner token of a profile) removes one notice from the profile's list and answers the unread count, also when nothing was deleted. The notice is shown again when something new happens on the same item; activity stays.
- The Page data host document changes only its version. MCP 3.3.1 is unchanged.

## MCP 3.3.1 — The account link works as an address

- Read, delete and settings now accept the account management link the tool returns when BrewPage is connected (`https://account.brewpage.app/p/...`), for secrets and for pages, sites and files alike. It acts like the same call by kind and id.
- Without a connected account, such a link is refused with what to do: connect BrewPage in the client, or use the private manage link or owner token.
- A link that is neither now gets a clearer hint that shows the private manage link shape for every kind, secrets included.
- Local installations can pin `brewpage-mcp@3.3.1`. The remote endpoint is `https://brewpage.app/mcp`. Tool names and arguments are unchanged.

## MCP 3.3.0 — Secrets you own

- A one-time secret now needs a short title: the recipient sees it before opening, so never put the secret in it. Add your own note and tags if you like; only you see them.
- Send a key file instead of text: with `filename` (for example `id_ed25519`, `server.pem` or `.env`) the recipient downloads the text as that file. Scripts, programs and archives are refused.
- The secret is yours like a publication: the result gives its owner token and private manage link, or the account page when BrewPage is connected. `list_publications` shows your secrets, `read_publication` when they were opened, `publication_settings` changes title, note or tags, and `delete_publication` stops a link at once. None of them shows the secret itself.
- `notifications` lists the new secret notices: opened, expired and deleted.
- The API reference attached to this release is contract 2.80.0.
- Local installations can pin `brewpage-mcp@3.3.0`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions, except that a secret now needs `title`.

## API contract 2.80.0 — 2026-11-22

- Synced from the integration-tested contract of brewpage-app release v2.80.0 (source `8045d5e514fd180070caf642cade2c05d00500a6`, the tag), clean tree. 81 paths and 110 operations (was 79 and 105).
- One-time secrets are owned and private: `POST /api/secrets` takes an optional `X-Owner-Token`, requires `title`, accepts `note`, `tags`, `kind` (`text` or `file`) and `keyCheck`, and answers `ref`, `ownerToken` and a private `manageUrl`. Status and reveal answer only live secrets; every ended one is 410 `SECRET_GONE`. New owner operations by `ref`: `listSecrets`, `getSecret`, `updateSecret`, `burnSecret`, `deleteSecret`.
- `GET /api/publications` adds `secretCounts` on the first page; notifications add `secret_opened`, `secret_expired` and `secret_deleted`.
- The Page data host document changes only its version.

## MCP 3.2.1 — Knowing who saved what

- The Page data guide (`get_guide` topic `page-data`) now says that an entry's `visitor` label is not unique: to know who saved what, the page asks a name once, keeps it and saves it in every entry. The name is what the visitor typed.
- The API reference attached to this release is contract 2.79.0.
- Local installations can pin `brewpage-mcp@3.2.1`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions.

## API contract 2.79.0 — 2026-11-22

- Synced from the integration-tested contract of brewpage-app release v2.79.0 (source `db2807d876a0d2b14c94986f7357a6322e9dbcbf`, the tag), clean tree. 79 paths and 105 operations, unchanged.
- `makePublic` (`POST /api/{type}/{ns}/{id}/public`): the former private link now leads to the new public link for 30 days instead of stopping at once. Still give the user the new `link` and `manageUrl`.
- Notifications add the types `page_link_changed` (a page was made public or private, got a new link, or its link name was set or removed), `page_deleted` (the owner deleted a page) and `page_extended` (activity: a page is kept longer).
- No path, operation, parameter, field or error code change. The Page data host document changes only its version. MCP 3.2.0 is unchanged: `notifications` returns the new types as BrewPage sends them.

## MCP 3.2.0 — One-time secrets and private tags

- Ask the assistant to share a password or key, and `publish` with `kind: "secret"` returns a one-time link that stops working after it is opened (up to 10 openings, from 1 hour to 30 days). The text is encrypted before it leaves the MCP server and the key stays in the link; the assistant itself still sees the text you give it.
- Label your publications with private tags: `publication_settings` sets them and `list_publications` finds publications by tag. Only you see them.
- Notifications now include takedown and restore notices and custom-domain status changes.
- A settings change that sets a link name together with Page data rules or tags on a connected account is now confirmed correctly.
- The API reference attached to this release is contract 2.78.0.
- Local installations can pin `brewpage-mcp@3.2.0`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions.

## API contract 2.78.0 — 2026-11-22

- Synced from the integration-tested contract of brewpage-app release v2.78.0 (source `1bed91a42afe40556a9187de4b2cf0fe67fb7a3e`, the tag), clean tree. 79 paths and 105 operations (was 74 and 99).
- One-time secrets (new tag): `POST /api/secrets` stores text encrypted in the client (AES-GCM-256) for 1 to 10 views and 1h, 1d, 7d or 30d; share `https://brewpage.app/secret/{id}#{key}` with the key only in the fragment. `GET /api/secrets/{id}` reads its state without spending a view; `POST /api/secrets/{id}/reveal` spends one. No account or owner token.
- Private tags on profile publications: `GET /api/publications` takes `tag` and lists each item's `tags`; `GET`/`POST /api/publications/{type}/{ns}/{id}/tags` read and replace them (up to 10, 1-32 characters, saved lowercase; `TAGS_INVALID`, `TAGS_TOO_MANY`); `GET /api/publications/tags` lists your tags for autocomplete.
- Notifications add the types `page_taken_down`, `page_restored`, `domain_problem`, `domain_paused`, `domain_active`, `domain_lost` and `domain_released`, and the link relations `domain` and `terms`.
- The Page data host document changes only its version.

## MCP 3.1.3 — Newer templates and app packages in the guides

- Asked for flashcards, a habit tracker, a to-do planner or a movie club, the assistant now finds BrewPage's ready templates: `get_guide` names them next to forms, polls, quizzes and games.
- The Page data guide (`get_guide` topic `page-data`) now covers the `brewpage-data` npm package for apps built with React, Vue, Svelte, Angular or web components: the same calls, keep the state.js tag, publish the build as a site.
- The API reference attached to this release includes BrewPage news in profile notifications (contract 2.75.0).
- Dependencies refreshed.
- Local installations can pin `brewpage-mcp@3.1.3`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions.

## API contract 2.75.0 — 2026-11-22

- Synced from the integration-tested contract of brewpage-app release v2.75.0 (source `bf767b26e42bf20643f884ca7a7563f02db21516`, the tag), clean tree. 74 paths and 99 operations, unchanged.
- Profile notifications (`GET /api/profile/notifications`) can now carry BrewPage news: `type` `news`, a notice with `group` null and `message` = its headline. The new optional `news` object (`NotificationNews`) holds `title`, `text` (plain text) and optional `html` (safe HTML: paragraphs, line breaks, bold, italic, code, lists and https links).
- A news item's button is a link with `rel` `action`, any https `url` and the new optional `label` (button text). Other links carry no label.
- No path, operation, parameter or error code change. Telegram sign-in stays on the account site, outside this contract, like Google and GitHub sign-in.
- The Page data host document changes only its version. The MCP server is unchanged: `notifications` returns news items as BrewPage sends them.

## MCP 3.1.2 — API reference with link names

- The public API reference now documents readable link names: setting, changing or removing a link name on a public page, site or file, and the `linkName` field in publishing answers.
- The MCP tools are unchanged from 3.1.1: `publish` still returns your private owner token and manage link after publishing without an account.
- Local installations can pin `brewpage-mcp@3.1.2`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions.

## API contract 2.73.0 — 2026-11-21

- Synced from the integration-tested contract of brewpage-app release v2.73.0 (source `797f6222917dc76d0619b5b384519c7703a8e4d5`, backend sources identical to the tag), clean tree. 74 paths and 99 operations (73 and 98 before).
- New `setLinkName` (`POST /api/{type}/{ns}/{id}/link-name`, owner token, a free BrewPage profile): set, change or remove a readable link name on a public page, site or file (6-20 lowercase letters, digits and hyphens, at least one letter; at most 3 per publication over its life).
- `POST /api/html`, `/api/sites` and `/api/files` take an optional `linkName` query parameter. Publication answers carry optional `linkName` (null = the random link); owner hosting reads add `linkNamesLeft`; `GET /api/limits` adds `linkNames`.
- New error codes `LINK_NAME_INVALID`, `LINK_NAME_NEEDS_ACCOUNT`, `LINK_NAME_UNAVAILABLE`, `LINK_NAME_PUBLIC_ONLY`, `LINK_NAME_LIMIT`; 429 `LINK_NAME_LIMITED` and `LINK_NAME_PAUSED` (wait `Retry-After`; `ErrorResponse.level` 1-4).
- The Page data host document changes only its version. The MCP server is unchanged.

## API contract 2.65.0 — 2026-11-20

- Synced from the live contract of brewpage-app release v2.65.0 (source `cd2d39fb8c6aef317879cc6df2756ee848623886`), clean tree. 73 paths and 98 operations (72 and 97 before).
- New `makePublic` (`POST /api/{type}/{ns}/{id}/public`, no body, owner token or management key): a private publication gets a new public link and the private link stops working. The answer is the same as `makePrivate`; give the user the new `link` and `manageUrl`. 409 `NOT_PRIVATE`, `PUBLIC_COPY_EXISTS` or `MOVE_UNAVAILABLE`; 429 `ROTATE_LIMITED` (at most 3 link changes a day).
- `makePrivate` is no longer one-way: a publication made private can be made public again with `makePublic`.
- No other path, field or code change. The MCP server is unchanged.

## MCP 3.1.1 — Owner link after publishing

- Publishing through MCP without an account now also returns your private owner token and manage link in the result data assistants read, so the assistant can hand them to you and you can edit or delete the page later. Some clients, including Claude Code, show the assistant only that data.
- Nothing new is issued: a reused owner token is never repeated, and account publishing still returns only the sign-in management link.
- Includes everything from 3.1.0: readable link names on `publish` and `publication_settings`, and the `make_public` action.
- Local installations can pin `brewpage-mcp@3.1.1`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions.

## MCP 3.1.0 — Link names

- `publish` takes `linkName` for a readable public link on a page, site or file; `publication_settings` sets, changes or removes it (`linkName`, `null` removes it). A link name needs a free BrewPage profile; the receipt says when it was not set and what to do next.
- `publication_settings` gains the `make_public` action: a publication made private can be made public again, with a new public link.
- Local installations can pin `brewpage-mcp@3.1.0`. The remote endpoint is `https://brewpage.app/mcp`. Tool names are unchanged and existing calls keep their original arguments and permissions.

## MCP 3.0.1 — Tool annotations

- The 13 compact tools explicitly identify read-only, potentially destructive and open-world operations for clients that use these hints. Publishing can replace existing owner-authorized content.
- Local installations can pin `brewpage-mcp@3.0.1`. The remote endpoint is `https://brewpage.app/mcp`. Existing calls continue to use their original arguments and permissions.

## MCP 3.0.0 — Agent publishing

- The usual tool list has 13 operations for publishing and managing HTML, sites, files, JSON and key-value stores. Existing clients can keep calling the previous tools, including earlier aliases.
- Use a BrewPage account connection to publish under the account and manage its publications. Anonymous publishing and existing owner credentials are still supported. On macOS, `npx -y brewpage-mcp@3.0.0 login` connects a local client through browser consent.
- Compact MCP publishing preserves supplied HTML source by default. When replacing a site with the compact tool, send the complete bundle and its entry file.
- Existing HTML-only integrations can keep their original `publish_html` discovery and permissions. Local installations use `brewpage-mcp@3.0.0`; the remote endpoint is `https://brewpage.app/mcp`.

## API contract 2.56.0 — 2026-11-17

- Exported from brewpage-app source `67955c348a50a77d646362cba301d48e618ba8e2` (brewpage-app release v2.56.0), clean tree. 72 paths and 97 operations (70 and 95 before).
- `GET /api/sitemap.xml` and `GET /api/sitemap-index.xml` now answer the same sitemap index, listing three sitemaps: BrewPage's own pages, public publications and preview images.
- New `GET /api/sitemap-pages.xml` (operation `sitemapPages`, no credentials): BrewPage's own pages, such as home, guides, comparisons, templates and the llms files.
- New `GET /api/sitemap-publications.xml` (operation `sitemapPublications`, no credentials): public publications at their primary link, with `lastmod` = last content change when known.
- No other path, field or code change. `brewpage-mcp` 2.1.2 works with this contract as it is.

## MCP 2.1.2 — 2026-11-17

- The remote server `https://brewpage.app/mcp` now passes MCP directory connection checks that read its first answer as a stream: one sentence of the connect instructions was reworded, with the same meaning.
- The same 25 tools, no argument change. Install pins are `brewpage-mcp@2.1.2`; the remote server needs no change on your side.

## MCP 2.1.1 — 2026-11-17

- After publishing a page that saves what visitors enter, the assistant tells you where the answers appear: the Data tab of the page's management link.
- When a page cannot save yet, the assistant now knows the fix: it turns Page data on for a page that has the saving script, or adds the saving script to a page that has Page data on but never loads it.
- The listing texts on npm and the MCP registry now say that pages can save visitor answers (forms, polls). The same 25 tools; install pins are `brewpage-mcp@2.1.1`, and the remote server `https://brewpage.app/mcp` needs no change on your side.

## MCP 2.1.0 — 2026-11-16

- Asked for a form, poll, quiz, RSVP, guestbook or game, the assistant now starts from one of BrewPage's ready, tested templates. The guide has a new topic, `get_guide` topic `templates`: find the right template with `GET https://brewpage.app/api/templates?q=<a few words>`, change its source as you ask, and publish your own copy at the template's `publishUrl` (`POST /api/html?template=<slug>`) with the template's `state`.
- The text follows the Templates section of BrewPage's `llms-full.txt`, and the server's connect instructions point to it. The same 25 tools, contract 2.47.0. Install pins are `brewpage-mcp@2.1.0`; the remote server `https://brewpage.app/mcp` needs no change on your side.

## API contract 2.47.0 — 2026-11-16

- Exported from brewpage-app source `78148eb3c105135c8a5f043fda368a6c81933a16` (brewpage-app release v2.47.0; v2.47.1 changed no backend code), clean tree. 70 paths and 95 operations (69 and 94 before).
- New tag `Templates`: `GET /api/templates` (operation `templates`, no credentials) finds the right official template for a request. `q` takes a few English words (`wedding rsvp`) and returns the best matches, at most 3 (`matched: true`); without `q`, or when nothing matches, every template comes back (`matched: false`). Each item gives the HTML source (`sourceUrl`), a live example (`demoUrl`), the template's page (`pageUrl`), what it saves (`data`), the `state` its copy needs, `publishUrl` and `copies`, the number of pages made from it; `publish` is one recipe for publishing a copy.
- `POST /api/html` takes `template=<slug>`: the page is a copy of that official template and counts as one more copy. Each item's `publishUrl` already carries it.
- `copies` on `GET /api/gallery/promo` template items (`GalleryPromoItem`): pages made from that template; absent for videos.
- `pageDataPages` on `GET /api/stats` (`StatsResponse`): pages and sites published with Page data so far.
- `brewpage-mcp` 2.0.0 works with this contract as it is.

## MCP 2.0.0 — 2026-11-16

- A shorter tool list: 25 tools instead of 32, each described in a sentence. An assistant reads far less before its first call.
- One tool per job. `publish_html` publishes a page (`content`) or a whole static site (`files`), and `update_html` replaces either. `get_page` reads a page, a JSON document or a KV value (`type`). `set_publication` changes the settings of a publication in one call: list or unlist it, hide the badge, rename it, and two things that had no tool before: set or remove a password and keep the publication longer.
- Nothing breaks. The eight names that left the list (`publish_site`, `republish_site`, `get_json`, `get_kv`, `set_visibility`, `set_badge`, `set_title`, `update_hosting`) are still callable with their old arguments; the answer ends with one note naming the current tool. Move saved prompts, allow-lists and per-tool approvals to the current names when convenient: an old name is removed only in a later major version, after it has gone unused for three months in a row.
- Page data: the assistant can now show the files visitors uploaded to a page (`get_page_data` with `include: "files"`), read poll totals in one call (`countBy`), sort entries by last change, delete uploaded files (`fileIds`) and clear a whole list (`all: true`). The overview shows files next to entries and names the route that downloads a list as CSV. The guide (`get_guide` topic `page-data`) follows BrewPage's Browser SDK text and now covers file uploads.
- Clearer answers: after publishing, the assistant hands you the page link and the management link (private: whoever has it can edit or delete the page); every failed call says what went wrong and names the next step in a `Next:` line; long content is read in parts. `publish_file` takes a password and a TTL.
- BrewPage counts the server's API calls by its `User-Agent` (version and transport: `brewpage-mcp/2.0.0 (stdio)` for the local server, `(remote)` for the hosted one) and nothing else. Contract 2.43.0. Install pins are `brewpage-mcp@2.0.0`; the remote server `https://brewpage.app/mcp` needs no change on your side.

## Page data packages 0.1.1 — 2026-11-16

- No change to the package itself. From this version on, `brewpage-data` is published straight from this repository's GitHub workflow, with npm provenance that shows which commit built it.

## Page data packages 0.1.0 — 2026-11-16

- New npm package `brewpage-data`: a typed loader for BrewPage Page data with React, Vue, Svelte, Angular and custom-element wrappers, so a page built with a framework saves and reads what visitors enter without hand-written calls.
- One install line, one import per framework; a small guestbook example in `packages/data/examples/guestbook` shows the whole flow.

## API contract 2.43.0 — 2026-11-16

- Exported from brewpage-app source `f207ce0e490fe35ea3b131541ed70c2fa91c5106` (brewpage-app release v2.43.0), clean tree. 69 paths and 94 operations (61 and 83 before).
- Page data, 6 -> 10 operations. The author reads the files visitors uploaded: `listPageDataFiles` (`GET /api/{ns}/{id}/state/{col}/_files`), `downloadPageDataFile` and `deletePageDataFile` (`GET`, `DELETE /api/{ns}/{id}/state/{col}/_files/{fileId}`), and the totals of a list in one call: `readPageDataTotals` (`GET /api/{ns}/{id}/state/{col}/_stats`, `countBy` counts a choice field). Same access as the rest of the tag: `X-Owner-Token` or `X-Manage-Key`.
- Page data answers count files: usage and every list add `files` and `fileBytes`; the delete by time removes entries and files, and `deleted` counts both.
- New tag `Notifications`, 7 operations under `/api/profile/notifications`, with an owner token added to a BrewPage profile: list notifications, count unread, mark read, read and change the settings, read and set a page's new-entry switch.
- The visitor side of Page data has its own OpenAPI document, "BrewPage Page data host API": `openapi/page-data-host.json` and `.yaml`, served at https://kochetkov-ma.github.io/brewpage-openapi/page-data-host.json, 8 paths and 12 operations under `/_bp/state/v1` on the page's own address. It is what the page's script (`bp.state()`) calls; the main contract still lists no `/_bp/` path and its `Page data` tag names the document.
- `node scripts/sync-openapi.mjs <backend export public.json>` imports both documents of one export; `node scripts/verify-openapi.mjs` checks both.
- `brewpage-mcp` 2.0.0 uses the new Page data routes.

## API contract 2.41.0 — 2026-11-15

- Exported from brewpage-app source `30f1765fa9919c65bd1058f698795f4dbfd03119` (brewpage-app release v2.41.0), clean tree. 61 paths and 83 operations, unchanged. brewpage-app v2.40.x carried no contract change.
- Every custom-domain object names its next step: `DomainItem` (the domain answers and `customDomain` on publish) adds `nextStep`, a required string in plain English with the exact routes of this domain. Follow it and relay it to the user. `setPublicationDomain` and `customDomain` descriptions point to it.
- 409 `NOT_ELIGIBLE` `reason` `EXPIRED`: an expired publication cannot come back; attach the custom domain to another publication (it no longer says "extend it").
- `brewpage-mcp` 1.23.1 works with this contract as it is.

## API contract 2.39.0 — 2026-11-15

- Exported from brewpage-app source `0a5697b237804361d62e73655e913b83ae7c0ff4` (brewpage-app release v2.39.0), clean tree. 61 paths and 83 operations, unchanged. brewpage-app v2.37.x and v2.38.x carried no contract change.
- The examples above and below the public gallery are drawn on every page load: each item of `GET /api/gallery/promo` (`GalleryPromoItem`) adds `weight`, an integer of at least 1, its relative chance of being shown. `slots` is this period's default set and gives the block shape: cards per block and the slot that holds a video.
- `brewpage-mcp` 1.23.1 works with this contract as it is.

## MCP 1.23.1 — 2026-11-15

- A page that shows totals (a poll, a counter) now updates them right after the visitor's own save. The Page data guide (`get_guide` topic `page-data`) follows BrewPage's Browser SDK text and uses `onStats` for the totals: the page shows them at once and again after each of its own saves, where a plain `stats()` read can lag a save by up to 30 s.
- The same thirty-two tools, contract 2.36.0. `User-Agent: brewpage-mcp/1.23.1`; pins bumped.

## MCP 1.23.0 — 2026-11-14

- A page that saves what visitors enter can now be tried before it is published. The Page data guide (`get_guide` topic `page-data`) follows BrewPage's new Browser SDK text: build, try locally, publish. Opened from disk or from localhost the page runs in a local preview: entries stay in that browser, nothing is sent, and the same file works unchanged once published with `state`.
- The guide also covers the owner view: a part of the page only its owner sees, with every visitor's entries and a remove action (`s.role`, `s.onRole`, `list({all: true})`, `removeById`). `?bp-local=owner` shows it in the local preview.
- Custom domains: a domain that is not registered yet gets its next step (buy it from a registrar first, or check the spelling); the next steps for an expired publication and for one that is not on its own subdomain match the server, and the problem texts follow the site.
- `ttlDays` reads as the API does: whole days, a default applies when omitted. The same thirty-two tools, contract 2.36.0. `User-Agent: brewpage-mcp/1.23.0`; pins bumped.

## API contract 2.36.0 — 2026-11-14

- Exported from brewpage-app source `a97fe688ad21ca34ac3811f5eb6487eed84839aa` (brewpage-app release v2.36.0), clean tree. 61 paths and 83 operations, unchanged.
- `ownerView` in a Page data list's settings is accepted for compatibility and stored as sent; it has no effect. The page's owner view needs no setting.
- `brewpage-mcp` 1.22.0 works with this contract as it is.

## API contract 2.35.0 — 2026-11-14

- Exported from brewpage-app source `46ff9a9bd5c4a0b4f455e81e584b82c6cd3144ff` (brewpage-app release v2.35.0), clean tree. 61 paths and 83 operations, unchanged. brewpage-app v2.32.x to v2.34.x carried no contract change.
- Connecting a domain that isn't registered yet now gets a clear answer: 400 `DOMAIN_NOT_REGISTERED` on `setPublicationDomain`, `addDomain` and `attachDomain`. Buy the domain from a registrar first, then connect it.
- Publishing with `domain` on `POST /api/html` or `POST /api/sites` still creates the publication and adds notice `domain-not-registered`.
- MCP (next release): the domain tools and `publish_html`/`publish_site` name the next step for this case: buy the domain first, or check its spelling. `brewpage-mcp` 1.22.0 works with this contract as it is.

## API contract 2.31.0 — 2026-11-14

- Exported from brewpage-app source `8e0b1c537de3f41f2efb60b25b04efa68b4431c7` (brewpage-app release v2.31.0), clean tree. 61 paths and 83 operations, unchanged. brewpage-app v2.30.x carried no contract change.
- `ttl` on the create routes (`POST /api/html`, `/api/sites`, `/api/files`, `/api/json`, `/api/kv`) states the strict contract: TTL in days, up to 30 days without an account, up to 90 with a free profile (send its `X-Owner-Token`); a default applies when `ttl` is omitted. Accepts whole days: 15, 15d, 15 days.
- `ttl` on `PUT /api/files/{ns}/{id}` and `PUT /api/sites/{ns}/{id}`: not part of the update contract; updates keep the original expiry.
- Hand-written texts (README, docs site, wiki, `llms.txt`, Gemini context, MCP README) use the same wording. The `ttlDays` description in `mcp-server/src/tools.ts` follows it and ships with the next MCP release; `brewpage-mcp` 1.22.0 works with this contract as it is.

## API contract 2.29.0 — 2026-11-13

- Exported from brewpage-app source `d88ea66897e37d2acc0979a6ad34ef79348ea710` (brewpage-app release v2.29.0), clean tree. 61 paths and 83 operations, unchanged. Custom-domain texts and declarations only: no path, parameter, field or code added or renamed.
- Connecting a custom domain reads as one flow: create the DNS `records[]`, call the check route once, then read the domain (`GET /api/publications/{type}/{ns}/{id}/domain` or `GET /api/domains/{hostname}`) until `status` is `active`. BrewPage keeps checking on its own (`nextCheckAt`); check again only after changing DNS. The `Custom Domains` tag, `setPublicationDomain`, `addDomain`, `DomainItem` and the `domain` parameter of `POST /api/html` and `POST /api/sites` all say so.
- Each refusal names its next step. 403 `DOMAIN_NEEDS_ACCOUNT`: sign in at https://account.brewpage.app/tokens, press Add existing token, paste the owner token, then set the domain again. 409 `DOMAIN_PROFILE_AMBIGUOUS`: set the domain with a profile token of the profile that should hold it. 409 `DOMAIN_SUSPENDED` and `suspended`: write to info@brewpage.app. 409 `NOT_ELIGIBLE` `reason`: `OWNERSHIP` (add the publication's owner token to the profile), `RETIRED` (set the domain on a live publication), `EXPIRED` (extend it or attach another publication), `MODE` (set the domain on it again). The texts say profile where they said account.
- Records and statuses: a CAA row is added where your existing CAA records are; the apex A value can be absent for a few minutes, then create the optional ALIAS row or read the domain again later. `lost` and `graceEndsAt` say the domain is served until that time and then disconnected unless the records are restored; `DOMAIN_TAKEN` says to use another hostname or write to info@brewpage.app. `provider` adds `dnspod`.
- Declarations: `DomainRecord` `type` and `state`, `AttachDomainRequest` `type` and the `status` of `PublicationDomain` and `HostingCustomDomain` list their values as enums, the same values the descriptions named; the request fields `hostname` (`SetDomainRequest`, `AddDomainRequest`) and `type`, `ns`, `id` (`AttachDomainRequest`) are declared as strings.
- The MCP server is unchanged: `brewpage-mcp` 1.22.0 works with this contract as it is.

## MCP 1.22.0 — 2026-11-12

- Custom domains are easier to finish with an assistant. It now tells you the one thing only you can do: sign in at https://account.brewpage.app/tokens, press Add existing token and paste the owner token it gives you; a profile token works at once.
- The assistant gives you the exact DNS records to create (keep your mail records; at Cloudflare set Proxy status to DNS only), checks once after you created them and then just reads the status until the domain is live, usually within 30 minutes. If something blocks it, the result names the fix.
- `list_domains` can read one custom domain by page (`type`, `namespace`, `id`) or by `hostname`, without a new DNS check; with no address it lists the profile as before. `get_guide` has a second topic, `custom-domain`. The same thirty-two tools, contract 2.28.0. `User-Agent: brewpage-mcp/1.22.0`; pins bumped.

## API contract 2.28.0 — 2026-11-12

- Exported from brewpage-app source `5dd0622bdc7777e287a5ad7401e2d05713399ff5` (brewpage-app release v2.28.0), clean tree. 61 paths and 83 operations, unchanged. No path, field or code changed.
- Page data lists can be read by last change: `order` of `GET /api/{ns}/{id}/state/{col}` adds `-updatedAt` and `updatedAt`.
- Custom domains: `problem` adds `DOMAIN_NOT_REGISTERED` (the domain does not exist yet: register it with a domain registrar, then create the records). `setPublicationDomain` and `addDomain` say that the answer for a new hostname already carries it and that the first automatic DNS check runs about 15 minutes later (`nextCheckAt`).

## MCP 1.21.0 — 2026-11-12

- The hosted server at `https://brewpage.app/mcp` now counts how it is used: calls per tool, how many come from Claude, ChatGPT and other clients, and how many different clients use it each day. The counts stay on our own monitoring; no addresses, page content or tool inputs are kept.
- Nothing changes for you: the same thirty-two tools and inputs, contract 2.27.0, and the local `npx` server works as before. `User-Agent: brewpage-mcp/1.21.0`; pins bumped.

## MCP 1.20.0 — 2026-11-12

- Two new tools. `make_private` turns a public page into a private one in one step: it gets a new private link and the public link stops working; views and stats stay. It is one-way, and the assistant gives you the new link and the management link.
- `set_badge` hides or shows the BrewPage badge on a page of your profile, up to 5 hidden. The profile is free: sign in at https://account.brewpage.app.
- `set_visibility` now reads as list or unlist; inputs unchanged. The assistant is told not to hide the badge in page code and to use `set_badge` instead. Thirty-two tools. Contract 2.27.0. `User-Agent: brewpage-mcp/1.20.0`; pins bumped.

## API contract 2.27.0 — 2026-11-12

- Exported from brewpage-app source `c2dca2ec2891aea7eab9b9bcae32b8f1ccba8c4c` (brewpage-app release v2.27.0), clean tree. 61 paths and 83 operations (were 59 and 81).
- New `setBadge` (`POST /api/{type}/{ns}/{id}/badge`, body `{hidden}`): hide or show the BrewPage badge on a publication of a profile, up to 5 hidden per profile. Answer `BadgeResponse` `{hidden, used, limit, notices}`; a sixth hide answers 409 `BADGE_HIDDEN_LIMIT` with `used` and `limit`; without a profile the answer carries the notice `badge-hide-needs-profile`. Items of `GET /api/publications` add `badgeHidden`.
- New `makePrivate` (`POST /api/{type}/{ns}/{id}/private`): a public publication gets a new private link, the public link answers 410; one-way. The answer has the new `link`, `namespace`, `id` and `manageUrl`; a custom domain on the page is detached (notice `private-domain-detached`). A publication outside `public` answers 409 `NOT_PUBLIC`. `GET /api/sites/{ns}/{id}` declares 410 for a public site that was deleted or expired, like the other reads.
- Wording: `setVisibility`, `visibilityUrl`, `visibilityNotice` and `listable` say list or unlist instead of hide or show; no path, field or code renamed. The API description states the badge rule: HTML pages and sites show a small BrewPage badge, and page code must not hide or alter it.

## API contract 2.26.0 — 2026-11-12

- Exported from brewpage-app source `db3b11c66720e109b072e221acfbcd0bfaad61e2` (for brewpage-app release v2.26.0), clean tree. 59 paths and 81 operations, unchanged. One field added: no path, parameter or code changed.
- Gallery items show what a page offers: `GET /api/gallery` items (`GalleryItem`) add `chips`, a list of `page-data` (the page saves what visitors enter) and `custom-domain` (the page has its own domain), in that order; empty when none. Default and `mine=true` answers both carry it.
- The MCP server is unchanged: `brewpage-mcp` 1.19.1 works with this contract as it is (`search_gallery` prints the answer as sent).

## API contract 2.25.0 — 2026-11-12

- Exported from brewpage-app source `af8fac789007583b502bfa00e3ef76c00c5db1dd` (brewpage-app release v2.25.0), clean tree. 59 paths and 81 operations, unchanged. One declaration tightened: no path, parameter, field or code changed.
- File upload answers always include `listed` and `listable`: the `POST /api/files` answer (`FileUploadResponse`) now declares both as required, like the HTML create and update answers and the file update answer. The server already sent both on every upload, so clients and code generators can read them without a presence check.
- The MCP server is unchanged: `brewpage-mcp` 1.19.1 works with this contract as it is.

## API contract 2.24.0 — 2026-11-12

- Exported from brewpage-app source `7b85cd2c3c8a012a9620fe9db1ec3d477598e9ed` (brewpage-app release v2.24.0), clean tree. 59 paths and 81 operations, unchanged. Additions and wording only: no path, parameter or code changed.
- New `listable` (boolean) tells a client whether a publication can appear in the gallery at all. `false` means it is never listed whatever the namespace (JSON and KV, JSON pages, HTML and JSON files), so Hide and Show do not apply to it. Always present on HTML create and update answers, file update answers and the items of `GET /api/publications`; also declared on the file upload answer, the hosting read and the `mine=true` items of `GET /api/gallery`.
- Items of `GET /api/publications` add an optional `pageData` (`PublicationPageData`: `docs` = stored entries, `usedPercent` = share of the quota in use, 0 to 100) for a page or site with page data turned on.
- Descriptions say the same in words: `visibilityNotice` names JSON pages and JSON and HTML files among the publications that are public by link and not listed, and `GET /api/gallery` states that key-value and JSON stores, JSON pages and files, and HTML files kept as source are never listed.
- The MCP server is unchanged: `brewpage-mcp` 1.19.1 works with this contract as it is.

## MCP 1.19.1 — 2026-11-12

- The package page on npm now shows the current setup guide: one remote MCP server, `https://brewpage.app/mcp`, comes first, with steps for Claude and ChatGPT and nothing to install. The local `npx` server stays as the fallback for clients that only start local servers. The global install instructions are gone.
- Nothing changes in the server: the same thirty tools and inputs, contract 2.22.0. `User-Agent: brewpage-mcp/1.19.1`; pins bumped.

## MCP 1.19.0 — 2026-11-11

- Page data: a published page can now save what its visitors enter, such as form answers, a guestbook, votes, scores or game progress, with no backend of your own. Ask the assistant for such a page: it reads the new `get_guide`, writes the page and publishes it with `state` (`publish_html`, `publish_site`; `update_html` and `republish_site` take it too). Each visitor sees only their own entries unless you make a list shared; you read everything in the Data tab behind the management link. The page gets its own address `https://<label>.brewpage.app`; saving also works on its custom domain. Per page: 1 MB and 5,000 entries; 10 MB and 20,000 entries for a page in a profile.
- New tools for the saved entries: `get_page_data` reads the settings or one list's entries, `set_page_data` writes author entries such as today's menu, `configure_page_data` changes who can read a list and its limits, `delete_page_data` removes entries by id or by time range. They take the owner token, or the page's management link alone as `manageUrl`, so a later chat needs only that link.
- After publishing, the assistant gives you the page link and the management link, keeps the owner token and shows it on request. Thirty tools. Contract 2.22.0. `User-Agent: brewpage-mcp/1.19.0`; pins bumped.

## API contract 2.22.0 — 2026-11-11

- Exported from brewpage-app source `a211a9a84f96759a00d4bfa483c152da55a8ebbc` (brewpage-app release v2.22.0), clean tree. 59 paths and 81 operations (were 54 and 74). Additions only: no existing path, field or code changed.
- New tag `Page data` (6 operations): what visitors saved on your HTML page or site. Auth: `X-Owner-Token`, or `X-Manage-Key` (the key of the management link). `GET /api/{ns}/{id}/state` (`readPageDataSettings`: the settings in effect, each list's entry count and size, quota tier and usage; `declared: false` while page data is not turned on), `PATCH /api/{ns}/{id}/state` (`changePageDataSettings`: the whole settings object; `{}` turns page data on with the defaults, `null` turns it off and keeps the entries), `GET /api/{ns}/{id}/state/{col}` (`listPageDataEntries`: `{items, next}` with `order`, `limit`, `cursor`; `format=csv` streams the whole list), `PUT /api/{ns}/{id}/state/{col}/{key}` (`writePageDataEntry`: an author entry, any one JSON value; optional `If-Match`), `DELETE /api/{ns}/{id}/state/{col}/docs/{docId}` (`deletePageDataEntry`) and `DELETE /api/{ns}/{id}/state/{col}` (`deletePageDataRange`: `after` and/or `before`, both exclusive, at least one); deletes answer `{deleted}`. Visitors save through the page script `https://brewpage.app/js/state.js`, not through this API.
- `state` on create and update: an optional member of the JSON body of `POST /api/html` and `PUT /api/html/{ns}/{id}`, an optional form field (JSON text) on `POST /api/sites` and `PUT /api/sites/{ns}/{id}`. `{}` turns page data on with the defaults, and the page gets its own address `https://<label>.brewpage.app` (`deliveryModeReason` `policy:state-declared`). An update changes only the lists it names; `null` on an update turns page data off and keeps the entries. Each visitor reads and writes only their own entries unless a list is shared; the author reads them all.
- Schemas: `StateSettings`, `StateSettingsRequest`, `StateListSettings`, `StateListSettingsRequest`, `StateConfigResponse` (`declared`, `tier` = `anonymous` or `account`, `caps`, `usage`, `alert`, `collections`, `config`, `notices`), `StateCollectionUsage`, `StateAmount`, `StateEntry` (`key`, `id`, `visitor`, `version`, `sizeBytes`, `createdAt`, `updatedAt`, `value`), `StateListResponse`, `StateWriteResponse`, `StateDeleteResponse`. Codes: 400 `STATE_INVALID`, 404 `STATE_UNAVAILABLE`, `STATE_NOT_FOUND`, 409 `STATE_MODE_WIDENING`, `STATE_CONFLICT`, 413 `STATE_TOO_LARGE`, `STATE_QUOTA`. New optional `ErrorResponse.siteKey` and `ErrorResponse.challengeUrl`.
- New `getPromo` (`GET /api/gallery/promo`, tag `Gallery`, no credentials): BrewPage's own example publications pinned above and below the public gallery, as `GalleryPromoResponse` (`captions`, `period`, `slots`, `items`, `sectionUrl`).

## API contract 2.21.8 — 2026-11-11

- Exported from brewpage-app source `3bfec094181e9258ec6e6779ee021a2602ecebce` (brewpage-app release v2.21.8), clean tree. 54 paths and 74 operations. Description only: no path, field or code changed.
- `POST /api/files`: the file upload response tells clients that JSON files are not listed in the gallery (notice `json-file-not-listed` for a JSON file in the public namespace) and that JSON data belongs in `/api/json`.

## API contract 2.21.6 — 2026-11-11

- Exported from brewpage-app source `6b1292b1be72a4eced943be7b159b762c682706f` (brewpage-app release v2.21.6), clean tree. 54 paths and 74 operations.
- Every operation now states how it is accessed. The 13 operations that need no credentials (reports, previews, galleries, stats, sitemaps, IndexNow key, `GET /api/owner-token`, `GET /api/namespace/random`) declare anonymous access `security: [{}]`, so API catalogs and code generators import the spec without security warnings. No path, field, code or behaviour changed.

## MCP 1.18.1 — 2026-11-10

- After publishing, the assistant gives you the management link together with the page link, so you can edit or delete the publication later. The publish result says so next to `MANAGE LINK (private)`: anyone who has that link can edit or delete the publication, so it is never posted publicly. Text only: no tool or input change. Twenty-five tools. Contract 2.20.5. `User-Agent: brewpage-mcp/1.18.1`; pins bumped.

## API contract 2.20.5 — 2026-11-10

- Exported from brewpage-app source `890210aa30b8f5f05bfd61fe9519bae8c8884b10` (ships with backend v2.20.5), clean tree. 54 paths and 74 operations. Description only: no path, field or code changed.
- `manageUrl` on create answers (HTML, file, site, JSON, KV) is described as the management link: give it to the user with the link; it is private, never post it publicly. `ownerToken`: keep it, send it as `X-Owner-Token` on later publishes and updates, show it to the user on request. The API description says the same.

## MCP 1.18.0 — 2026-11-10

- Custom domains: put one HTML page or one site on a domain you own, such as `www.example.com` or `example.com`. Free, 5 per profile; the owner token must be in a BrewPage profile (free sign-in at account.brewpage.app). New tools: `set_domain` connects the domain and returns the DNS records to create at your DNS provider; `check_domain` checks DNS and reports the status (`pending_dns`, `verifying`, `active`); `list_domains` lists the profile's domains; `remove_domain` removes one and frees its slot. `publish_html` and `publish_site` take an optional `domain`. HTTPS is issued automatically and the BrewPage link keeps working. Twenty-five tools. Contract 2.19.0. `User-Agent: brewpage-mcp/1.18.0`; pins bumped.

## API contract 2.19.0 — 2026-11-10

- Exported from brewpage-app source `b123c7e6834ef77c2dcdbb47d6446f9086a3640e` (brewpage-app release v2.19.0), clean tree. 54 paths and 74 operations. Additions only: nothing existing changed.
- New tag `Custom Domains` (11 operations): show one HTML page (format `html`, no password) or one site on a hostname you own, such as `www.example.com` or `example.com`. Free with a BrewPage profile, 5 per profile. By publication, with an owner token held by a profile: `GET`, `PUT`, `DELETE /api/publications/{type}/{ns}/{id}/domain` (`getPublicationDomain`; `setPublicationDomain` body `{"hostname"}`, 201 added, 200 moved or unchanged; `removePublicationDomain` 204) and `POST …/domain/check` (`checkPublicationDomain`); `type` = `html` or `site`. By hostname, with an admin token of the profile: `GET`, `POST /api/domains` (`listDomains` `{limit, used, items}`, `addDomain`), `GET`, `DELETE /api/domains/{hostname}` (`getDomain`, `removeDomain`), `POST /api/domains/{hostname}/check` (`checkDomain`), `PUT`, `DELETE /api/domains/{hostname}/attachment` (`attachDomain` body `{type, ns, id}`, `detachDomain`).
- Answers are `DomainItem`: `status` `pending_dns` -> `verifying` -> `active` (`lost` when DNS changes later), `problem`, `records[]` (`DomainRecord`: `type`, `name`, `host`, `value`, `state`, `optional`), `serving`, `url`, `attachedTo`. Create exactly the listed records at your DNS provider (TXT `_brewpage.<host>` plus CNAME to `domains.brewpage.app`; a root domain takes the A record shown, or ALIAS), then call check until `status` is `active`. HTTPS is issued automatically and the BrewPage link keeps working.
- `POST /api/html` and `POST /api/sites` take an optional `domain` (query parameter or form field). The publication is always created; the answer carries `customDomain` (`DomainItem`), or one notice says why the domain was not set: `domain-needs-account`, `domain-limit-reached`, `domain-not-eligible`, `domain-invalid`, `domain-profile-ambiguous` or `domain-unavailable`. Updates answer `domain-ignored`.
- New optional fields: `customDomains` (`enabled`, `limit`, `used`) on `GET /api/limits`, `GET /api/publications` and the hosting read; `customDomain` on publication list items and the hosting read; `ErrorResponse.used` and `ErrorResponse.reason`. Codes: 400 `INVALID_HOSTNAME`, `DOMAIN_NOT_ALLOWED`; 403 `DOMAIN_NEEDS_ACCOUNT`; 404 `DOMAIN_NOT_FOUND`; 409 `NOT_ELIGIBLE` with `reason`, `DOMAIN_LIMIT` with `limit` and `used`; 429 `DOMAIN_CHECK_TOO_SOON` with `Retry-After`.

## MCP 1.17.0 — 2026-11-09

- New tool `set_title`: rename an HTML page or site you own. The title shows in the gallery, your profile, search and link cards, and stays when you republish; an empty title brings back the one from the page. Needs the owner token in a BrewPage profile (free sign-in at account.brewpage.app). Twenty-one tools. Contract 2.16.0. `User-Agent: brewpage-mcp/1.17.0`; pins bumped.

## API contract 2.16.0 — 2026-11-09

- Exported from brewpage-app source `203465e62aa24c0414953a078fe22c0f3290a2ab` (branch `feat/owner-title-views-help-perf`, ships with backend v2.16.0), clean tree. 48 paths and 63 operations.
- New `setTitle` (`POST /api/{type}/{ns}/{id}/title`, `type` = `html` or `sites`): owners whose token is in a profile rename a page or site; body `TitleRequest` `{"title"}` (1-200 characters, one line; empty restores the title from the content; omitted reports it), answer `TitleResponse` `{"title","custom"}` plus optional `notices`. The owner title survives republish. Errors: 400 `TITLE_INVALID`, 403 (also when no profile owns the publication), 404, 409 `OLD_PUBLICATION_READ_ONLY`, 429, 503. `ErrorResponse.code` lists `TITLE_INVALID`; `info.contact` adds `info@brewpage.app`.

## MCP 1.16.10 — 2026-11-05

- `publish_html`, `publish_file` and `update_html` texts state the format order: `format`, known file name extension, then for files the source's Content-Type, then the content, otherwise a plain file. `publish_file`: HTML and Markdown become pages in any namespace. `update_html`: a whole HTML document makes a Markdown page an HTML page. No input or HTTP change. Contract 2.10.2. `User-Agent: brewpage-mcp/1.16.10`; pins bumped.

## API contract 2.10.3 — 2026-11-05

- Exported from brewpage-app source `cd297c3138e1100f4eefa399b3c2f9f51ab33151` (tag `v2.10.3`), clean tree. 47 paths and 62 operations.
- `POST /api/files` states the whole order: `format`, known extension, a specific declared part type (`text/html`, `text/markdown`, `application/json`, `text/csv`), a content guess, otherwise an inert file; notice `file-format-applied` for a code format chosen by `format` or the declared type. File upload/update results name `markdown-file-as-page` and `file-format-applied`. `GET /api/html/{ns}/{id}` declares `dl` (`1`/`true`): page source or code content as an attachment named after its stored format.

## API contract 2.10.2 (re-export) — 2026-11-05

- Re-exported from brewpage-app source `35f8fbef4c9cfdc9df58642dbbbe845b94d2c857` (tag `v2.10.2`), clean tree; the earlier 2.10.2 snapshot predated the tagged file changes. 47 paths and 62 operations.
- `POST /api/files`: HTML and Markdown become pages in any namespace, with or without a password; `format`, then known extension, then declared part type, then content. `POST` and `PUT /api/files` add `format`; `PUT` over a file row makes it a page at the same address. `GET /api/files` does not list such pages (`GET /api/publications` does). `PUT /api/html` with `format` omitted keeps the stored format, except a whole HTML document makes a Markdown page an HTML page. Notices `markdown-file-as-page`, `charset-guessed`, `html-file-as-source`.

## API contract 2.10.2 — 2026-11-05

- API contract version 2.10.2 is the backend-generated public snapshot exported from brewpage-app source `1d9a15a82f2e80eaf9bb973fea9f5d1ad82836a3` (`main`, ships with backend v2.10.2), clean tree.
- `StatsResponse` (`GET /api/stats`): `accountsToday` and `totalAccounts` exclude deleted accounts; `totalAccounts` is the current count, no longer all-time. Description only: 47 paths and 62 operations; MCP unchanged.

## MCP 1.16.9 — 2026-11-05

- A publish result without an owner token (`result.extras.isOwner` false) prints a neutral line: no owner token returned, so this call cannot edit or delete it; nothing is said about other owners. Contract 2.9.6. `User-Agent: brewpage-mcp/1.16.9`; pins bumped.

## API contract 2.9.6 — 2026-11-05

- API contract version 2.9.6 is the backend-generated public snapshot exported from brewpage-app source `79723936d1aa8d05525d5fe75a9b75afd8ae0d1b` (branch `fix/site-repost-keeps-content`, ships with backend v2.9.6), clean tree.
- `PublicationResult` enums drop `warned` (code) and `created_warned` (action): such creates answer as an ordinary `success`/`created`. `ownerToken`, `manageUrl` and `visibilityUrl` are absent when `result.extras.isOwner` is false. 47 paths and 62 operations.

## MCP 1.16.8 — 2026-11-02

- Local (stdio) `publish_file` source downloads send the identifying User-Agent, like every BrewPage call (was the Node default). No tool or contract change. `User-Agent: brewpage-mcp/1.16.8`; pins bumped.

## MCP 1.16.7 — 2026-11-01

- Owner tools answer a 404 `WRONG_RESOURCE_TYPE` (this id lives under another type) with the server body plus the `resourceUrl` to repeat the write at, instead of the publish-anew hint. Contract 2.8.58. `User-Agent: brewpage-mcp/1.16.7`; pins bumped.

## API contract 2.8.58 — 2026-11-01

- API contract version 2.8.58 is the backend-generated public snapshot exported from brewpage-app source `254ae0d2fba62bf98d62d6765216d1d7f00e7222` (tag `v2.8.58`), clean tree.
- `ErrorResponse` adds optional `resourceUrl` and `code` example `WRONG_RESOURCE_TYPE`: a write to the wrong type route whose id your owner credential owns under another type answers 404 with the full URL of the right route. Additive: 47 paths and 62 operations.

## MCP 1.16.6 — 2026-10-31

- `publish_html`, `publish_file` and `publish_site` descriptions lead with `namespace=public` to be found (gallery + Google, Bing & AI search; omitted: private); the `namespace` input names what to publish publicly (docs, guides, demos, portfolios, reports, landing pages) and the generated `priv-*` default; the private result line says how to be found. Shorter texts, no new facts. Contract 2.8.52. `User-Agent: brewpage-mcp/1.16.6`; pins bumped.

## API contract 2.8.52 — 2026-10-31

- API contract version 2.8.52 is the backend-generated public snapshot exported from brewpage-app source `7c88ec3978d78569d0aaedfc016d002a2c05e531` (`main`, ahead of tag `v2.8.51`; ships with the next backend release), clean tree.
- API description leads with `ns=public` to be found (gallery + Google, Bing & AI search); create `ns` on `/api/html`, `/api/files`, `/api/sites` opens with what to publish publicly. `createUrl` documented on update 404s; site `entry` parameter reordered. Description only: 47 paths and 62 operations.

## MCP 1.16.5 — 2026-10-30

- `update_html` takes optional `tags` (sent as `?tags=a,b`); `update_html` and `republish_site` tags replace the stored tags, `[]` clears them, omitted keeps them. A 429 on any write prints the server's `Retry-After` beside the verbatim body (`retryAfterSeconds`). Contract 2.8.48. `User-Agent: brewpage-mcp/1.16.5`; pins bumped.

## API contract 2.8.48 — 2026-10-30

- API contract version 2.8.48 is the backend-generated public snapshot exported from brewpage-app source `01be2a6fd9962ad2cdbd6dcc1f1612e4db275034` (tag `v2.8.48`), clean tree.
- `PUT /api/html/{ns}/{id}` adds query `tags` and `PUT /api/sites/{ns}/{id}` documents it: sent tags replace the stored ones (empty clears), omitted keeps them. 429 documented on every write route (create, update, delete, owner-token, hosting, access revoke): wait `Retry-After` (= `ErrorResponse.retryAfterSeconds`). Short-link reads `/{ns}/{id}` and `/{ns}/{id}/{sub}` get summaries. Additive: 47 paths and 62 operations.

## MCP 1.16.4 — 2026-10-30

- Owner update tools (`update_html`, `republish_site`, `update_json`, `set_kv`) answer a 404 with the server body plus which publish tool makes a new copy; `delete_resource` relays the 404 unchanged. Contract 2.8.47 (`ErrorResponse.accountUrl` on a write 429 without an account; error bodies are relayed verbatim, so agents see it). `User-Agent: brewpage-mcp/1.16.4`; pins bumped.

## API contract 2.8.47 — 2026-10-30

- API contract version 2.8.47 is the backend-generated public snapshot exported from brewpage-app source `f027fe2d0f985a191a367a4e601cdbbdc9cb035d` (tag `v2.8.47`), clean tree.
- `ErrorResponse` adds optional `accountUrl` (write 429 without an account: free account with higher limits). `PUT /api/json/{ns}/{id}` and `PUT /api/kv/{ns}/{id}/{key}` document 429. Additive: 47 paths and 62 operations.

## MCP 1.16.3 — 2026-10-30

- Create `ownerToken` description: the token from the first create keeps publications under one owner; the owner-token banner adds that it goes as `ownerToken` on later publishes and updates; `publish_site` says static HTML, CSS and JS (incl. built bundles) run in the browser, PHP and other server code never run. Gemini context: save `ownerToken` privately, never in chat. Contract 2.8.45. `User-Agent: brewpage-mcp/1.16.3`; pins bumped.

## API contract 2.8.45 — 2026-10-30

- API contract version 2.8.45 is the backend-generated public snapshot exported from brewpage-app source `33063ca1e6b66078d31a5fc1a3a978628fb59926` (tag `v2.8.45`), clean tree.
- `ownerToken` descriptions in `HtmlUploadResponse`, `FileUploadResponse`, `SiteUploadResponse`, `JsonCreateResponse` and `KvCreateStoreResponse` and the API description: save it privately, send it as `X-Owner-Token` on later publishes and updates. Notice `code` examples add `owner-token-new`. Description only: 47 paths and 62 operations.

## MCP 1.16.2 — 2026-10-30

- `ttlDays` description names the 90-day cap with an owner token in a profile. `User-Agent: brewpage-mcp/1.16.2`; pins bumped.

## API contract 2.8.39 — 2026-10-30

- API contract version 2.8.39 is the backend-generated public snapshot exported from brewpage-app source `c0b2a51c2a6a8288e230f9d907a3e150319fe6c5` (tag `v2.8.39`), clean tree. Version only: no path, operation, parameter or schema change; 47 paths and 62 operations.

## MCP 1.16.1 — 2026-10-30

- `update_html`, `update_json`, `set_kv` and `republish_site` state that BrewPage tokens and manage links must never be in public content, as the create tools do. `User-Agent: brewpage-mcp/1.16.1`; pins bumped.

## API contract 2.8.38 — 2026-10-29

- API contract version 2.8.38 is the backend-generated public snapshot exported from brewpage-app source `e5258ce8acdd3857d605d15db003bcb86ed99094` (tag `v2.8.38`; the backend source of tag `v2.8.37`, which deployed 2.8.36 images), clean tree.
- `GET /api/limits`: `reach` is always sent (`profile` only for an `X-Owner-Token` active in a profile, else `token`, also without a token); `ownerMaxTtlDays` only for a usable token. Notice `code` examples add `credential-published` (token or manage link in public content: remove it, reset it) and drop `manage-link-disabled`. Description only: 47 paths and 62 operations.

## MCP 1.16.0 — 2026-10-29

- `get_limits` accepts optional `ownerToken` (sent as `X-Owner-Token`; default `BREWPAGE_OWNER_TOKEN`, local server only), so remote `/mcp` clients also get `reach` and `ownerMaxTtlDays`. Publish results open with `SECURITY ALERT (credential-published): …` when public content holds a live BrewPage token or manage link. Wording: limits `reach`, local-only env token, MiB. `User-Agent: brewpage-mcp/1.16.0`; pins bumped.

## MCP 1.15.5 — 2026-10-29

- `publish_html` prints `Title: <title>` after `ID:` when the create response carries `title` (contract 2.8.31). `publish_html`, `publish_file`, `publish_json` and `publish_kv` state plain size limits instead of repository defaults. `get_limits` describes the per-type `html`/`json`/`kv`/`files` limits and `profileMaxTtlDays` that `GET /api/limits` returns from the next backend release. `User-Agent: brewpage-mcp/1.15.5`; pins bumped.

## API contract 2.8.36 — 2026-10-29

- API contract version 2.8.36 is the backend-generated public snapshot exported from brewpage-app source `aae0ce5722501863cf58f5cf81aad7e0c6c036d8` (tag `v2.8.36`), clean tree.
- `HtmlUploadResponse`, `FileUploadResponse`, `SiteUploadResponse` add optional owner-only `updated` (true when the upload replaced the owner's stored page or site). `HtmlUploadResponse.title` description adds JSON: root title or name.
- `GET /api/limits`: `LimitsResponse` adds required `html`, `json`, `kv`, `files` (new `HtmlLimitsResponse`, `JsonLimitsResponse`, `KvLimitsResponse`, `FileLimitsResponse`) and `profileMaxTtlDays`; summary and description name every type. Additive: 47 paths and 62 operations.

## API contract 2.8.35 — 2026-10-29

- API contract version 2.8.35 is the backend-generated public snapshot exported from brewpage-app source `bbfaf28c7a36c1e19225eb97014f449836daf82c` (tag `v2.8.35`), clean tree.
- KV `Delete key` description: deleting the last key removes the store. Description only: 47 paths and 62 operations.

## API contract 2.8.32 — 2026-10-29

- API contract version 2.8.32 is the backend-generated public snapshot exported from brewpage-app source `6fd3133b9602d727596faa5eca65988abc29a063` (tag `v2.8.32`), clean tree.
- Create `ttl` query parameter description names the cap for a profile token: 1-30 days, up to 90 with an `X-Owner-Token` in a profile. Description only: 47 paths and 62 operations.

## API contract 2.8.31 — 2026-10-29

- API contract version 2.8.31 is the backend-generated public snapshot exported from brewpage-app source `a83dac9b4e598536ab3a835994d32056e70371fc` (tag `v2.8.31`), clean tree.
- `POST /api/html` response (`HtmlUploadResponse`) adds optional `title`: the stored title (`<title>`, else first heading or text; code formats: filename or a short kind such as `JS snippet`); absent when none. Additive: 47 paths and 62 operations.

## MCP 1.15.4 — 2026-10-29

- `publish_html` title and description name HTML, Markdown, code or JSON and say the server detects the format when it is omitted; `update_html` texts likewise. `User-Agent: brewpage-mcp/1.15.4`; pins bumped.

## MCP 1.15.3 — 2026-10-29

- `publish_html` `format` no longer defaults to `HTML`: omitted, no `format` is sent and the server detects HTML, Markdown, code or JSON (contract 2.8.27, notice `format-detected`); a given value passes through, `html` keeps code/JSON as HTML. `update_html` already omits it (stored format kept). `User-Agent: brewpage-mcp/1.15.3`; pins bumped.

## API contract 2.8.27 — 2026-10-29

- API contract version 2.8.27 is the backend-generated public snapshot exported from brewpage-app source `0ca7bdabc1bd6edeb713f3bd6d7c9f751927b049` (tag `v2.8.27`); `backendDirty: true` only because the tag's stale `PublicOpenApiIntegrationTest` format expectation was patched for the export (main sources unchanged, fix committed upstream).
- `POST /api/html` `format` description: omitted, source code or JSON is saved as its code format (notice `format-detected`). Description only: 47 paths and 62 operations.

## MCP 1.15.2 — 2026-10-29

- `publish_site` and `republish_site` print `Title: <title>` right after `ID:` when the contract 2.8.24 response carries the entry page `title`; nothing when absent. `User-Agent: brewpage-mcp/1.15.2`; pins bumped. No contract change.

## API contract 2.8.24 — 2026-10-29

- API contract version 2.8.24 is the backend-generated public snapshot exported from the clean brewpage-app source `a32a3788e320933e997f980a5c0374e5ed6584fc` (tag `v2.8.24`).
- `POST /api/sites` and `PUT /api/sites/{ns}/{id}` responses add optional `title`: the entry page title (`<title>`, else first heading or text); absent when the entry has none. Additive: 47 paths and 62 operations; MCP unchanged.

## API contract 2.8.16 — 2026-10-28

- API contract version 2.8.16 is the backend-generated public snapshot exported from the clean brewpage-app source `daf06ffe8892d3a6535bdbdf5e3332b526b78781` (tag `v2.8.16`).
- `GET /api/{type}/{ns}/{id}/hosting` adds optional `format`: page format (html, markdown, code formats) or file MIME type; absent for sites, JSON and KV. Additive: 47 paths and 62 operations; MCP unchanged.

## API contract 2.8.10 — 2026-10-28

- API contract version 2.8.10 is the backend-generated public snapshot exported from the clean brewpage-app source `0b9a7a1c60759623eea77d09ce96a91d5a2e47b6` (tag `v2.8.10`).
- `POST /api/files`, `/api/json`, `/api/kv` and `/api/sites` descriptions end their own sentence before the secrets rule; the `Files` tag names the 20 MB video limit. Description only: 47 paths and 62 operations; MCP unchanged.

## API contract 2.8.9 — 2026-10-28

- API contract version 2.8.9 is the backend-generated public snapshot exported from the clean brewpage-app source `aa90d5efb3d40ea003adc0587859efd78658b049` (tag `v2.8.9`).
- `GET /api/html/{ns}/{id}`, `/api/json/{ns}/{id}`, `/api/kv/{ns}/{id}`, `/api/kv/{ns}/{id}/{key}`, `/api/files/{ns}/{id}` and `/api/sites/{ns}/{id}/files/{filePath}` add `410` (`ErrorResponse`): a public publication was deleted or expired. Additive: 47 paths and 62 operations; MCP unchanged.

## MCP 1.15.1 — 2026-10-27

- `publish_site` and `republish_site` texts match contract 2.8.5 PDF/Office errors: 400 = a PDF/Office file unreadable or password-protected (no longer too complex). `User-Agent: brewpage-mcp/1.15.1`; pins bumped. No contract change.

## API contract 2.8.5 — 2026-10-27

- API contract version 2.8.5 is the backend-generated public snapshot exported from the clean brewpage-app source `977108436fecfc053f7a51afb8641182256586a7` (tag `v2.8.5`).
- `GET /api/publications` items (`PublicationListItemResponse`) add required boolean `readOnly`; `GET /api/{type}/{ns}/{id}/hosting` (`HostingReadResponse`) adds optional `readOnly`: an old publication refuses edits, publish a new one. `info.description` adds "Agents: remote MCP at https://brewpage.app/mcp (no auth)." Additive: 47 paths and 62 operations; MCP unchanged.

## MCP 1.15.0 — 2026-10-27

- Supports MCP protocol 2026-07-28 (SDK v2); 2025-era `initialize` clients keep working. `User-Agent: brewpage-mcp/1.15.0`; pins bumped. No contract change.

## API contract 2.8.1 — 2026-10-27

- API contract version 2.8.1 is the backend-generated public snapshot exported from the clean brewpage-app source `d88f5f1d09768ca099cf55aee887bfc6e80efbc7` (tag `v2.8.1`).
- `POST /api/html`, `POST /api/files`, `PUT /api/files/{ns}/{id}`, `POST /api/sites` and `PUT /api/sites/{ns}/{id}`: `400` PDF/Office case now reads unreadable or password-protected (no longer too complex). Description only: 47 paths and 62 operations; MCP unchanged.

## MCP 1.14.5 — 2026-10-27

- `publish_site` and `republish_site` error hints match contract 2.8.0: 400 also covers a PDF/Office file that is unreadable, password-protected or too complex; 503 = busy, retry after `Retry-After` seconds. A failed `publish_html`, `publish_file`, `publish_site` or `republish_site` on 503 prints the `Retry-After` value. `User-Agent: brewpage-mcp/1.14.5`; pins bumped. No contract change.

## API contract 2.8.0 — 2026-10-27

- API contract version 2.8.0 is the backend-generated public snapshot exported from the clean brewpage-app source `8f9900fde0514f7739dd762d658700e5a1a037cb` (tag `v2.8.0`).
- `POST /api/html`, `POST /api/files`, `PUT /api/files/{ns}/{id}`, `POST /api/sites` and `PUT /api/sites/{ns}/{id}`: `400` also covers a PDF/Office file that is unreadable, password-protected or too complex; new `503` (`ErrorResponse`) when busy, retry after `Retry-After` seconds. Sites accept `.docm`, `.xlsm`, `.pptm` (`GET /api/limits`). Additive: 47 paths and 62 operations; MCP unchanged.

## API contract 2.7.0 — 2026-10-27

- API contract version 2.7.0 is the backend-generated public snapshot exported from the clean brewpage-app source `3a96ba73e99fc8778dea6d771d21af0c643c78f4` (tag `v2.7.0`).
- `POST /api/files` and `PUT /api/files/{ns}/{id}` add notice `archive-unverified` for archives (zip, 7z, gz incl. .tar.gz, tar): check contents before opening. `GET /api/files/{ns}/{id}` 200 adds header `X-BrewPage-Notice: archive-unverified` on archives. Additive: 47 paths and 62 operations; `publish_file` prints notices as sent, MCP unchanged.

## API contract 2.6.0 — 2026-10-26

- API contract version 2.6.0 is the backend-generated public snapshot exported from the clean brewpage-app source `12b53e5a749201ea39d6a9e42a3e845f0784cd8e` (tag `v2.6.0`).
- `HtmlUploadResponse` (`POST /api/html`) and `HtmlUpdateResponse` (`PUT /api/html/{ns}/{id}`) add optional `format`: the stored format after auto-detect (`html`, `markdown` or a code format); may differ from the requested one, absent when unknown. Additive: 47 paths and 62 operations; MCP unchanged.

## API contract 2.5.0 — 2026-10-26

- API contract version 2.5.0 is the backend-generated public snapshot exported from the clean brewpage-app source `a6f93bb4d96813dd8adab88554d9c61916c70755` (tag `v2.5.0`).
- `StatsResponse` (`GET /api/stats`) adds nullable `accountsToday` (accounts created today, `tz` day) and `totalAccounts` (all-time). Additive: 47 paths and 62 operations; `get_stats` returns the raw JSON, MCP unchanged.

## MCP 1.14.4 — 2026-10-26

- Remote mode (`dist/http.js`): a request holds its slot until the tool handler settles, not until the socket closes; a client disconnect aborts its backend calls and the `publish_file` download, and each backend call times out after 60 s. Separate light, standard and heavy pools queue a request (before its body is read) for up to 30 s instead of answering 503. Request body cap 8 -> 32 MiB so the largest site fits; run with a 512 MiB container and `--max-old-space-size=192`. `BREWPAGE_SHARED_EGRESS_CIDRS` and the daily-fetched `BREWPAGE_SHARED_EGRESS_LIST_URLS` (e.g. OpenAI connectors) list platform egress that skips per-IP caps and the download budget; malformed CIDRs fail startup. A body must arrive at ~250 KiB/s after 2 s. A client disconnect logs `client_closed`. `User-Agent: brewpage-mcp/1.14.4`; pins bumped. No tool or contract change.

## API contract 2.3.1 / MCP 1.14.3 — 2026-10-26

- API contract version 2.3.1 is the backend-generated public snapshot exported from the clean brewpage-app source `01af63af2f4a1736bf6e1507ce3c9af628b87aa8` (branch `fix/old-409-hint-webvisor`, for backend `v2.3.1`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `ErrorResponse.createUrl`: with `409 OLD_PUBLICATION_READ_ONLY` on every type, the create endpoint in the same namespace (`https://brewpage.app/api/{html|sites|files|json|kv}?ns={ns}`); POST the content there to publish it anew. `republishUrl` (HTML only) is the browser composer. The 409 descriptions on content updates and on password, rotate, manage-key and extend say to publish anew via `createUrl`. Additive: 47 paths and 62 operations.
- MCP 1.14.3: the 409 hint tells the client to POST the content to `createUrl` with the matching publish tool in that namespace (`republishUrl` is browser-only); update tool descriptions mention `createUrl`. `User-Agent: brewpage-mcp/1.14.3`; pins bumped.

## MCP 1.14.2 — 2026-10-26

- MCP Registry: `server.json` lists the remote endpoint `https://brewpage.app/mcp` (`remotes`, `streamable-http`, no auth) beside the npm stdio package, so registry clients can connect by URL. Root `server.json` moves to schema `2025-12-11` like `mcp-server/server.json`. `User-Agent: brewpage-mcp/1.14.2`; pins bumped. No tool or contract change.

## MCP 1.14.1 — 2026-10-26

- Security fix: `namespace`, `id` and `key` are percent-encoded as single path segments in every tool, and empty, `.` and `..` values are refused before any request, so a tool call can no longer reach a backend path outside `/api/<type>/`. Query strings are built with `URLSearchParams`. Valid inputs send the same requests. No contract change.

## MCP 1.14.0 — 2026-10-26

- Stateless Streamable HTTP entry `dist/http.js` (`POST /mcp`, `/healthz`) for the remote server at `https://brewpage.app/mcp`: trusted-proxy client IP forwarding, `Origin` -> 403, SSRF-safe `publish_file` downloads, owner token env refused. The Docker image default stays stdio. `User-Agent: brewpage-mcp/1.14.0` (`(remote)` over HTTP); `server.json` and `gemini-extension.json` stamps bumped. No contract change.
- Release workflow also builds, smoke-tests and pushes `ghcr.io/kochetkov-ma/brewpage-mcp:<version>` (exact tag, before npm publish).

## API contract 2.2.0 — 2026-10-25

- API contract version 2.2.0 is the backend-generated public snapshot exported from the clean brewpage-app source `f486700d7cc6cf6c7f3ea255113c7dd8c0cf3445` (branch `feat/gallery-card-previews`, for backend `v2.2.0`), built on the 2.1.5 wording. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it. Replaces the earlier 2.2.0 snapshot from `1806d1cf13a37c9c027e3ab696cf23a1f3cd288a`.
- `GalleryItem` (`GET /api/gallery`) restores nullable `preview` (`PublicationPreviewResponse`; null while previews are off and on password rows) and nullable `format` (`type=file`: lowercase extension, else null). `PublicationPreviewResponse` adds optional `branded` (true = type card, not a page or content render; absent when false). Additive: 47 paths and 62 operations. No MCP release; `search_gallery` returns the fields as sent.

## API contract 2.1.5 / MCP 1.13.2 — 2026-10-25

- API contract version 2.1.5 mirrors production BrewPage v2.1.5: `https://brewpage.app/api/openapi.json` with `servers` normalized to `https://brewpage.app` exactly as the backend exporter writes it; provenance names the release source `d99fa959b8003fb2db99fd358f935a94fe504076` (tag `v2.1.5`) and its backend source hash. Deterministic YAML and the byte-identical Scalar copy are regenerated with it.
- `ns` on `POST /api/html` and `POST /api/files`: `public` is listed in the gallery and sitemap so Google, Bing and AI search can find and index it, is served on the brewpage.app domain (a page needing its own origin gets a subdomain automatically), and must never hold secrets; omitted = private, unlisted and not indexed, the link still opens. `POST /api/sites`: the same, with "A site always gets its own subdomain." `POST /api/json` and `POST /api/kv`: JSON and KV are never listed or indexed in any namespace. `access`, `listed`, `visibilityNotice` and the create `X-Password` descriptions state the listing plainly.
- `republishUrl` on `409 OLD_PUBLICATION_READ_ONLY` is HTML-only; site, JSON, KV and file 409 descriptions drop it.
- The 2.2.0 snapshot (unreleased branch `feat/gallery-card-previews`) is superseded: `GalleryItem.preview` and `GalleryItem.format` are not served by production and return with backend 2.2.0. 47 paths and 62 operations.
- MCP 1.13.2: `namespace` descriptions follow the per-type `ns` text (HTML/file, site, JSON/KV); private `publish_json`/`publish_kv` results no longer suggest `public` for listing; update tools say old publications were made before 5 October 2026; the 409 hint mentions `republishUrl` only when the server sends it. `User-Agent: brewpage-mcp/1.13.2`; pins bumped.

## MCP 1.13.1 — 2026-10-25

- `update_html`, `republish_site`, `update_json` and `set_kv` say old publications (made before 5 October 2026) answer `409 OLD_PUBLICATION_READ_ONLY`; that failure adds a hint: publish the content anew in the same namespace and give the user the new URL and owner token (`republishUrl` is browser-only); for KV, read all keys with `get_kv` and publish them together. No contract change.

## API contract 2.1.0 — 2026-10-25

- API contract version 2.1.0 identifies the backend-generated public snapshot exported from the clean brewpage-app source `9f7e87fd7f84730ca61da21e423e6cf63fe63a7f` (branch `fix/v2-observability-polish`, released as `v2.1.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `PublicationPreviewResponse` and `GET /preview/{ns}/{id}/{variant}.webp` (`previewWebp`): the `full` variant now exists for every type: page top for pages and sites, else the 1200 px card. Description-only: 47 paths and 62 operations. No MCP release.

## API contract 2.0.1 / MCP 1.13.0 — 2026-10-25

- API contract version 2.0.1 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `03d2f3f9991edf69297b4232c5847f64196bb068` (tag `v2.0.1`; the app took a major version for the owner features). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `access` descriptions add the public JSON/KV wording "Public: anyone with the link. Not listed."
- REST create and list without `ns`: private, notice `namespace-defaulted`. `ns` description: "Namespace. Omitted: private. `public` = gallery & search." Create operations state: "Secrets allowed; likely ones are flagged in notices. For a secret: private namespace + password."
- Create responses add `manageUrl` (private; present only when minted), `listed` and `visibilityUrl`; `access` is the enum `public`, `unlisted`, `protected`; `notices` are advisories about the request or its result.
- New security scheme `ManageKey` (`X-Manage-Key`): owner operations accept the owner token or the management key.
- New operations: `setVisibility`, `setPassword`, `resetManageKey`, `extendPublication`, `rotatePublicationLink`, `replaceFile` (`PUT /api/files/{ns}/{id}`), `hostOwnerCheck`, `bindOwnerToken`, `mintOwnerToken`, `revokeOwnerToken`, `revokeOtherOwnerTokens`, `listPublications`, `getPublicationStats`, `previewWebp` and `ownerPreviewWebp`.
- Old publications are read-only: content writes answer `409 OLD_PUBLICATION_READ_ONLY` with `republishUrl`. KV key name `hosting` is reserved (400). `GET /api/limits` with optional `X-Owner-Token` adds `reach` and `ownerMaxTtlDays`. HTML `/source` and `/settings` failures carry `ErrorResponse`; `/settings` adds `readOnly`. Owner-check schemas name the wire field `isOwner`. `GET /api/publications` (profile token: whole profile; filters `type`, `status`, `q`, `expiring`; cursor; 24 per page) and `.../stats?range&tz`; hosting GET adds `title`, `listed`, `createdAt`, `expiresAt` and, for sites, `fileCount`, and answers `410 PUBLICATION_UNAVAILABLE` to a proven owner of a moderated row; gallery `mine=true` items add `expiresAt`. 47 paths and 62 operations.
- `POST /api/files` (`upload`): when an existing publication is returned (file or HTML-as-page duplicate), `result` = `{code: duplicate, action: merged, extras.isOwner}`; `ownerToken` is optional and omitted when another owner's publication is returned. MCP then prints no owner-token banner.
- MCP 1.13.0: `User-Agent: brewpage-mcp/1.13.0`; optional `BREWPAGE_OWNER_TOKEN` default (named, never printed); `ownerToken` on `publish_html` and `publish_file`; new tools `set_visibility`, `bind_token`, `mint_token` (twenty tools); `delete_resource` deletes sites and encodes path segments; prints `MANAGE LINK (private)`, `VISIBILITY` and `WARNING (code)` lines; an optional account sign-in hint only for a newly minted owner token; wrong-token 403 hint; hf-space pins 1.13.0.

## API contract 1.135.0 — 2026-10-23

- API contract version 1.135.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `1538d1a448ea44679c79aa06942e4176cd6e9d7a` (tag `v1.135.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `POST /api/html` (`create_1`), `PUT /api/html/{ns}/{id}` (`update_1`) and a public HTML file published as a page via `POST /api/files` (`upload`): an `html` page pasted from a chat is repaired. A wrapping ```` ```html ```` fence or chat text around the page is removed (notice `chat-text-removed`); an entity-escaped page is restored to HTML (notice `escaped-html-restored`). Anything else is stored unchanged.
- New optional boolean query parameter `verbatim` on those three operations: `true` stores the bytes exactly as sent, without repair. `GET /api/html/{ns}/{id}/source` returns the page as stored (repaired unless sent with `verbatim=true`). 33 paths and 47 operations. No MCP release.

## API contract 1.134.0 — 2026-10-23

- API contract version 1.134.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `62daf7989d142f2a0a950d7c5179554731d5646c` (tag `v1.134.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `POST /api/files` (`upload`): a UTF-8 `.html`/`.htm` file sent to namespace `public` without a password is published as an HTML page with the same rules and limits as `POST /api/html`; `id`, `link` and `ownerLink` then belong to that page (manage it via `/api/html`), `contentType` is `text/html`, `sizeBytes` is the page size (UTF-8 BOM removed) and the notice `html-file-as-page` names the page link. Any other HTML file is stored as a file and shown as source with the notice `html-file-as-source`. When the same content is already published under another owner, the response returns that page with `X-Existing-Resource: 1` and the notice `existing-page-not-owned`: the returned owner token cannot edit or delete it. `GET /api/files/{ns}/{id}` (`download`) of such a page answers `308` to `/api/html/public/{id}` (query string kept); `DELETE /api/files/{ns}/{id}` deletes the page with the same owner token.
- `POST /api/files`, `POST /api/html` and `POST /api/sites` document `403` with `ErrorResponse` (`Upload refused`); `PUT /api/html/{ns}/{id}` and `PUT /api/sites/{ns}/{id}` describe their `403` as "Missing or wrong owner token, or upload refused".
- `format` on `POST /api/html`: raw reads of `xml` pages answer `text/plain`; downloads keep `text/xml`. Site `entry` (create and republish) takes an `.html`/`.htm` path; a missing or non-HTML entry falls back to `index.html`, else the shallowest HTML file, and is reported in notices. 33 paths and 47 operations. No MCP release.

## API contract 1.133.0 — 2026-10-23

- API contract version 1.133.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `1dcfb6e2911a76df1da11e0d06691bd76ae3319f` (tag `v1.133.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `GET /api/gallery` (`getGallery`) descriptions now match behavior: the public listing covers live pages, files and sites; `q` is a case-insensitive substring search by title (filename for files, id when untitled; no tag search); `mine=true` with `X-Owner-Token` lists all of the caller's live pages, files and sites in any namespace, including password-protected ones, each with its real `namespace` and a `visibility` of my_public, my_public_password or my_private; without the token it returns an empty page. `GalleryItem.type` is a page's stored format (`html`, `markdown` or a code format), `file` or `site`; KV and JSON stores are never listed. Description-only: no path, operation or schema change, 33 paths and 47 operations. No MCP release.

## API contract 1.132.0 — 2026-10-22

- API contract version 1.132.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `4f019a448e3e9d50b1d0be110b922191212c3795` (tag `v1.132.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `POST /api/reports` (`submitReport`) documents `429` (`ErrorResponse`, "Too many reports from this address today"); the response carries `Retry-After`. No other path, operation or schema change since 1.130.0: 33 paths and 47 operations. No MCP release.

## API contract 1.130.0 / MCP 1.12.1 — 2026-10-22

- API contract version 1.130.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `47cb4b776560591ebf134dc3c8bea2251fcdc023` (tag `v1.130.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `info.description` ends with a link to the comparison hub: how BrewPage compares with GitHub Pages, GitHub Gist, Netlify Drop, Cloudflare Drop, Tiiny Host and Static.app (https://brewpage.app/compare). No path, operation or schema change since 1.125.1: 33 paths and 47 operations.
- MCP 1.12.1: the root and package READMEs link the comparison page; the root README states the current seventeen tools. Same tools, tool descriptions, inputs and HTTP behavior.

## API contract 1.125.1 — 2026-10-22

- API contract version 1.125.1 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `e507d2854c7b48a982983045e9e5b6bd4df3f752` (tag `v1.125.1`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `HtmlUploadRequest` gains optional nullable `format` (same values as the `format` query parameter; the body value takes precedence). The only schema change since 1.123.0; backend releases 1.124.x and 1.125.0 carried no public contract change. 33 paths and 47 operations.
- Behaviour without a schema change: `PUT /api/html/{ns}/{id}` ignores a blank body `format`; a JSON object body without `content` (and no non-null content alias) is published as the content itself with the `body-as-content` notice instead of `400`.

Contract-only sync — no MCP version bump (MCP stays 1.12.0; `publish_html` sends `format` as a query parameter, `update_html` omits an empty one), no npm publish, no tag. Docs site auto-redeploys via `.github/workflows/docs.yml` on push to `main`.

## API contract 1.123.0 / MCP 1.12.0 — 2026-10-22

- API contract version 1.123.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `6acc7512c8a6beaed2b52afb4df16a609af3d5d8` (tag `v1.123.0`). Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- Added `GET /api/limits` (`getLimits`, tag `Limits`): user-facing upload limits only, as `LimitsResponse` `{requestMaxBytes, sites}` with `SiteLimitsResponse` `{maxFiles, maxFileBytes, maxTotalBytes, maxArchiveExpansionBytes, maxPathChars, maxPathBytes, maxNameBytes, defaultTtlDays, maxTtlDays, allowedExtensions, skippedFileNames, skippedRootFolders}`; `429` on rate limit. Production defaults: 25 MiB per request, 200 files (was 100), 5 MiB per file, 20 MiB total, 40 MiB ZIP expansion, 380 characters / 900 bytes per path, 200 bytes per name, TTL 15/30 days.
- `POST /api/sites` and `PUT /api/sites/{ns}/{id}`: `400` descriptions point to `GET /api/limits`; new `413` (request over the per-request size, too many files and form fields, or a file path too long); `422` (no servable file left) replaces `415`. Damaged, non-UTF-8 or password-protected ZIPs and `..` path segments answer `400`; system files (`skippedFileNames`, `skippedRootFolders`) are dropped before any limit.
- Behaviour without a schema change since 1.121.0: unstorable metadata is stored as the closest valid value with notices (`tags-truncated`, `*-control-chars-removed`, `content-nul-replaced`), other data errors answer `400` instead of `409`; an aborted upload gets a `408` JSON error from the edge instead of `503`.
- 33 paths and 47 operations (1.121.0: 32 and 46). `scripts/verify-openapi.mjs` asserts the limits route, its exact field sets and the site `400`/`413`/`422` responses without `415`.
- MCP 1.12.0: new `get_limits` tool (`GET /api/limits`); `publish_site` and `republish_site` describe the limits, entry rule, skipped files and status codes. Seventeen tools.

## API contract 1.121.0 — 2026-10-22

- API contract version 1.121.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `78491e73e815e4f8d44e90985698a8654536c1ad`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `GET /galleries` (`galleries`) is paginated with `rel=prev/next`: optional query parameter `page` (1-based, omitted = page 1). An invalid page number or one past the last page answers `404` with a `noindex` HTML page; the contract declares that response without a body schema.
- No other path, operation or schema change since 1.119.0 (backend releases 1.119.1, 1.119.2 and 1.120.0 carried no public contract change): 32 paths and 46 operations.

Contract-only sync — no MCP version bump (MCP stays 1.11.0), no npm publish, no tag. Docs site auto-redeploys via `.github/workflows/docs.yml` on push to `main`.

## API contract 1.119.0 / MCP 1.11.0 — 2026-10-21

- API contract version 1.119.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `f09d781a0d309232f614a2a61bee6f4caa835e07`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it. 32 paths and 46 operations.
- Owner ruling 2026-10-21: publish endpoints accept fixable inputs and report each adjustment in an advisory `notices` array of `{code, message}` (`PublishNotice`) on successful create/update responses, omitted when empty. Covered: TTL parsing (`2w`, `36h`, fractions) and clamping (`ttl-converted`, `ttl-clamped`, `ttl-invalid`, `ttl-ignored` on updates), format aliases and content detection, site members skipped instead of rejecting the bundle (422 only without an HTML entry), file type sniffing with an inert `text/plain` fallback, namespace normalisation, empty `X-Password` and blank `X-Owner-Token`.
- MCP 1.11.0: every publish/update tool prints server notices as `Notice (code): message`; `ttlDays` takes a positive number or a string such as `2w` (the client-side 1-30 limit is gone, the server clamps); `publish_html` `format` is a free string mapped by the server; `republish_site` TTL is documented as ignored. Same sixteen tools.

## API contract 1.118.0 / MCP 1.10.0 — 2026-10-21

- API contract version 1.118.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `132899c6693019f4b3996a108e01b816bcdba54b`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- Owner ruling 2026-10-21: delivery-mode and hosting-version mismatches are reported, not rejected. Responses carry the real `link`, `requestedDeliveryMode`/`effectiveDeliveryMode`, `deliveryModeMatched: false`, a `deliveryModeReason` code and a human-readable `deliveryNotice`.
- Removed rejections: `400 DELIVERY_MODE_REQUIRED` (explicit `path` on a fresh site or non-public `html` page now publishes on its subdomain, `policy:subdomain-required`; a content update turning a non-public `path` page into `html` moves it to its subdomain and the old path redirects), `400 HOSTING_OPERATION_REQUIRED`/`HOSTING_UPDATE_REQUIRED` (`X-Delivery-Mode` on a content update or site republish is ignored, `policy:republish-keeps-mode`), `400 HOSTING_MODE_LOCKED` (`policy:mode-locked`, OLD links `policy:classic-link`) and `409 HOSTING_VERSION_CONFLICT` (applied, `policy:version-stale`).
- `HostingUpdateRequest.expectedVersion` is optional; a malformed value (not a positive integer) still answers `400 INVALID_HOSTING_VERSION`. `PATCH /api/{type}/{ns}/{id}/hosting` also routes `sites` (always the mode-locked answer) and no longer declares `409`. `HostingProjection` gains optional `deliveryModeReason` and `deliveryNotice`, omitted when null. `INVALID_DELIVERY_MODE` and `503` outages are unchanged.
- `POST /api/files`: the multipart `file` part is no longer required; when it is absent, any single file part is accepted. Sending `file` stays the documented form. 32 paths and 46 operations.
- MCP 1.10.0: `update_hosting` takes an optional `expectedVersion` and prints the server's `deliveryModeReason` and `Delivery notice:` line; same sixteen tools. `scripts/verify-openapi.mjs` asserts the optional version, the projection fields, the sites route and the absent `409`.

## API contract 1.117.0 / MCP 1.9.5 — 2026-10-21

- API contract version 1.117.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `e2350cd5317c2460de4cd8650db7bcbb5728e357`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- Owner ruling 2026-10-21: `subdomain` is required only for NEW sites (any namespace) and NEW HTML pages of format `html` outside `public`; explicit `path` there answers `400 DELIVERY_MODE_REQUIRED`, as does a content update turning a non-public `path` page into format `html`. Everything else in non-public namespaces (Markdown, code/text, files, JSON, KV) now defaults to `path` and may choose `subdomain`, like public. Previously every non-public publication required `subdomain`. Existing publications keep their mode.
- Markdown rendering: raw HTML passes an allowlist (formatting, images, video/audio, `details`/`summary`, tables kept; scripts, styles, event handlers, forms, frames/embeds, `meta`/`base`/`link` removed; links `http`/`https`/`mailto`/`tel`/relative/`#anchor`, images also `data:`); a lone unknown tag shows as text. Earlier pages change only when republished. No API shape change.
- `X-Delivery-Mode` parameter descriptions and the hosting `PATCH` summary change in the backend-generated snapshot; no path, operation or schema change.
- MCP 1.9.5 is a wording patch: `deliveryMode` and `update_hosting` describe the new rule; in the default unlisted `priv-*` namespace `publish_html` with format `HTML` still gets `subdomain`, while Markdown, files, JSON and KV now get `path` unless `subdomain` is chosen. Same sixteen tools and HTTP behavior.

## API contract 1.113.0 / MCP 1.9.4 — 2026-10-20

- API contract version 1.113.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `827943c74bb29eef2082d1e3ffcc972889521659`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- The outcome schema referenced by `result` (HTML and site create/update responses, `ErrorResponse`) is now named `PublicationResult`, with a plain description: action `merged` means an existing publication was returned instead of a new one. Its fields, enum values and required set are unchanged, so response bodies are byte-identical; generated clients see a new type name.
- `result` property descriptions are reworded neutrally. No path or operation change: 32 paths and 46 operations, as in 1.108.0.
- `POST /api/files` answers `X-Existing-Resource: 1` when it returns an existing upload, the same value HTML and site creation already send.
- MCP 1.9.4 is a wording patch: tool text describes a create that returns an existing publication in plain terms. Same sixteen tools, input defaults and HTTP behavior.

## API contract 1.108.0 — 2026-10-14

- API contract version 1.108.0 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `7c6cec4145b86fd11bcbbcd11bae8b9f948f7f81`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- Added `GET /preview/{ns}/{id}.jpg` (`previewJpeg`): the canonical social preview image, a 1200×630 JPEG card with `ETag`/`If-None-Match` support. Images for non-public namespaces and protected content carry `X-Robots-Tag: noindex`; any failure answers 302 to the static `/og-image.png?v=3`.
- `GET /preview/{ns}/{id}.png` (`preview`) stays as the legacy URL for links shared earlier: it serves the same JPEG card with identical bytes, headers and fallbacks, and its 200 response now declares `image/jpeg`. The static fallback moved from `/og-image.png?v=2` to `?v=3`.
- The preview images and the social-bot meta page (`/preview-html/{ns}/{id}`) share one `preview` tag; 1.107.6 declared that tag twice.
- 32 paths and 46 operations (1.107.6: 31 and 45). `scripts/verify-openapi.mjs` checks both preview image routes and rejects duplicate tag names.

Contract-only sync — no MCP version bump (MCP stays 1.9.3), no npm publish, no tag. Docs site auto-redeploys via `.github/workflows/docs.yml` on push to `main`.

## API contract 1.107.6 — 2026-10-13

- API contract version 1.107.6 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `c8671524647f411c4ce2a5e5a1994617b253f965`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- `info.license` is set: `Apache-2.0` (`https://www.apache.org/licenses/LICENSE-2.0`), the licence of this repository's contract and docs layer (`LICENSE`). The last handwritten contract and the docs site footer said MIT; MIT covers only the independently packaged MCP server (`mcp-server/LICENSE`). The footer now states both.
- No path, operation, schema or access change: 31 paths and 45 operations, as in 1.107.4. The brewpage-app release v1.107.5 was frontend-only and kept backend build 1.107.4, so it has no snapshot.
- README and getting-started: `brewdata.app` is a redirect domain (every path answers 301 to `brewpage.app`), not a second API host.

Contract-only sync — no MCP version bump (MCP stays 1.9.3), no npm publish, no tag. Docs site auto-redeploys via `.github/workflows/docs.yml` on push to `main`.

## API contract 1.107.4 — 2026-10-12

- API contract version 1.107.4 identifies the backend-generated public snapshot exported from the clean brewpage-app release source `3e50e80b17b45d15f22eb16b1410647d726989a1`. Deterministic YAML, the byte-identical Scalar copy and export provenance are regenerated with it.
- Contract metadata restored: `info.termsOfService` (`https://brewpage.app/terms`), `info.contact` (BrewPage, `https://brewpage.app`) and top-level `externalDocs` (`https://kochetkov-ma.github.io/brewpage-openapi/`). The generated 1.107.2 snapshot did not carry them.
- `info.license` is not restored in this version; 1.107.6 sets it.
- No path, operation, schema or access change: 31 paths and 45 operations, as in 1.107.2.

Contract-only sync — no MCP version bump (MCP stays 1.9.3), no npm publish, no tag. Docs site auto-redeploys via `.github/workflows/docs.yml` on push to `main`.

## API contract 1.107.2 / MCP 1.9.3 — 2026-10-11

- Backend-generated public JSON replaces handwritten YAML schema authority. Deterministic YAML and byte-identical Scalar copies carry backend export provenance; verification checks schema references, operation IDs, path parameters, access schemes and parity.
- Administrative routes are excluded from public artifacts. Authored examples and guidance retain REST/MCP namespace differences, owner/password access and exact returned hosting links; documented limits/TTL describe repository defaults and owner/extension exceptions.
- API contract version 1.107.2 identifies the backend-generated public snapshot. This synchronization corrects schema/access/serialization metadata; it adds no runtime endpoint feature. Older release attachments retain their historical contracts.
- Contract corrections include flattened required hosting metadata with nullable values where serialized, optional owner/password security alternatives, owner-only source/settings access, arbitrary JSON values, HTML text/binary representations, named site-file path parameters, actual error DTOs and bodyless redirect/not-modified responses. Export snapshots normalize the production server origin only; runtime Swagger retains the request/local origin.
- Independently versioned MCP 1.9.3 is a metadata patch: tool/discovery descriptions clarify unlisted link access, exact returned links, conditional native indexing, limits, owner/extension TTL exceptions, site-republish expiry retention and API content representations. Input defaults, HTTP behavior and the sixteen-tool set are preserved. SDK/CLI modules remain proposals.

## v1.104.0 — 2026-10-06

### Added
- OpenAPI: optional `deliveryModeReason` and `deliveryNotice` on `HtmlUploadResponse` and `HtmlUpdateResponse`. A public HTML or Markdown page created without `X-Delivery-Mode` may be published on its own subdomain when it needs browser features a BrewPage (`path`) link does not provide (`auto:<codes>`); `advisory:<codes>` means the address was not changed. Codes: `storage`, `cookies`, `history`, `downloads`, `top-navigation`, `media-capture`, `pointer-lock`, `embeds`, `fullscreen`. Both fields are omitted when nothing applies.
- OpenAPI: `visibilityNotice` on both HTML responses and `result` on `HtmlUpdateResponse`.
- OpenAPI: `POST /api/html` documents the `200` response with header `X-Existing-Resource: 1`, returned when a repost matches a page that is already published (same body shape as 201, `result.code: duplicate`, `result.action: merged`).
- OpenAPI: `PUT /api/html/{ns}/{id}` documents the optional `format` (body field and query parameter); omitted keeps the stored format.

### Changed
- OpenAPI spec version bumped `1.101.0` → `1.104.0` to track the brewpage-app v1.104.0 backend contract.
- Install commands and config snippets pin the exact MCP version everywhere (`llms.txt`, `mcp.json`, wiki).

### MCP 1.9.0

- `publish_html` and `update_html` print `deliveryModeReason` and a `Delivery notice:` line when the server returns them; nothing is printed when the fields are absent.
- No input changes; same 16 tools.

### MCP 1.9.1

- Dependency maintenance: refreshed the locked dependency versions used to build and test the server. No functional change; same 16 tools.

### MCP 1.9.2

- Dependencies are declared as exact versions, so an installed server uses the same SDK and `zod` versions it is built and tested with. No functional change; same 16 tools.

## v1.86.0 — 2026-06-08

### Added
- OpenAPI: `PUT /api/sites/{ns}/{id}` — site republish (full replace). The uploaded bundle becomes the complete new file set at the same URL (files absent are removed, new files added, matching files overwritten). Multipart `archive` (ZIP) or parallel `files[]` + `paths[]`; query params `tags`, `ttl`, `entry`. Requires `X-Owner-Token` (a missing token returns 403). Responses: 200 (`SiteUpdateResponse` — no owner token returned), 400, 403, 404, 410 (soft-hidden), 415, 429.
- OpenAPI: admin owner-tier endpoints under the `Admin` tag (`X-Admin-Password`):
  - `GET /api/admin/owners?search=<value>` — search owners; a 32-char base62 value resolves as a raw owner token to its `owner_id`, otherwise matched as an `owner_id` prefix. `OwnerInfo` now carries `tier` + `label`.
  - `GET /api/admin/owners/resolve?token=<raw>` — resolve a raw owner token to `{ ownerId }`.
  - `POST /api/admin/owners/{ownerId}/promote` — set tier `DEFAULT|PRIVILEGED` with optional `maxTtlDays` (PRIVILEGED ceiling 730), `label`, `note`.
  - `POST /api/admin/owners/{ownerId}/demote` — idempotent revert to `DEFAULT`.

### Changed
- OpenAPI spec version bumped `1.85.7` → `1.86.0` to track the brewpage-app v1.86.0 backend contract.

New schemas: `SiteUpdateResponse`, `OwnerResolveResponse`, `OwnerPromoteRequest`, `OwnerTierResponse`. Spec-only — no MCP version bump, no npm publish in this entry.

## v1.57.2 — 2026-05-21

### Added
- OpenAPI: `info.termsOfService` → `https://brewpage.app/terms` (was unset).
- OpenAPI: top-level `externalDocs` → Scalar docs site at `https://kochetkov-ma.github.io/brewpage-openapi/`. Gives every API directory (Postman, public-apis-*, awesome-openapi, etc.) a clean outbound link to the hosted documentation.

Spec-only patch — no MCP version bump, no npm publish, no tag. Docs site auto-redeploys via `.github/workflows/docs.yml` on push to `main`.

## v1.57.1 — 2026-05-21

### Fixed
- API docs site (Scalar @latest): removed 3 residual `example:` fields that Scalar's parseSafe rejects ("Invalid YAML object" error). Aligns with project's known scalar compat policy.
- **API Reference page: removed embedded renderer entirely** — Scalar 1.25.x through 1.57.x failed to parse our OpenAPI 3.1 spec; Redoc embed had unreadable dark-on-dark text + broken scroll inside Starlight layout. Replaced with a CTA card linking to external viewers (Redocly hosted, Swagger UI live on server, Scalar hosted) plus direct spec downloads. Pragmatic — no iframe, no CSS warfare, users open spec in their tool of choice.

### MCP 1.5.1

- Bumped `@modelcontextprotocol/sdk` ^1.12.0 → ^1.29.0 (minor; resolves 5 transitive vulns: 4 moderate + 1 high in fast-uri/hono/ip-address chain).
- Raised `engines.node` floor `>=18` → `>=20` (Node 18 EOL'd 2025-04-30).
- No public-surface API changes; same 14 tools.

## v1.57.0 (2026-05-21)

### Added
- OpenAPI: `GET /api/html/{ns}/{id}/source` -- owner-only raw HTML source (requires `X-Owner-Token`)
- OpenAPI: `GET /api/html/{ns}/{id}/settings` -- owner-only page settings (requires `X-Owner-Token`)

### Changed
- OpenAPI: `POST /api/html` documents all three accepted content types -- `application/json`, `application/octet-stream`, `multipart/form-data`
- OpenAPI: TTL parameters documented with string suffix form (`'30d'`) alongside numeric `ttlDays`
- OpenAPI: short-link resolver documents `?raw=1` query param to bypass HTML rendering
- OpenAPI spec version bumped from `1.31.0` to `1.57.0` -- tracks current backend contract surface (brewpage-app v1.57.0)

### MCP 1.5.0

New MCP tools for full public API parity:
- `update_html` -- PUT /api/html/{ns}/{id} (owner-token authorized)
- `publish_json` -- POST /api/json
- `get_json` -- GET /api/json/{ns}/{id}
- `update_json` -- PUT /api/json/{ns}/{id} (owner-token)
- `publish_kv` -- POST /api/kv
- `set_kv` -- PUT /api/kv/{ns}/{id}/{key} (owner-token)
- `get_kv` -- GET /api/kv/{ns}/{id}/{key}
- `search_gallery` -- GET /api/gallery (free-text + pagination + mine-filter)

## v1.2.0 (2026-05-01)

### Added
- OpenAPI: `POST /api/sites` examples for multi-file publishing modes — `archive_zip` (ZIP upload) and `files_paths` (parallel arrays), plus 201 response example
- MCP `publish_site`: multi-file site support via `files: [{path, content}]` array (backward compatible with existing `entryContent` single-file mode)
- MCP `publish_site`: optional `entry` override to pick the entry file from a multi-file set
- MCP `publish_site`: XOR validation between `entryContent` and `files` (exactly one required)

### Changed
- MCP `publish_site`: `ns` and `ttl` moved from formData to query string (matches actual API)
- MCP `publish_site`: TTL default doc corrected to 15 days
- OpenAPI spec bumped to `1.7.11` (additive examples only — contract unchanged)

## v1.7.6 (2026-04-24)

### Added
- Reports API: `POST /api/reports` public abuse report submission (rate-limited 60/hr/IP)
- Admin API: `GET /api/admin/reports`, `GET /api/admin/reports/{id}`, `PATCH /api/admin/reports/{id}` (protected by `X-Admin-Password`)
- Schemas: `ReportRequest`, `ReportResponse`, `ReportSummary`, `ReportDetail`, `ReportUpdateRequest`
- Tags: `Reports`, `Admin`

### Changed
- OpenAPI spec version bumped to `1.7.6` (matches brewpage-app backend)
- `openapi/openapi.json` regenerated from YAML (was stale at `1.1.0`)

## v1.1.1 (2026-04-20)

### Fixed
- OpenAPI: `{filePath}` parameter now documents multi-segment slash support (`allowReserved: true`, example added)
- OpenAPI: `ErrorResponse` schema now includes `timestamp` field (matches backend)
- OpenAPI: `SiteUploadResponse` and `SiteInfoResponse` `fileCount` now typed as `int32`
- MCP: `publish_site` tool now accepts and forwards `X-Owner-Token` for owner grouping
- MCP: server runtime version corrected to `1.1.1`
- MCP: `publish_site` description corrected to accurately describe single-page upload
- Docs: `api-reference.mdx` Files row fixed to reference correct endpoints

## v1.1.0 (2026-04-20)

### Added
- Sites API: multi-file site upload via ZIP archive or individual files with paths
- Sites endpoints: `POST /api/sites`, `GET /api/sites/{ns}/{id}`, `GET /api/sites/{ns}/{id}/files/{filePath}`, `DELETE /api/sites/{ns}/{id}`
- Schemas: `SiteUploadResponse`, `SiteInfoResponse`, `SiteFileInfo`
- MCP tool `publish_site`: publish a multi-file HTML site from Claude Desktop or Claude Code

### Changed
- OpenAPI spec version bumped from `1.0.0` to `1.1.0`
- README rewritten with open-source layer declaration, What's Open/Proprietary tables, ToC, and Sites API examples
- All docs and wiki updated with Sites API endpoints and examples

## v1.0.0 (2026-03-31)

Initial release.

### Included

- OpenAPI 3.1 specification (JSON + YAML) for all BrewPage API endpoints
- Interactive API documentation powered by Scalar
- Astro documentation site with getting started guide, examples, and MCP server docs
- MCP server (`brewpage-mcp`) with 5 tools for AI-assisted content publishing
- GitHub Actions: automatic docs deployment to GitHub Pages
- GitHub Actions: tag-triggered releases

### API Coverage

- **HTML** -- Publish, retrieve, update, delete HTML/Markdown pages
- **KV** -- Key-value store operations (get, set, list, delete keys)
- **JSON** -- JSON document CRUD with collection management
- **Files** -- File upload, download, list, delete
- **Gallery** -- Browse public content
- **Stats** -- Platform-wide usage statistics
- **Short Links** -- URL shortener for published content
- **SEO** -- Sitemap and robots.txt endpoints
