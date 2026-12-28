# The site updates itself; the local app moves to a port Windows cannot block

Two small changes, version 0.2.69. Both were offered after v0.2.68 and the user said "build".

## 1. The site updates itself

### Why

The app keeps an offline copy of itself. After a deploy a returning browser showed the old version until Reload was
pressed on the "A new version is ready." notice; a plain refresh did not help. On 2026-12-27 the user opened the site,
saw v0.2.65 with v0.2.67 live, and asked why.

### Goals

- Opening the site after a deploy brings the new version without anyone pressing anything.
- The user can tell it happened.

### Must not happen

- A reload that throws work away. On PC a loaded picture, its settings and its edits live only in the page.
- A reload of another open tab of the site that has work in it.
- A page that reloads itself over and over.

### Approaches

1. **`registerType: 'autoUpdate'`.** One line. The new copy takes over as soon as it is downloaded and every open tab
   reloads, also one with a picture loaded and edited. Ruled out by the first two must-nots.
2. **Take the update at once only when nothing is under way, else ask as today (picked).** The copy of the app still
   waits to be asked (`registerType: 'prompt'`); the page asks for it by itself when that is safe.
3. **Fetch the page from the network first.** A new page under the old offline copy mixes two versions and still
   needs the take-over step. More moving parts for the same result.

### Design

When a new version is ready, the page takes it and reloads without asking if all of these hold:

- **Nothing has been started in this tab:** no press, key, paste, file dragged in, click or changed control since the
  page opened. (Click and change are counted on their own because a screen reader or voice control works a button
  with no press or key before it. A phone drawing restored from the browser's storage does not count: a reload
  restores it again.)
- **No other open tab or window of the site has been started.** Taking the update reloads those too. Tabs tell each
  other through a shared Web Lock a tab holds once it has been started. Where the browser has no Web Locks, the page
  cannot tell, and asks.
- **It has not already reloaded itself 3 times in the last minute** (kept per tab in `sessionStorage`). Where the
  browser will not keep that count, the page asks: it could not tell a loop.

Otherwise the notice shows as today: "A new version is ready." with **Reload**.

After the reload the page says so once, in the ordinary toast: `Updated to version 0.2.69.` (only if the version
really changed; also after a reload asked for with Reload).

**Every tab reacts when the new copy takes over.** Taking the update in one tab puts the new copy of the app in
charge of every open tab, and the old copy's files are gone (Export then fails in a page that stays on the old
code). So each tab listens for the take-over itself (`controllerchange`): a tab that has not been started reloads, a
started one shows the notice. vite-plugin-pwa alone reloads only the tabs it had already told of the waiting
version, and a tab opened a moment before was left on the old page with no notice (found in review, with real builds).

**Reload always reloads.** If no take-over follows within 2 s (nothing was waiting after all, or the page is a first
visit the old copy was not serving), the button reloads the page plainly. If the page is still there 4 s after taking
a version by itself, it reloads plainly too, or shows the notice if the user has started meanwhile.

### Builder's calls

- "Started" is judged by what the user did, not by what the app holds: it needs no list of what a reload would lose.
- Pressing Reload in one tab still reloads the other tabs that show the notice, as before.
- A tab left open for days still learns of a new version only when it is refreshed or reopened; then it takes it.
- The dev server has no offline copy. The test hook raises "a new version is ready" and counts what the page did.

## 2. The local app's port

### Why

`scripts/start-pixel3d.ps1` (the desktop shortcut) serves the app on port 5180 and `npm run dev:web` on 5173. On this
PC Windows keeps blocks of ports for itself, different after each restart, and nothing may listen inside one
(`listen EACCES`). Its dynamic range starts at 1024, so any port from there up can be taken. On 2026-12-27 both 5180
and 5173 were inside a block: the shortcut could not start.

### Approaches

1. **A fixed port below 1024 (picked): 518.** Windows never takes ports there, and on Windows listening there needs no
   admin rights. Checked on this PC: 518 listens while 5180 and 5173 refuse, and Chromium opens it (it is not on the
   browsers' blocked-port lists).
2. **Ask the system for a free port each time.** The address would change from run to run, and the browser keeps
   favorite colors and the phone drawing per address.
3. **Reserve 5180 for good with `netsh`.** Needs admin rights and changes Windows itself, on every PC.

### Design

- The shortcut script serves and opens `http://localhost:518/`.
- `npm run dev:web` uses 518 on Windows and stays on 5173 elsewhere (other systems need root below 1024 and do not
  block ports this way).
- README: the new address, and why.

### Cost

Favorite colors saved under `http://localhost:5180/` do not show under the new address (the browser keeps them per
address). The user was told and said to go ahead.
