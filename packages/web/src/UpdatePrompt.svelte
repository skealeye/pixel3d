<script lang="ts">
  import { onMount } from 'svelte';
  import { registerSW } from 'virtual:pwa-register';
  import { VERSION } from '@pixel3d/core';
  import { register } from './hook';
  import { toast } from './state.svelte';
  import { BUSY_LOCK, LOG_KEY, STUCK_MS, decide, logReload, readLog, updatedNote, type UpdateLog } from './update';

  /**
   * A new deploy waits until the page asks for it (`registerType: 'prompt'`). The page asks by itself, and reloads,
   * when that costs nothing (`decide` in update.ts): nothing started in this tab or in another tab of the site.
   * Otherwise a lasting toast offers Reload, which tells the waiting service worker to take over and reloads.
   * After the reload the ordinary toast says which version it is now. Not in the mockup.
   */
  let show = $state(false);
  let update: ((reload?: boolean) => Promise<void>) | null = null;
  /** The user has begun something in this tab: a reload would interrupt it, or throw it away. */
  let started = false;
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

  /** A new version is ready. */
  async function found() {
    if (show) return;
    const busy = await othersBusy();
    const l = log();
    // `started` is read after the wait: a press in the meantime counts. A reload that cannot be counted is not
    // made: without the count a loop would never end.
    if (decide({ started, othersBusy: busy, reloads: l.reloads.length }) === 'reload' && keep(logReload(l, VERSION, Date.now()))) {
      take();
      // the reload follows within a moment. Should it not (the waiting copy has gone), the user still gets the notice
      setTimeout(() => (show = true), STUCK_MS);
    } else show = true;
  }

  /** The waiting copy takes over; the page reloads when it has. */
  function take() {
    applied++;
    void update?.(true);
  }

  /** Reload on the notice. The reload is the user's, so it does not count toward the loop guard. */
  function reload() {
    keep({ ...log(), from: VERSION });
    take();
  }

  onMount(() => {
    // back from a reload of our own: say which version this is, once
    const l = log(), note = updatedNote(l, VERSION);
    if (l.from !== null) keep({ ...l, from: null });
    if (note) toast(note);

    const kinds = ['pointerdown', 'keydown', 'paste', 'dragenter', 'drop'] as const;
    const opts = { capture: true, passive: true } as const;
    for (const k of kinds) window.addEventListener(k, start, opts);
    update = registerSW({ onNeedRefresh: () => void found() });
    // the dev server has no service worker: the e2e test says "a new version is ready" itself
    const unregister = register({ needRefresh: () => void found(), updateState: () => ({ applied, started }) });
    return () => {
      for (const k of kinds) window.removeEventListener(k, start, opts);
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
