# Self-update and local port Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The site takes a new version by itself when nothing is under way; the local app runs on a port Windows cannot block.

**Architecture:** The decision ("reload now" or "ask") and the per-tab log are pure helpers in `packages/web/src/update.ts`.
`UpdatePrompt.svelte` notes when the user has started, holds a shared Web Lock from then on, and on "new version ready"
asks the helpers. The service worker stays in `prompt` mode. The local port is a constant in the start script and a
platform default in `vite.config.ts`.

**Tech Stack:** Svelte 5 runes, TypeScript, vite-plugin-pwa (`virtual:pwa-register`), Web Locks, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-self-update-and-local-port-design.md`

## Global Constraints

- Version 0.2.69; commit subjects start `v0.2.69:`.
- Exact copy: notice `A new version is ready.` with button `Reload` (unchanged); toast `Updated to version 0.2.69.`
- At most 3 automatic reloads in 60 s per tab; `sessionStorage` key `px3d.update`; lock name `px3d.busy`.
- "Started" = a `pointerdown`, `keydown`, `paste`, `dragenter` or `drop` in the page since it opened.
- Local port 518 (`http://localhost:518/`); `npm run dev:web` default 518 on Windows, 5173 elsewhere.

## Review Focus

- A tab with work in it is never reloaded by another tab's automatic update (test in Task 2, two pages).
- No reload loop (unit test in Task 1, e2e in Task 2).
- The real service worker: old build open, new build deployed → an untouched page ends on the new version by itself
  and says so; a started page shows the notice and stays. The dev server cannot show this: the reviewer runs it with
  two real builds.
- Storage blocked or damaged (`sessionStorage` throws, bad JSON): the page still works and asks or reloads sensibly
  (unit test for bad JSON in Task 1).
- Browser without Web Locks: asks (unit test in Task 1).

---

### Task 1: Decision helpers

**Files:** Create `packages/web/src/update.ts`; Test `packages/web/test/update.test.ts`

**Interfaces (produces):**
- `MAX_RELOADS = 3`, `RELOAD_WINDOW_MS = 60_000`, `LOG_KEY = 'px3d.update'`, `BUSY_LOCK = 'px3d.busy'`
- `interface UpdateLog { from: string | null; reloads: number[] }`
- `readLog(text: string | null, now: number): UpdateLog` (bad text → empty log; drops reloads older than the window)
- `decide(s: { started: boolean; othersBusy: boolean | null; reloads: number }): 'reload' | 'ask'` (`null` = cannot tell)
- `logReload(log: UpdateLog, version: string, now: number): UpdateLog`
- `updatedNote(log: UpdateLog, version: string): string | null`

- [x] Write the failing tests: `decide` reloads only when not started, others not busy (`false`) and fewer than 3
      recent reloads; `readLog` on `null`, bad JSON, wrong shapes and old entries; `logReload` adds the time and the
      version; `updatedNote` gives `Updated to version 0.2.69.` only when `from` is set and differs.
- [x] Run them: they fail (module missing).
- [x] Implement.
- [x] Run them: they pass. Commit.

### Task 2: The page takes the update by itself

**Files:** Modify `packages/web/src/UpdatePrompt.svelte`; Create `packages/web/test/e2e/update.spec.ts`; Modify
`packages/web/test/e2e/export.spec.ts` (its one update test moves to the new file)

**Interfaces:** consumes Task 1. Test hook: `needRefresh(): void` (as now) and `update(): { applied: number; started: boolean }`.

- [x] Write the failing e2e tests (`?test`, dev server):
  1. untouched page + `needRefresh()` → no notice, `applied` 1, the log holds one reload and `from` = this version
  2. after a click, after a key, after a file is dragged in: `needRefresh()` → notice, `applied` 0; Reload → `applied` 1
  3. two pages in one context: A clicked, B untouched → B asks; A untouched → B applies
  4. log seeded with 3 reloads in the last minute → asks
  5. log seeded with `from: '0.0.1'` → toast `Updated to version <this>.`, once; `from` = this version → no toast
- [x] Run them: they fail for the missing behavior (1, 3b, 5).
- [x] Implement in `UpdatePrompt.svelte`.
- [x] Run the new spec, then `npm test`, `npm run typecheck`, `npm run test:e2e`. Commit.

### Task 3: Local port, README, version

**Files:** Modify `scripts/start-pixel3d.ps1`, `packages/web/vite.config.ts`, `README.md`, `package.json`, `package-lock.json`

- [x] `start-pixel3d.ps1`: port 518 in one variable, used for the address and the server command.
- [x] `vite.config.ts`: dev port 518 on Windows, 5173 elsewhere, with the reason in a comment.
- [x] Check: `npm run dev:web` answers on `http://localhost:518/` with HTTP 200 (then stop it); the script parses.
- [x] README: "Run the app on this PC" (address, why, favorite colors), and one line on updates.
- [x] Version 0.2.69. Run `npm test`, `npm run typecheck`, `npm run test:e2e`. Commit.
