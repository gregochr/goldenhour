import { vi } from 'vitest';
import { act } from '@testing-library/react';
import { __resetForTests, registerBackLayer } from '../utils/dialogHistory.js';
import { createFakeBrowser } from './fakeBrowserHistory.js';

/**
 * The fake Chromium history with `window.location` and `window.history` stood on it too, for code that writes the
 * address itself (`location.hash =`, `pushState`). jsdom cannot show a lost press: there a hash write simply
 * cancels a pending traversal. The fake's `go` is relative to the entry it is on when the traversal runs, so a hash
 * written while the engine's `go(-1)` is out is undone, as in Chromium.
 *
 * <p>Call under `vi.useFakeTimers()`, and pair with {@link uninstallAddressBrowser}.
 */
export function installAddressBrowser(options) {
  document.documentElement.removeAttribute('data-back-depth');
  const browser = createFakeBrowser(options);
  __resetForTests({ history: browser.history, win: browser.win });
  let shown = '';
  const hashChanged = () => {
    const now = browser.win.location.hash;
    if (now === shown) return;
    shown = now;
    setTimeout(() => window.dispatchEvent(new HashChangeEvent('hashchange')), 0);
  };
  // Added after the engine's own listener, so the app hears a popstate once the engine has dealt with it.
  browser.win.addEventListener('popstate', () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
    hashChanged();
  });
  vi.stubGlobal('location', {
    pathname: '/',
    search: '',
    get hash() { return browser.win.location.hash; },
    set hash(value) {
      const next = `#${String(value).replace(/^#/, '')}`;
      if (next !== browser.win.location.hash) browser.hashPush(next);
      hashChanged();
    },
  });
  vi.stubGlobal('history', browser.history);
  return browser;
}

/** Puts the real engine and globals back. */
export function uninstallAddressBrowser() {
  __resetForTests();
  vi.unstubAllGlobals();
}

/** Lets `ms` of fake time pass, with the microtasks and timers in it. */
export async function pass(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

/** Lands every queued traversal and lets what follows run. */
export async function land(browser) {
  await act(async () => { browser.flush(); });
  await pass(0);
  await act(async () => { browser.flush(); });
  await pass(0);
}

/** Opens a dialog layer on the current entry (it pushes the dialog's own entry). */
export async function openDialog(options = {}) {
  const layer = registerBackLayer({ onBack: () => {}, ...options });
  await pass(0);
  return layer;
}

/** A dialog closed and still being taken off. */
export async function closing() {
  const dialog = await openDialog();
  await act(async () => { dialog.release(); });
  await pass(1);
}

/**
 * A dialog closed and the next one opened before the closed one's entry was taken off: the history is busy until the
 * new dialog has that entry, nothing is traversed, and so a rewrite of the entry made meanwhile stays.
 */
export async function handingOver() {
  const first = await openDialog();
  await act(async () => { first.release(); });
  act(() => { registerBackLayer({ onBack: () => {} }); });
}

/** When the engine's traversal lands, after the dialog closed. */
export const LANDS_AT_MS = 10;

/**
 * Closes `layer`, then makes `press` this many milliseconds later: 0 is before the engine has issued its `go`,
 * 1 and 5 while it is in flight, 20 after it has landed (at {@link LANDS_AT_MS}). Ends with everything settled.
 */
export async function pressAfterClose(browser, layer, offset, press) {
  await act(async () => { layer.release(); });
  if (offset >= LANDS_AT_MS) {
    await pass(LANDS_AT_MS);
    await land(browser);
    await pass(offset - LANDS_AT_MS);
    await act(async () => { press(); });
  } else {
    if (offset > 0) await pass(offset);
    await act(async () => { press(); });
    await pass(LANDS_AT_MS - offset);
  }
  await land(browser);
}
