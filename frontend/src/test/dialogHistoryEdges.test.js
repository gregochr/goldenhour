import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  registerBackLayer, bootDialogHistory, __resetForTests, __inspectForTests,
  SETTLED_ATTRIBUTE, BUSY_VALUE, TRAVERSAL_TIMEOUT_MS,
} from '../utils/dialogHistory.js';
import { createFakeBrowser, tick } from './fakeBrowserHistory.js';

/**
 * The corners of the dialog-history engine that `dialogHistory.test.js` and `dialogHistoryUrl.test.js` leave unpinned:
 * the settled signal around a Back and a timeout, the address while a traversal is outstanding, how a vacated entry is
 * handed on, the order re-adopted layers come back in, and what `update` and `release` leave alone. The same fake
 * browser as the main suite; module-level starting values are in `dialogHistoryFresh.test.js`.
 */

let b;

function install(options) {
  b = createFakeBrowser(options);
  __resetForTests({ history: b.history, win: b.win });
  return b;
}

/** Registers a layer and lets its reconcile run. */
async function open(options = {}) {
  const onBack = vi.fn();
  const layer = registerBackLayer({ onBack, ...options });
  await tick();
  return { layer, onBack };
}

const settledValue = () => document.documentElement.getAttribute(SETTLED_ATTRIBUTE);
const SUNRISE = '#map/2026-11-24/sunrise';
const SUNSET = '#map/2026-11-24/sunset';

beforeEach(() => {
  install();
  document.documentElement.removeAttribute(SETTLED_ATTRIBUTE);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  __resetForTests();
  document.documentElement.removeAttribute(SETTLED_ATTRIBUTE);
});

describe('the settled signal around a Back and a timeout', () => {
  it('stays busy after a Back until the reconcile that Back queued has run', async () => {
    await open();
    b.userBack();
    b.flush();
    expect(settledValue()).toBe(BUSY_VALUE);
    await tick();
    expect(settledValue()).toBe('0');
  });

  it('leaves the signal alone for a depth-0 arrival nobody is waiting on', () => {
    bootDialogHistory();
    b.hashPush('#elsewhere');
    expect(document.documentElement.hasAttribute(SETTLED_ATTRIBUTE)).toBe(false);
    expect(b.history.replaceState).not.toHaveBeenCalled();
  });

  it('settles at the base depth once a go that never moved the browser has been given up on', async () => {
    vi.useFakeTimers();
    install({ dropGo: true });
    const { layer } = await open();
    layer.release();
    await tick();
    expect(settledValue()).toBe(BUSY_VALUE);
    vi.advanceTimersByTime(TRAVERSAL_TIMEOUT_MS * 2);
    expect(settledValue()).toBe('0');
  });

  it('treats its own go landing as settled at once, where the browser has a Navigation API', async () => {
    install({ navigation: true });
    const { layer } = await open();
    layer.release();
    await tick();
    expect(__inspectForTests().inFlight).toBe(true);
    b.flush();
    expect(__inspectForTests()).toMatchObject({ inFlight: false, committedDepth: 0 });
    expect(settledValue()).toBe('0');
  });

  it('still issues its go when the Navigation API has no current entry to read', async () => {
    b.win.navigation = { currentEntry: null };
    const { layer } = await open();
    layer.release();
    await tick();
    expect(__inspectForTests().inFlight).toBe(true);
    b.flush();
    expect(__inspectForTests()).toMatchObject({ inFlight: false, committedDepth: 0 });
  });
});

