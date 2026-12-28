<script lang="ts">
  import { onMount } from 'svelte';
  import { registerSW } from 'virtual:pwa-register';
  import { VERSION } from '@pixel3d/core';
  import { register } from './hook';
  import { toast } from './state.svelte';
  import { BUSY_LOCK, LOG_KEY, RELOAD_WAIT_MS, STUCK_MS, decide, logReload, readLog, updatedNote, type UpdateLog } from './update';

  /**
   * A new deploy waits until the page asks for it (`registerType: 'prompt'`). The page asks by itself, and reloads,
   * when that costs nothing (`decide` in update.ts): nothing started in this tab or in another tab of the site.
   * Otherwise a lasting toast offers Reload, which tells the waiting service worker to take over and reloads.
   * After the reload the ordinary toast says which version it is now. Not in the mockup.
   *
   * When one tab takes the new version, the new copy of the app takes over every open tab of the site, and the old
   * copy's files are gone. Each tab hears of it (`controllerchange`) and reloads if it has not been started, or shows
   * the notice. (vite-plugin-pwa reloads only the tabs it had already told of the waiting version.)
   */
  let show = $state(false);
  let update: ((reload?: boolean) => Promise<void>) | null = null;
  /** The user has begun something in this tab: a reload would interrupt it, or throw it away. */
  let started = false;
  /** This tab has taken the new version by itself and logged the reload that follows. */
  let taking = false;
  /** The new copy of the app has taken this page over: nothing is waiting any more, Reload is a plain reload. */
  let replaced = false;
  /** For the e2e checks: how often the new version was taken (the dev server has no service worker to do it). */
  let applied = 0;

  /** What this tab remembers across its own reloads. Storage that is blocked remembers nothing. */
  function log(): UpdateLog {
    let text: string | null = null;
    try { text = sessionStorage.getItem(LOG_KEY); } catch { /* blocked */ }
    return readLog(text, Date.now());
  }
  function keep(l: UpdateLog): boolean {
    try { sessionStorage.setItem(LOG_KEY, JSON.stringify(l)); return true; } catch { return false; }
  }

  /** Whatever the user does first in the page. From then on a lock, held until the page goes, tells the other tabs. */
  function start() {
    if (started) return;
    started = true;
    if (!navigator.locks) return;
    void navigator.locks.request(BUSY_LOCK, { mode: 'shared' }, () => new Promise<never>(() => {})).catch(() => {});
  }

  /** Has another tab or window of the site been started? null: this browser cannot say. */
  async function othersBusy(): Promise<boolean | null> {
    if (!navigator.locks) return null;
    try {
      return (await navigator.locks.query()).held?.some((l) => l.name === BUSY_LOCK) ?? null;
    } catch { return null; }
  }

  /** May this tab reload by itself now? If so the reload is logged: one that cannot be counted is not made, since without the count a loop would never end. */
  function free(busy: boolean | null): boolean {
    const l = log();
    return decide({ started, othersBusy: busy, reloads: l.reloads.length }) === 'reload' && keep(logReload(l, VERSION, Date.now()));
  }

  /** A new version is ready and waits. */
  async function found() {
    if (show || taking || replaced) return;
    const busy = await othersBusy();
    // `started` is read after the wait: a press in the meantime counts. So does a take-over by another tab: this
    // tab is then reloading already, or has its notice, and must not count a second reload
    if (show || taking || replaced) return;
    if (!free(busy)) { show = true; return; }
    taking = true;
    take();
    // the take-over, and with it the reload, follows within a moment. A page the old copy was not serving (a first
    // visit) hears nothing of it, and a take-over can fail: then the page reloads plainly, if that is still free
    setTimeout(() => { if (started) show = true; else location.reload(); }, STUCK_MS);
  }

  /** The waiting copy takes over; the page reloads when it has. */
  function take() {
    applied++;
    void update?.(true);
  }

  /** The new copy of the app has taken this page over, whichever tab asked for it. */
  function takenOver() {
    replaced = true;
    if (taking || free(false)) location.reload();
    else {
      // started (or out of reloads): the page stays, and says so. If it is reloaded later, the toast names the version
      keep({ ...log(), from: VERSION });
      show = true;
    }
  }

  /** Reload on the notice. The reload is the user's, so it does not count toward the loop guard. */
  function reload() {
    keep({ ...log(), from: VERSION });
    if (replaced) { location.reload(); return; }
    take();
    // the reload follows the take-over. Where none comes (nothing was waiting after all, or the old copy was not
    // serving this page), the button still does what it says
    setTimeout(() => location.reload(), RELOAD_WAIT_MS);
  }

  onMount(() => {
    // back from a reload for a new version: say which version this is, once
    const l = log(), note = updatedNote(l, VERSION);
    if (l.from !== null) keep({ ...l, from: null });
    if (note) toast(note);

    // `click`, `input` and `change` too: a screen reader or voice control works a button with no press or key before it
    const kinds = ['pointerdown', 'keydown', 'paste', 'dragenter', 'drop', 'click', 'input', 'change'] as const;
    const opts = { capture: true, passive: true } as const;
    for (const k of kinds) window.addEventListener(k, start, opts);

    // only a page a copy of the app was already serving is "taken over": on a first visit there is none
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const served = !!sw?.controller;
    const changed = () => { if (served) takenOver(); };
    sw?.addEventListener('controllerchange', changed);

    update = registerSW({ onNeedRefresh: () => void found() });
    // the dev server has no service worker: the e2e test says "a new version is ready" or "taken over" itself
    const unregister = register({ needRefresh: () => void found(), takenOver, updateState: () => ({ applied, started }) });
    return () => {
      for (const k of kinds) window.removeEventListener(k, start, opts);
      sw?.removeEventListener('controllerchange', changed);
      unregister();
    };
  });
</script>

{#if show}
  <div class="toast show update" id="updateToast" role="status">
    A new version is ready.
    <button class="btn small" id="updateReload" onclick={reload}>Reload</button>
  </div>
{/if}
