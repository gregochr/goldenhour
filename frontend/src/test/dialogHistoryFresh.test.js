import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * The dialog-history engine as an import leaves it: its starting values, its off switch's default, the popstate
 * listener it adds on the real window, and the inert layer it hands out when it is off. Each test loads the module
 * fresh (`vi.resetModules`) because all of this is built once, at import; a test that shared one load would only see
 * what an earlier test's reset left behind. The real jsdom window and history stand in for the browser.
 */

const SETTLED = 'data-back-depth';
const loaded = [];

async function loadFresh() {
  // A fresh copy of the module: the values under test are set when it is first evaluated.
  vi.resetModules();
  const mod = await import('../utils/dialogHistory.js');
  loaded.push(mod);
  return mod;
}

afterEach(() => {
  loaded.splice(0).forEach((mod) => mod.disposeDialogHistory());
  vi.restoreAllMocks();
  window.history.replaceState(null, '');
  document.documentElement.removeAttribute(SETTLED);
});

describe('a freshly imported dialog-history engine', () => {
  it('listens for popstate on the real window from the moment it is imported', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    await loadFresh();
    expect(add).toHaveBeenCalledWith('popstate', expect.any(Function));
  });

  it('is switched on, and registers a layer the moment one is asked for', async () => {
    const mod = await loadFresh();
    expect(mod.BACK_CLOSES_DIALOGS_ENABLED).toBe(true);
    mod.registerBackLayer({ onBack: vi.fn() });
    expect(mod.__inspectForTests().layers).toBe(1);
  });

  it('starts with no layers, no entries, no traversal and no session', async () => {
    const mod = await loadFresh();
    expect(mod.__inspectForTests()).toEqual({
      committedDepth: 0, layers: 0, entried: 0, inFlight: false, scrollManual: false, session: null,
    });
  });

  it('publishes its depth after the first registration has reconciled', async () => {
    const mod = await loadFresh();
    mod.registerBackLayer({ onBack: vi.fn() });
    await Promise.resolve();
    await Promise.resolve();
    expect(document.documentElement.getAttribute(SETTLED)).toBe('0');
  });

  it('strips a marker an earlier page load left on the current entry when the first layer registers', async () => {
    window.history.replaceState({ phLayer: { session: 'an-earlier-load', depth: 1 }, keep: 1 }, '');
    const mod = await loadFresh();
    mod.registerBackLayer({ onBack: vi.fn() });
    expect(window.history.state).toEqual({ keep: 1 });
  });

  it('resolves a whenSettled that was waiting on the first reconcile', async () => {
    const mod = await loadFresh();
    mod.registerBackLayer({ onBack: vi.fn() });
    await expect(mod.whenSettled()).resolves.toBeUndefined();
  });

  it('puts scrollRestoration to manual for its first entry, where the browser has the property', async () => {
    Object.defineProperty(window.navigator, 'userActivation', { value: { isActive: true }, configurable: true });
    Object.defineProperty(window.history, 'scrollRestoration', { value: 'auto', writable: true, configurable: true });
    try {
      const mod = await loadFresh();
      mod.registerBackLayer({ onBack: vi.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(window.history.scrollRestoration).toBe('manual');
      expect(mod.__inspectForTests()).toMatchObject({ entried: 1, scrollManual: true });
    } finally {
      delete window.navigator.userActivation;
      delete window.history.scrollRestoration;
    }
  });
});

describe('the inert layer an engine that is off hands out', () => {
  it('accepts an update and a release without doing anything', async () => {
    const mod = await loadFresh();
    mod.__resetForTests({ enabled: false });
    const layer = mod.registerBackLayer({ onBack: vi.fn() });
    expect(() => {
      layer.update({ mode: 'block' });
      layer.release();
    }).not.toThrow();
    expect(mod.__inspectForTests().layers).toBe(0);
  });
});