describe('a window the engine finds little in', () => {
  it('registers entry-less on a window with no navigator at all', async () => {
    delete b.win.navigator;
    registerBackLayer({ onBack: vi.fn() });
    await tick();
    expect(b.history.pushState).not.toHaveBeenCalled();
    expect(__inspectForTests()).toMatchObject({ layers: 1, entried: 0 });
    expect(settledValue()).toBe('0');
  });

  it('still pushes an address entry when the window has no location to read', async () => {
    b.win.location = undefined;
    await open({ url: SUNRISE });
    expect(b.history.pushState).toHaveBeenCalledTimes(1);
    expect(b.history.pushState.mock.calls[0][2]).toBe(SUNRISE);
    expect(settledValue()).toBe('1');
  });

  it('reads a marker with a negative depth as an entry that is not ours', async () => {
    const { onBack } = await open();
    b.entries[0].state = { phLayer: { session: __inspectForTests().session, depth: -1 } };
    b.userBack();
    b.flush();
    await tick();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(__inspectForTests().committedDepth).toBe(0);
  });

  it('does not rewrite an entry whose state carries no marker', async () => {
    b.history.replaceState({ keep: 1 }, '');
    b.history.replaceState.mockClear();
    b.setActivation(false);
    await open();
    expect(b.history.replaceState).not.toHaveBeenCalled();
  });

  it('closes a layer registered with no onBack on Back without logging an error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    registerBackLayer();
    await tick();
    b.userBack();
    b.flush();
    expect(error).not.toHaveBeenCalled();
    expect(__inspectForTests().committedDepth).toBe(0);
  });
});

describe('scrollRestoration at an idle arrival', () => {
  it('writes nothing when it is already auto', () => {
    bootDialogHistory();
    b.log.length = 0;
    b.hashPush('#elsewhere');
    expect(b.log).toEqual([]);
  });

  it('never invents the property where the browser has none', () => {
    install({ scroll: false });
    bootDialogHistory();
    b.hashPush('#elsewhere');
    expect('scrollRestoration' in b.history).toBe(false);
  });

  it('leaves a manual setting alone while an entry-less layer is open over it', async () => {
    b.setActivation(false);
    await open();
    b.history.scrollRestoration = 'manual';
    await open();
    expect(b.history.scrollRestoration).toBe('manual');
  });
});

describe('the address while a traversal is outstanding', () => {
  it('holds an address update back while a deferred shrink is pending, then while its go is in flight', async () => {
    vi.useFakeTimers();
    install();
    const view = await open({ url: SUNRISE });
    const sheet = await open();
    sheet.layer.release();
    // The release queued a reconcile; once it ran, the shrink waits one task before it issues its go.
    await Promise.resolve();
    await Promise.resolve();
    view.layer.update({ url: SUNSET });
    expect(b.win.location.hash).toBe(SUNRISE);
    vi.advanceTimersByTime(0);
    expect(__inspectForTests().inFlight).toBe(true);
    view.layer.update({ url: '#map/2026-11-25/sunrise' });
    expect(b.win.location.hash).toBe(SUNRISE);
    // The traversal lands on the view's own entry, and only then is the live address written.
    b.flush();
    expect(b.win.location.hash).toBe('#map/2026-11-25/sunrise');
  });

  it('adopts the address the page loaded on without writing it again', async () => {
    b.history.replaceState(null, '', SUNRISE);
    b.history.replaceState.mockClear();
    b.setActivation(false);
    await open({ url: SUNRISE });
    expect(b.history.replaceState).not.toHaveBeenCalled();
    expect(b.win.location.hash).toBe(SUNRISE);
  });

  it('takes the address down when a layer that had one hands its entry to a layer without', async () => {
    const first = await open({ url: SUNRISE });
    first.layer.release();
    registerBackLayer({ onBack: vi.fn() });
    await tick();
    expect(b.win.location.hash).toBe('');
    expect(__inspectForTests()).toMatchObject({ layers: 1, entried: 1, committedDepth: 1 });
  });

  it('leaves the address to the traversal when a layer that owns an entry with one is released', async () => {
    const { layer } = await open({ url: SUNRISE });
    b.history.replaceState.mockClear();
    layer.release();
    expect(b.history.replaceState).not.toHaveBeenCalled();
  });

  it('leaves the address up when an entry-less layer with the same one closes under another', async () => {
    await open({ url: SUNRISE });
    b.setActivation(false);
    const twin = await open({ url: SUNRISE });
    b.history.replaceState.mockClear();
    twin.layer.release();
    expect(b.history.replaceState).not.toHaveBeenCalled();
    expect(b.win.location.hash).toBe(SUNRISE);
  });
});

