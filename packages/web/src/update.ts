/**
 * Taking a new version of the site (no DOM here; `UpdatePrompt.svelte` does the listening and the reloading).
 *
 * The app keeps an offline copy of itself, and a new deploy waits until the page asks for it. The page asks by itself
 * when a reload costs nothing; otherwise it shows "A new version is ready." and waits for Reload.
 */

/** The page reloads itself for a new version at most this often within `RELOAD_WINDOW_MS`; after that it asks. */
export const MAX_RELOADS = 3;
export const RELOAD_WINDOW_MS = 60_000;
/**
 * The reload follows about a second after the page takes a new version by itself, when the new copy of the app takes
 * the page over. A page the old copy was not serving (a first visit) hears nothing of that: if the page is still
 * there after this long, ms, it reloads plainly, or shows the notice if the user has started meanwhile.
 */
export const STUCK_MS = 4000;
/** The same for Reload on the notice: with nothing left to wait for, the button reloads the page after this long, ms. */
export const RELOAD_WAIT_MS = 2000;
/** `sessionStorage`: this tab's `UpdateLog`. */
export const LOG_KEY = 'px3d.update';
/** A Web Lock (shared) every tab of the site holds once the user has started in it. */
export const BUSY_LOCK = 'px3d.busy';

/** What a tab remembers across its own reloads: the version it reloaded itself from, and when it did so lately (ms). */
export interface UpdateLog { from: string | null; reloads: number[] }

/** The log as kept in `sessionStorage`. Damaged text counts as nothing kept; reloads outside the last minute are dropped. */
export function readLog(text: string | null, now: number): UpdateLog {
  let v: unknown = null;
  try { v = JSON.parse(text ?? 'null'); } catch { /* damaged: nothing kept */ }
  if (typeof v !== 'object' || v === null) return { from: null, reloads: [] };
  const { from, reloads } = v as { from?: unknown; reloads?: unknown };
  return {
    from: typeof from === 'string' ? from : null,
    reloads: Array.isArray(reloads)
      ? reloads.filter((t): t is number => typeof t === 'number' && t <= now && now - t < RELOAD_WINDOW_MS)
      : [],
  };
}

/**
 * A new version is ready: take it and reload now, or ask first?
 *
 * Reload only when that costs nothing: the user has not started anything in this tab, no other tab of the site has
 * been started (taking the update reloads those too; `null` means the browser cannot tell us), and the page has not
 * just reloaded itself `MAX_RELOADS` times (a guard against a loop).
 */
export function decide(s: { started: boolean; othersBusy: boolean | null; reloads: number }): 'reload' | 'ask' {
  return !s.started && s.othersBusy === false && s.reloads < MAX_RELOADS ? 'reload' : 'ask';
}

/** The log after the page, running `version`, reloads itself at `now`. */
export function logReload(log: UpdateLog, version: string, now: number): UpdateLog {
  return { from: version, reloads: [...log.reloads, now] };
}

/** What to tell the user after a reload: which version the page updated itself to, or null if it did not. */
export function updatedNote(log: UpdateLog, version: string): string | null {
  return log.from !== null && log.from !== version ? `Updated to version ${version}.` : null;
}
