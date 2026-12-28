import { describe, expect, it } from 'vitest';
import { MAX_RELOADS, RELOAD_WINDOW_MS, decide, logReload, readLog, updatedNote } from '../src/update';

describe('decide', () => {
  const quiet = { started: false, othersBusy: false, reloads: 0 };

  it('takes the new version at once when nothing is under way anywhere', () => {
    expect(decide(quiet)).toBe('reload');
  });

  it('asks once the user has started in this tab: a reload would throw the work away', () => {
    expect(decide({ ...quiet, started: true })).toBe('ask');
  });

  it('asks when another tab of the site has been started: taking the update reloads that one too', () => {
    expect(decide({ ...quiet, othersBusy: true })).toBe('ask');
  });

  it('asks when it cannot tell what the other tabs are doing (a browser without Web Locks)', () => {
    expect(decide({ ...quiet, othersBusy: null })).toBe('ask');
  });

  it('stops reloading by itself after three tries in a minute', () => {
    expect(MAX_RELOADS).toBe(3);
    expect(decide({ ...quiet, reloads: 2 })).toBe('reload');
    expect(decide({ ...quiet, reloads: 3 })).toBe('ask');
    expect(decide({ ...quiet, reloads: 9 })).toBe('ask');
  });
});

describe('readLog', () => {
  const now = 1_000_000;

  it('is empty when nothing was kept', () => {
    expect(readLog(null, now)).toEqual({ from: null, reloads: [] });
  });

  it('reads what logReload kept', () => {
    const log = logReload({ from: null, reloads: [now - 5000] }, '0.2.68', now);
    expect(log).toEqual({ from: '0.2.68', reloads: [now - 5000, now] });
    expect(readLog(JSON.stringify(log), now + 10)).toEqual(log);
  });

  it('forgets reloads older than a minute, and ones dated in the future (a clock that was set back)', () => {
    expect(RELOAD_WINDOW_MS).toBe(60_000);
    const text = JSON.stringify({ from: '0.2.68', reloads: [now - 60_001, now - 59_999, now - 1, now + 5000] });
    expect(readLog(text, now)).toEqual({ from: '0.2.68', reloads: [now - 59_999, now - 1] });
  });

  it('takes damaged text as nothing kept', () => {
    for (const text of ['', '{', 'null', '7', '"x"', '[]', '{"from":3,"reloads":"no"}', '{"reloads":[1,"2",null]}']) {
      expect(readLog(text, now), text).toEqual({ from: null, reloads: [] });
    }
  });

  it('keeps the good part of a half-damaged entry', () => {
    expect(readLog(JSON.stringify({ from: '0.2.68', reloads: 'no' }), now)).toEqual({ from: '0.2.68', reloads: [] });
    expect(readLog(JSON.stringify({ from: 3, reloads: [now - 1] }), now)).toEqual({ from: null, reloads: [now - 1] });
  });
});

describe('updatedNote', () => {
  it('says which version the page reloaded itself to', () => {
    expect(updatedNote({ from: '0.2.68', reloads: [] }, '0.2.69')).toBe('Updated to version 0.2.69.');
  });

  it('says nothing when the page did not reload itself, or came back on the same version', () => {
    expect(updatedNote({ from: null, reloads: [] }, '0.2.69')).toBeNull();
    expect(updatedNote({ from: '0.2.69', reloads: [1] }, '0.2.69')).toBeNull();
  });
});