describe('handing on a vacated entry', () => {
  it('gives it to one new layer only, and pushes for the next', async () => {
    const first = await open();
    first.layer.release();
    registerBackLayer({ onBack: vi.fn() });
    registerBackLayer({ onBack: vi.fn() });
    await tick();
    expect(b.history.pushState).toHaveBeenCalledTimes(2);
    expect(__inspectForTests()).toMatchObject({ layers: 2, entried: 2, committedDepth: 2 });
  });

  it('does not push a second time for the layer that took over the vacated entry', async () => {
    const first = await open();
    first.layer.release();
    registerBackLayer({ onBack: vi.fn() });
    await tick();
    await open();
    expect(b.history.pushState).toHaveBeenCalledTimes(2);
    expect(__inspectForTests()).toMatchObject({ layers: 2, entried: 2, committedDepth: 2 });
  });

  it('does not push again for a layer that was degraded to entry-less', async () => {
    await open();
    const top = await open();
    b.history.go.mockImplementation(() => { throw new Error('nope'); });
    top.layer.release();
    await tick();
    expect(b.history.pushState).toHaveBeenCalledTimes(2);
    await open();
    expect(b.history.pushState).toHaveBeenCalledTimes(3);
  });

  it('strips the marker from the entry when its go throws', async () => {
    const { layer } = await open();
    b.history.go.mockImplementation(() => { throw new Error('nope'); });
    layer.release();
    await tick();
    expect(b.history.state?.phLayer).toBeUndefined();
  });

  it('queues one reconcile for several registrations in one commit', async () => {
    const queue = vi.spyOn(globalThis, 'queueMicrotask');
    registerBackLayer({ onBack: vi.fn() });
    registerBackLayer({ onBack: vi.fn() });
    registerBackLayer({ onBack: vi.fn() });
    expect(queue).toHaveBeenCalledTimes(1);
    await tick();
    expect(__inspectForTests().layers).toBe(3);
  });
});

describe('layers that stay mounted after a jump back', () => {
  it('come back in the order they were opened, so the topmost address is the latest layer\'s', async () => {
    vi.useFakeTimers();
    install();
    const lower = await open({ url: SUNRISE });
    await open({ url: SUNSET });
    b.userGo(-2);
    b.flush();
    // Both onBacks ran and neither layer unmounted: both are adopted back, entry-less.
    await tick();
    expect(__inspectForTests()).toMatchObject({ layers: 2, entried: 0 });
    lower.layer.update({ url: '#map/2026-11-25/sunrise' });
    expect(b.win.location.hash).toBe(SUNSET);
  });

  it('are not touched when a layer that already closed unmounts afterwards', async () => {
    vi.useFakeTimers();
    install();
    await open();
    const top = await open();
    b.userBack();
    b.flush();
    top.layer.release();
    await tick();
    expect(__inspectForTests().layers).toBe(1);
  });
});

describe('update and the off switch', () => {
  it('keeps a blocking layer blocking when only its onBack is updated', async () => {
    const { layer } = await open();
    layer.release();
    const blocker = await open({ mode: 'block' });
    const replacement = vi.fn();
    blocker.layer.update({ onBack: replacement });
    b.userBack();
    b.flush();
    expect(replacement).not.toHaveBeenCalled();
    expect(blocker.onBack).not.toHaveBeenCalled();
    expect(__inspectForTests()).toMatchObject({ layers: 1, committedDepth: 1 });
  });

  it('keeps a layer\'s address when only its onBack is updated', async () => {
    const { layer } = await open({ url: SUNRISE });
    layer.update({ onBack: vi.fn() });
    expect(b.win.location.hash).toBe(SUNRISE);
  });

  it('registers nothing at all while the engine is off', async () => {
    __resetForTests({ history: b.history, win: b.win, enabled: false });
    registerBackLayer({ onBack: vi.fn() });
    await tick();
    expect(__inspectForTests().layers).toBe(0);
  });
});

