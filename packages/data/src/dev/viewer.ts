// Viewer page at /_bp/dev/: plain, self-contained, light/dark; reads and drives the JSON API under /_bp/dev/api/.
export const VIEWER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Brew Lambda dev</title>
<style>
:root { color-scheme: light dark; --bg: #fff; --fg: #1d1d1f; --muted: #6b6b70; --line: #d9d9de; --soft: #f4f4f6; --accent: #b5651d; --bad: #b42318; --good: #1a7f37; }
@media (prefers-color-scheme: dark) { :root { --bg: #161618; --fg: #ececf0; --muted: #a0a0a8; --line: #34343a; --soft: #202024; --accent: #e09a55; --bad: #f97066; --good: #4ac26b; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
header { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: baseline; padding: 12px 16px; border-bottom: 1px solid var(--line); }
header h1 { font-size: 16px; margin: 0; }
header a { color: var(--accent); }
.muted { color: var(--muted); }
nav { display: flex; flex-wrap: wrap; gap: 4px; padding: 8px 16px; border-bottom: 1px solid var(--line); }
nav button { border: 1px solid var(--line); background: var(--soft); color: var(--fg); padding: 4px 10px; border-radius: 6px; cursor: pointer; font: inherit; }
nav button[aria-selected="true"] { background: var(--fg); color: var(--bg); }
main { padding: 12px 16px; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: 4px 8px; border-bottom: 1px solid var(--line); }
th { color: var(--muted); font-weight: 600; }
pre, code { font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; margin: 0; }
.ok { color: var(--good); }
.bad { color: var(--bad); }
form { display: grid; gap: 6px; max-width: 560px; margin: 0 0 16px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; }
form h3 { margin: 0; font-size: 14px; }
input, select, textarea { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 4px 6px; }
textarea { min-height: 56px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
form button { justify-self: start; border: 1px solid var(--fg); background: var(--fg); color: var(--bg); border-radius: 6px; padding: 4px 12px; cursor: pointer; font: inherit; }
#out { min-height: 1.4em; }
h2 { font-size: 14px; margin: 16px 0 6px; }
</style>
</head>
<body>
<header><h1>Brew Lambda dev</h1><span id="page" class="muted"></span><span>acting as <b id="as"></b></span></header>
<nav role="tablist"></nav>
<main id="view"></main>
<script>
const TABS = ["Entries", "Comments", "Notices", "Runs", "Site", "Controls"];
let tab = location.hash.slice(1) || "Entries";
const nav = document.querySelector("nav");
const view = document.getElementById("view");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = async (path, body) => {
  const r = await fetch("/_bp/dev/api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  return r.ok ? data : Promise.reject(data);
};
const json = (v) => "<pre>" + esc(JSON.stringify(v, null, 2)) + "</pre>";
function tabs() {
  nav.innerHTML = TABS.map((t) => '<button role="tab" aria-selected="' + (t === tab) + '">' + t + "</button>").join("");
  nav.querySelectorAll("button").forEach((b) => (b.onclick = () => { tab = b.textContent; location.hash = tab; tabs(); render(); }));
}
let state = null;
async function render() {
  state = await api("state");
  document.getElementById("page").innerHTML = '<a href="' + esc(state.page.url) + '?bp-local=dev">' + esc(state.page.url) + "</a> (" + state.page.kind + ")";
  document.getElementById("as").textContent = state.as;
  if (tab === "Controls") return controls();
  const data = await api({ Entries: "entries", Comments: "comments", Notices: "notices", Runs: "runs", Site: "site" }[tab]);
  if (tab === "Entries") {
    const lists = Object.entries(data);
    view.innerHTML = lists.length === 0 ? '<p class="muted">No lists yet.</p>' : lists.map(([name, items]) => "<h2>" + esc(name) + ' <span class="muted">' + items.length + "</span></h2>" +
      "<table><tr><th>visitor</th>" + (state.signIn ? "<th>user</th>" : "") + "<th>key</th><th>value</th><th>v</th><th>updated</th></tr>" +
      items.map((e) => "<tr><td><code>" + esc(e.visitor ?? "author") + "</code></td>" + (state.signIn ? "<td><code>" + esc(e.user ?? "") + "</code></td>" : "") + "<td><code>" + esc(e.key) + "</code></td><td>" + json(e.value) + "</td><td>" + e.version + "</td><td>" + esc(e.updatedAt) + "</td></tr>").join("") + "</table>").join("");
  } else if (tab === "Comments") {
    view.innerHTML = data.length === 0 ? '<p class="muted">No comments.</p>' : "<table><tr><th>id</th><th>reply to</th><th>author</th><th>text</th><th>at</th></tr>" +
      data.map((c) => "<tr><td><code>" + esc(c.id) + "</code></td><td><code>" + esc(c.parentId ?? "") + "</code></td><td>" + esc(c.author) + "</td><td>" + esc(c.text) + "</td><td>" + esc(c.createdAt) + "</td></tr>").join("") + "</table>";
  } else if (tab === "Notices") {
    view.innerHTML = data.length === 0 ? '<p class="muted">No notices. bp.notify.owner() notices show here; nothing is sent.</p>' : "<table><tr><th>title</th><th>text</th><th>link</th><th>channels</th></tr>" +
      data.map((n) => "<tr><td>" + esc(n.title) + "</td><td>" + esc(n.text) + "</td><td>" + esc(n.link ?? "") + "</td><td>" + esc(n.channels ? n.channels.join(", ") || "none" : "") + "</td></tr>").join("") + "</table>";
  } else if (tab === "Runs") {
    view.innerHTML = data.length === 0 ? '<p class="muted">No runs yet.</p>' : "<table><tr><th>at</th><th>event</th><th>outcome</th><th>ticks</th><th>calls</th><th>console</th><th>error</th></tr>" +
      data.slice().reverse().map((r) => {
        // beforeWrite {refuse}: an ok run with error Refused (as prod manage-lambda.js), a note, not a failure.
        const refused = r.outcome === "ok" && r.error?.name === "Refused";
        return "<tr><td>" + esc(r.at) + "</td><td>" + esc(r.handler) + '</td><td class="' + (refused ? "muted" : r.outcome === "ok" ? "ok" : "bad") + '">' + esc(refused ? "Refused" : r.outcome) + "</td><td>" + r.ticks + "</td><td>" +
        r.calls.map((c) => "<code>" + esc(c.op) + (c.error ? ' <span class="bad">' + esc(c.error.code) + "</span>" : "") + "</code>").join("<br>") + "</td><td>" +
        r.logs.map((l) => "<code>" + esc(l.level + ": " + l.text) + "</code>").join("<br>") + "</td><td>" + (r.error ? '<span class="' + (refused ? "muted" : "bad") + '">' + esc(r.error.name + ": " + r.error.message) + "</span>" : "") + "</td></tr>";
      }).join("") + "</table>";
  } else if (tab === "Site") {
    view.innerHTML = "<h2>Members as published</h2><table><tr><th>path</th><th>type</th><th>bytes</th></tr>" +
      data.members.map((m) => "<tr><td><code>" + esc(m.path) + "</code></td><td>" + esc(m.contentType) + "</td><td>" + m.sizeBytes + "</td></tr>").join("") + "</table>" +
      "<h2>Not published</h2><table><tr><th>path</th><th>why</th></tr>" + data.excluded.map((x) => "<tr><td><code>" + esc(x.path) + "</code></td><td>" + esc(x.reason) + "</td></tr>").join("") + "</table>";
  }
}
function controls() {
  const users = state.users ?? [];
  const who = ["v:visitor-1", "v:visitor-2", "v:visitor-3", "m:member-1", ...users.map((u) => "u:" + encodeURIComponent(u.name)), "owner"];
  const label = { "v:visitor-1": "visitor-1", "v:visitor-2": "visitor-2", "v:visitor-3": "visitor-3", "m:member-1": "member-1 (signed in)", owner: state.signIn ? "owner (owner session, not signed in)" : "owner" };
  users.forEach((u) => { label["u:" + encodeURIComponent(u.name)] = u.name + (u.owner ? " (signed in on the page)" : " (user" + (u.role ? ", " + u.role : "") + ")"); });
  view.innerHTML =
    '<form id="as-form"><h3>Act as</h3><select name="who">' + who.map((w) => '<option value="' + esc(w) + '"' + (w === state.as ? " selected" : "") + ">" + esc(label[w]) + "</option>").join("") + "</select><button>Switch</button>" +
    (state.signIn ? '<span class="muted">Switching to a user skips the checks and onSignIn. <a href="/_bp/dev/sign-in?return=%2F_bp%2Fdev%2F">Sign in as a visitor does</a></span>' : "") + "</form>" +
    '<form id="entry-form"><h3>Save an entry (as a visitor save: beforeWrite, then onEntry)</h3><input name="list" placeholder="list" required><input name="key" placeholder="key (empty = new key)"><textarea name="value" placeholder="JSON value">{}</textarea><button>Save</button></form>' +
    '<form id="comment-form"><h3>Post a comment (onComment)</h3><input name="parentId" placeholder="reply to comment id (optional)"><textarea name="text" placeholder="text"></textarea><button>Post</button></form>' +
    '<form id="call-form"><h3>Call an endpoint</h3><select name="name">' + state.endpoints.map((e) => "<option>" + esc(e) + "</option>").join("") + '</select><textarea name="body" placeholder="JSON body">null</textarea><button>Call</button></form>' +
    '<form id="reset-form"><h3>Reset</h3><span class="muted">Empties entries, comments, notices and runs.' + (state.signIn ? " People are again those of users.json." : "") + '</span><button>Reset</button></form><pre id="out"></pre>';
  const out = document.getElementById("out");
  const show = (p) => p.then((v) => { out.className = "ok"; out.textContent = JSON.stringify(v, null, 2); }, (e) => { out.className = "bad"; out.textContent = (e.code ? e.code + ": " : "") + (e.message ?? JSON.stringify(e)); });
  const read = (form) => Object.fromEntries(new FormData(form));
  const parse = (text) => JSON.parse(text);
  document.getElementById("as-form").onsubmit = (ev) => {
    ev.preventDefault();
    const w = read(ev.target).who;
    const visitor = w === "owner" ? "owner" : w.startsWith("u:") ? { user: decodeURIComponent(w.slice(2)) } : { name: w.slice(2), signedIn: w.startsWith("m:") };
    show(api("as", { visitor }).then((v) => { render(); return v; }));
  };
  document.getElementById("entry-form").onsubmit = (ev) => { ev.preventDefault(); const f = read(ev.target); show(Promise.resolve().then(() => api("entry", { list: f.list, key: f.key, value: parse(f.value) }))); };
  document.getElementById("comment-form").onsubmit = (ev) => { ev.preventDefault(); const f = read(ev.target); show(api("comment", f)); };
  document.getElementById("call-form").onsubmit = (ev) => { ev.preventDefault(); const f = read(ev.target); show(Promise.resolve().then(() => api("call", { name: f.name, body: parse(f.body) }))); };
  document.getElementById("reset-form").onsubmit = (ev) => { ev.preventDefault(); show(api("reset", {})); };
}
tabs();
render();
setInterval(() => { if (tab !== "Controls") render(); }, 2000);
</script>
</body>
</html>
`;

// Picker at /_bp/dev/sign-in, in place of BrewPage's sign-in page: one button per fake user, then back to `return` on this origin.
export const SIGN_IN_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in (local)</title>
<style>
:root { color-scheme: light dark; --bg: #fff; --fg: #1d1d1f; --muted: #6b6b70; --line: #d9d9de; --bad: #b42318; }
@media (prefers-color-scheme: dark) { :root { --bg: #161618; --fg: #ececf0; --muted: #a0a0a8; --line: #34343a; --bad: #f97066; } }
body { margin: 0 auto; max-width: 420px; padding: 24px 16px; background: var(--bg); color: var(--fg); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { font-size: 18px; margin: 0 0 4px; }
p { margin: 0 0 16px; color: var(--muted); }
button { display: block; width: 100%; margin: 0 0 8px; padding: 10px 12px; text-align: left; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--fg); font: inherit; cursor: pointer; }
small { color: var(--muted); }
#out { color: var(--bad); }
</style>
</head>
<body>
<h1>Sign in as</h1>
<p>Fake users of this local page: its owner, users.json and people the owner added. On BrewPage people sign in with their own account.</p>
<div id="users"></div>
<p id="out" role="alert"></p>
<script>
const given = new URLSearchParams(location.search).get("return") || "/";
const target = new URL(given, location.origin);
const back = target.origin === location.origin ? target.href : "/";
const out = document.getElementById("out");
fetch("/_bp/dev/api/state").then((r) => r.json()).then(({ users }) => {
  for (const u of users) {
    const b = document.createElement("button");
    const note = document.createElement("small");
    note.textContent = u.owner ? "the page\'s author" : u.listed ? (u.role ? "on the list, " + u.role : "on the list") : "not on the list";
    b.append(u.name + " ", note);
    b.onclick = async () => {
      out.textContent = "";
      const r = await fetch("/_bp/dev/api/sign-in", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: u.name }) });
      if (r.ok) location.replace(back);
      else out.textContent = (await r.json()).message;
    };
    document.getElementById("users").append(b);
  }
});
</script>
</body>
</html>
`;