describe('an engine that is off, and one that was reset', () => {
  it('leaves a manual scrollRestoration alone when a popstate arrives while it is off', () => {
    __resetForTests({ history: b.history, win: b.win, enabled: false });
    b.history.scrollRestoration = 'manual';
    b.dispatch();
    expect(b.history.scrollRestoration).toBe('manual');
  });

  it('does not reconcile a registration that was queued before it was switched off', async () => {
    registerBackLayer({ onBack: vi.fn() });
    __resetForTests({ history: b.history, win: b.win, enabled: false });
    b.history.scrollRestoration = 'manual';
    await tick();
    expect(b.history.scrollRestoration).toBe('manual');
  });

  it('publishes nothing for a reconcile that runs after a reset and before the next registration', async () => {
    registerBackLayer({ onBack: vi.fn() });
    expect(settledValue()).toBe(BUSY_VALUE);
    __resetForTests({ history: b.history, win: b.win });
    await tick();
    expect(settledValue()).toBe(BUSY_VALUE);
  });

  it('drops a deferred shrink and its timer when it is reset', async () => {
    vi.useFakeTimers();
    install();
    const { layer } = await open();
    layer.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);
    __resetForTests({ history: b.history, win: b.win });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a Back that finds nothing to close', () => {
  it('adopts nothing back, leaving only the deferred shrink pending', async () => {
    vi.useFakeTimers();
    install();
    const { layer } = await open();
    layer.release();
    await Promise.resolve();
    await Promise.resolve();
    b.userBack();
    b.flush();
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe('the test seam', () => {
  it('adds its popstate listener once for one window, however often it is reset onto it', () => {
    const add = vi.spyOn(b.win, 'addEventListener');
    const remove = vi.spyOn(b.win, 'removeEventListener');
    __resetForTests({ history: b.history, win: b.win });
    __resetForTests({ history: b.history, win: b.win });
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(b.listenerCount).toBe(1);
  });

  it('forgets an outstanding traversal and its timer when it is reset', async () => {
    vi.useFakeTimers();
    install();
    const { layer } = await open();
    layer.release();
    await tick();
    expect(__inspectForTests().inFlight).toBe(true);
    __resetForTests({ history: b.history, win: b.win });
    expect(__inspectForTests().inFlight).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a browser whose Navigation API has no current entry', () => {
  it('still takes the closed layer\'s entry back off the history', async () => {
    b.win.navigation = {};
    const { layer } = await open();

    layer.release();
    await tick();

    expect(b.history.go).toHaveBeenCalledWith(-1);
  });
});

describe('a Back pressed while a closed layer is still waiting to be dropped', () => {
  it('records that nothing is committed any more, as soon as the Back lands', async () => {
    const { layer } = await open();
    layer.release();
    await Promise.resolve();
    await Promise.resolve();

    b.userBack();
    b.flush();

    expect(__inspectForTests().committedDepth).toBe(0);
  });
});

describe('the address a layer adopted from the one the page loaded on', () => {
  it('is cleared when the layer hands over to one that has no address', async () => {
    b.history.replaceState(null, '', SUNRISE);
    const { layer } = await open();
    layer.update({ url: SUNRISE });
    await tick();

    layer.release();
    await open();

    expect(b.win.location.hash).toBe('');
  });
});

describe('an address the reader navigates to after the layers have closed', () => {
  it('is left alone when a later layer opens and closes at once', async () => {
    install({ activation: false });
    const { layer: withAddress } = await open({ url: SUNRISE });
    b.setActivation(true);
    const { layer: plain } = await open();
    withAddress.release();
    await tick();
    plain.release();
    await tick();
    b.flush();
    await tick();
    b.hashPush(SUNRISE);

    registerBackLayer({ onBack: vi.fn() }).release();
    await tick();

    expect(b.win.location.hash).toBe(SUNRISE);
  });
});
